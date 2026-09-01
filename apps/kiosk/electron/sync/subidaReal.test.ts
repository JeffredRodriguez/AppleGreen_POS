import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agrupar } from './agrupar.js';
import type { OperacionCruda } from './agrupar.js';

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const EMPLEADO = '01930000-1111-7000-8000-000000000001';
const PRODUCTO = '01930000-5555-7000-8000-000000000002';
const sufijo = Date.now().toString(16).slice(-8);
const uuid = (n: number) => `01930000-6666-7000-8000-${sufijo}${String(n).padStart(4, '0')}`;

/**
 * DE LA COLA LOCAL AL RPC, CONTRA EL SUPABASE DE DEV. Capa 7 de TESTING.
 *
 * NO corre con `pnpm test`: toca la red, tarda segundos y necesita credenciales
 * — las tres cosas que TESTING prohibe en las capas de abajo. Se corre a mano:
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync
 *
 * Vale lo que cuesta: este test encontro que `ticket_document` es NOT NULL en
 * Postgres y que ni el schema Zod ni `agrupar` lo llevaban. Los quince tests
 * unitarios pasaban, porque ninguno hablaba con la base de verdad.
 */
describe.skipIf(process.env['E2E'] !== '1')('de la cola local al RPC, contra dev', () => {
  it('una orden simulada llega entera a Postgres', async () => {
    // 1. Login real
    const r = await fetch(`${env['SUPABASE_URL']}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env['SUPABASE_ANON_KEY']}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ pin: '483920' })
    });
    expect(r.status).toBe(200);
    const { session } = (await r.json()) as { session: { access_token: string } };

    // 2. El consecutivo, como lo saca el cliente de verdad: el ultimo de ESTE
    //    dispositivo para ESTE dia de negocio, mas uno (README 5.17).
    //
    //    La primera version lo armaba con los minutos y los segundos del reloj,
    //    y chocaba con corridas anteriores del mismo dia — el indice unico
    //    (device_id, business_day, seq) devolvia 23505 y el test fallaba de
    //    forma intermitente. Un test asi enseña a ignorar el rojo (TESTING 12).
    const hoy = new Date().toISOString().slice(0, 10);
    const ultimas = await fetch(
      `${env['SUPABASE_URL']}/rest/v1/orders?device_id=eq.K1&business_day=eq.${hoy}` +
        '&select=seq&order=seq.desc&limit=1',
      {
        headers: {
          apikey: env['SUPABASE_ANON_KEY'] as string,
          Authorization: `Bearer ${session.access_token}`
        }
      }
    );
    const previas = (await ultimas.json()) as { seq: number }[];
    const seq = (previas[0]?.seq ?? 0) + 1;

    // 3. La cola tal como la entregaria PowerSync: operaciones sueltas
    const cola: OperacionCruda[] = [
      {
        op: 'PUT', table: 'order_payments', id: uuid(3),
        opData: { order_id: uuid(1), method: 'cash', amount: 9900 }
      },
      {
        op: 'PUT', table: 'order_items', id: uuid(2),
        opData: {
          order_id: uuid(1), product_id: PRODUCTO, qty: 2,
          unit_price: 4950, line_total: 9900, variant_selection: '[]'
        }
      },
      {
        op: 'PUT', table: 'orders', id: uuid(1),
        opData: {
          device_id: 'K1', seq,
          order_source: 'admin', order_type: 'dine_in', status: 'pending',
          subtotal: 9900, discount_total: 0, tax_total: 0, total: 9900,
          business_day: hoy,
          employee_id: EMPLEADO, created_at: new Date().toISOString(),
          ticket_document: '{"number":"K1-e2e"}'
        }
      }
    ];

    // 4. Rearmar
    const { trabajos, rechazos } = agrupar(cola);
    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const trabajo = trabajos[0];
    if (trabajo?.tipo !== 'rpc' || trabajo.funcion !== 'create_order') {
      throw new Error('no se rearmo');
    }

    // 5. Al RPC de verdad
    const rpc = await fetch(`${env['SUPABASE_URL']}/rest/v1/rpc/create_order`, {
      method: 'POST',
      headers: {
        apikey: env['SUPABASE_ANON_KEY'] as string,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ payload: trabajo.payload })
    });
    const cuerpo = await rpc.json();
    console.log('RPC ->', rpc.status, JSON.stringify(cuerpo));
    expect(rpc.status).toBe(200);
    expect(cuerpo).toMatchObject({ alreadyExisted: false });

    // 6. Reenviar la MISMA cola: idempotencia
    const otra = await fetch(`${env['SUPABASE_URL']}/rest/v1/rpc/create_order`, {
      method: 'POST',
      headers: {
        apikey: env['SUPABASE_ANON_KEY'] as string,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ payload: trabajo.payload })
    });
    const segunda = await otra.json();
    console.log('reenvio ->', otra.status, JSON.stringify(segunda));
    expect(segunda).toMatchObject({ alreadyExisted: true });
  }, 60000);
});
