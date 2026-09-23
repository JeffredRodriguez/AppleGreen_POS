import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hashDePin } from '@agk/core';

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

/**
 * EL PIN DEL DUEÑO EN DEV.
 *
 * Se puede pasar por fuera —`E2E_PIN=... E2E=1 pnpm test ...`— y hace falta:
 * el '483920' sembrado en F1 ya no entra en dev (auth-pin contesta 401), así
 * que los demás tests de capa 7, que lo tienen escrito a mano, tampoco corren.
 */
const PIN_DEL_DUENO = process.env['E2E_PIN'] ?? '483920';

/**
 * UN EMPLEADO NUEVO TIENE QUE PODER TRABAJAR, NO SOLO ENTRAR. Capa 7 de TESTING.
 *
 * NO corre con `pnpm test`: toca la red y necesita credenciales.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/auth
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL BUG QUE ESTE TEST GUARDA, Y COMO SE VEIA.
 *
 * `generateLink({ type: 'magiclink' })` crea el usuario de GoTrue si no existe
 * — con un uuid NUEVO, no el del empleado. Asi que a todo el que se daba de
 * alta desde Ajustes le quedaba un usuario ajeno con su correo.
 *
 * Y el login devolvia 200. Lo que fallaba era todo lo demas:
 * `custom_access_token_hook` busca al empleado por `user_id`, no lo encontraba,
 * y borraba los claims `employee_id` y `employee_role`. Sin esos claims,
 * `es_empleado()` es falso y las 32 policies dicen que no — esa persona entra y
 * despues no puede leer el catalogo ni cobrar: cada venta suya terminaba en el
 * buzon con «la orden dice ser de otro empleado».
 *
 * Medido en dev antes del arreglo: tres empleados dados de alta desde la app,
 * los tres con un usuario de auth de id distinto al suyo, los tres con cero
 * ordenes. Por eso este test NO mira el 200 —eso ya pasaba— sino el `sub` del
 * token y los claims.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * DEJA EL EMPLEADO DESACTIVADO Y BORRADO al terminar, no lo elimina: ninguna
 * tabla tiene policy de DELETE, que es justamente la regla del proyecto.
 */
describe.skipIf(process.env['E2E'] !== '1')('la identidad de un empleado nuevo, contra dev', () => {
  const entrar = async (pin: string): Promise<Response> =>
    fetch(`${env['SUPABASE_URL']}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env['SUPABASE_ANON_KEY']}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ pin })
    });

  it('el token de alguien recien dado de alta lo identifica a EL', async () => {
    // 1. El dueño entra, que es quien puede dar de alta.
    const rDueno = await entrar(PIN_DEL_DUENO);
    expect(rDueno.status).toBe(200);
    const { session } = (await rDueno.json()) as { session: { access_token: string } };

    // 2. Un empleado nuevo, con un PIN que no usa nadie.
    const sufijo = Date.now().toString(16).slice(-8);
    const id = `01930000-7777-7000-8000-${sufijo}0001`;
    const pin = String(100_000 + (Date.now() % 900_000));

    const alta = await fetch(`${env['SUPABASE_URL']}/rest/v1/employees`, {
      method: 'POST',
      headers: {
        apikey: env['SUPABASE_ANON_KEY'] ?? '',
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        id,
        name: `prueba de identidad ${sufijo}`,
        role: 'employee',
        pin_hash: await hashDePin(pin),
        is_active: true
      })
    });
    expect(alta.ok).toBe(true);

    try {
      // 3. Entra el nuevo.
      const suyo = await entrar(pin);
      expect(suyo.status).toBe(200);
      const datos = (await suyo.json()) as {
        empleado: { id: string };
        session: { access_token: string };
      };

      // Que el PIN haya caido en otra persona seria un test mintiendo.
      expect(datos.empleado.id).toBe(id);

      const carga = JSON.parse(
        Buffer.from(datos.session.access_token.split('.')[1] ?? '', 'base64url').toString()
      ) as { sub: string; app_metadata?: { employee_id?: string; employee_role?: string } };

      // EL `sub` ES EL EMPLEADO. Acá estaba el bug: era un uuid inventado.
      expect(carga.sub).toBe(id);

      // Y por eso los claims llegan. Sin ellos, `es_empleado()` es falso y esa
      // persona no puede hacer nada de lo que la app le ofrece.
      expect(carga.app_metadata?.employee_id).toBe(id);
      expect(carga.app_metadata?.employee_role).toBe('employee');
    } finally {
      // Se desactiva y se marca borrado: no se elimina nada.
      await fetch(`${env['SUPABASE_URL']}/rest/v1/employees?id=eq.${id}`, {
        method: 'PATCH',
        headers: {
          apikey: env['SUPABASE_ANON_KEY'] ?? '',
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ is_active: false, deleted_at: new Date().toISOString() })
      });
    }
  }, 30_000);
});
