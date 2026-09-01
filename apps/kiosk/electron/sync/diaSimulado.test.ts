import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppSchema } from '@agk/db';
import { businessDayOf } from '@agk/core';

/**
 * EL CRITERIO DE SALIDA DE F2. Capa 7 + capa 8.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync/diaSimulado
 *
 * README 8, la salida de la fase, palabra por palabra:
 *
 * > un día entero simulado sin internet —con el token vencido durante el corte
 * > y un apagón a media escritura— y al reconectar la reconciliación cierra en
 * > cero: mismas órdenes, mismos totales, cola vacía.
 *
 * Las tres cosas dificiles de esa frase pasan de verdad en este archivo:
 *
 *   - SIN INTERNET: se desconecta el motor y se vende igual. Las ventas quedan
 *     en la cola y la pantalla las sigue leyendo de la replica.
 *   - TOKEN VENCIDO DURANTE EL CORTE: se le corre la fecha a la sesion
 *     guardada. Al reconectar hay que refrescarla o no sube nada, que es el
 *     punto critico del README 5.8.
 *   - APAGON A MEDIA ESCRITURA: un proceso aparte abre la base, empieza una
 *     transaccion y se mata con SIGKILL. No es una metafora: el proceso muere.
 *
 * Y el final tiene que ser un visto, no "creemos que si".
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-dia-'));

vi.mock('electron', () => ({
  app: { getPath: () => carpeta },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (t: string) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0xff)),
    decryptString: (b: Buffer) => Buffer.from([...b].map((x) => x ^ 0xff)).toString('utf8')
  }
}));

const { guardarSesion, leerSesion } = await import('../auth/sessionStore.js');
const { ConectorDeSync } = await import('./conector.js');
const { descartarDelBuzon, guardarEnBuzon, loQueEstaEnElBuzon, vaciarLoQueSePueda } =
  await import('./buzon.js');
const { reconciliar } = await import('./reconciliacion.js');
const { respaldar } = await import('./respaldo.js');

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const URL_BASE = env['SUPABASE_URL'] as string;
const ANON = env['SUPABASE_ANON_KEY'] as string;
const DESTINO = { supabaseUrl: URL_BASE, anonKey: ANON };
const PRODUCTO = '01930000-5555-7000-8000-000000000002';
const ARCHIVO = 'dia-simulado-e2e.db';

/** Cuatro ventas de la tarde. Distintos montos, para que la suma diga algo. */
const LA_TARDE = [9900, 4500, 12300, 2750];
const APERTURA = 50000;
const RETIRO = -20000;

let db: PowerSyncDatabase | null = null;

const limpiarArchivo = (): void => {
  for (const s of ['', '-shm', '-wal']) {
    try {
      rmSync(`${ARCHIVO}${s}`, { force: true });
    } catch {
      /* la proxima corrida lo limpia */
    }
  }
};

afterAll(async () => {
  try {
    await db?.disconnectAndClear();
    await db?.close();
  } catch {
    /* ya estaba cerrada */
  }
  limpiarArchivo();
  rmSync(carpeta, { recursive: true, force: true });
});

const rest = async (ruta: string, token: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`${URL_BASE}/rest/v1/${ruta}`, {
    ...init,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {})
    }
  });

const esperarA = async (
  condicion: () => Promise<boolean>,
  limiteMs: number,
  que: string
): Promise<void> => {
  const desde = Date.now();
  while (Date.now() - desde < limiteMs) {
    if (await condicion()) return;
    await new Promise((listo) => setTimeout(listo, 500));
  }
  throw new Error(`se acabo el tiempo esperando: ${que}`);
};

const enLaCola = async (base: PowerSyncDatabase): Promise<number> =>
  (await base.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud'))[0]?.n ?? 0;

describe.skipIf(process.env['E2E'] !== '1')('un dia entero sin internet', () => {
  it('cierra en cero: mismas ordenes, mismos totales, cola vacia', async () => {
    // ───────────────────────────────────────────────────────────────────────
    // LA MAÑANA. Se entra, se sincroniza y se abre caja.
    // ───────────────────────────────────────────────────────────────────────
    const entrada = await fetch(`${URL_BASE}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '483920' })
    });
    expect(entrada.status).toBe(200);
    const { empleado, session } = (await entrada.json()) as {
      empleado: { id: string; nombre: string; rol: 'owner' | 'employee' };
      session: { access_token: string; refresh_token: string; expires_at: number };
    };
    const token = session.access_token;

    guardarSesion({
      empleadoId: empleado.id,
      nombre: empleado.nombre,
      rol: empleado.rol,
      accessToken: token,
      refreshToken: session.refresh_token,
      expiresAt: session.expires_at,
      guardadaEn: new Date().toISOString()
    });

    // Un turno abierto de una corrida anterior haria fallar a open_shift con
    // 23505: el indice unico parcial solo deja uno.
    for (const t of (await (
      await rest('cash_shifts?closed_at=is.null&select=id', token)
    ).json()) as { id: string }[]) {
      await rest('rpc/close_shift', token, {
        method: 'POST',
        body: JSON.stringify({
          payload: {
            id: t.id,
            closedAt: new Date().toISOString(),
            countedAmount: 0,
            closingBreakdown: []
          }
        })
      });
    }

    limpiarArchivo();
    const base = new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: ARCHIVO } });
    db = base;

    const conector = new ConectorDeSync(
      { supabaseUrl: URL_BASE, anonKey: ANON, powersyncUrl: env['POWERSYNC_URL'] as string },
      (rechazos) => guardarEnBuzon(DESTINO, token, rechazos)
    );

    await base.connect(conector);
    await base.waitForFirstSync({ signal: AbortSignal.timeout(45000) });

    const dia = businessDayOf(new Date());
    const turno = randomUUID();

    await base.execute(
      `INSERT INTO cash_shifts (id, opened_at, opened_by, opening_amount, opening_breakdown)
       VALUES (?,?,?,?,?)`,
      [
        turno,
        new Date().toISOString(),
        empleado.id,
        APERTURA,
        JSON.stringify([{ valor: 10000, cantidad: 5 }])
      ]
    );

    await esperarA(async () => (await enLaCola(base)) === 0, 60000, 'que suba la apertura de caja');

    // ───────────────────────────────────────────────────────────────────────
    // SE CAE INTERNET.
    // ───────────────────────────────────────────────────────────────────────
    await base.disconnect();
    console.log('--- se cayo internet ---');

    // ───────────────────────────────────────────────────────────────────────
    // LA TARDE. Se vende igual: es el punto entero de la arquitectura.
    // ───────────────────────────────────────────────────────────────────────
    const ventas: { id: string; total: number }[] = [];

    for (const total of LA_TARDE) {
      const id = randomUUID();
      const ultimo = await base.getAll<{ seq: number }>(
        'SELECT seq FROM orders WHERE device_id = ? AND business_day = ? ORDER BY seq DESC LIMIT 1',
        ['SIM', dia]
      );
      const seq = (ultimo[0]?.seq ?? 0) + 1;

      await base.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO orders (id, device_id, seq, order_source, order_type, status,
             subtotal, discount_total, tax_total, total, business_day, employee_id,
             shift_id, created_at, ticket_document)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            id, 'SIM', seq, 'admin', 'dine_in', 'pending',
            total, 0, 0, total, dia, empleado.id,
            turno, new Date().toISOString(), JSON.stringify({ number: `SIM-${seq}` })
          ]
        );
        await tx.execute(
          `INSERT INTO order_items (id, order_id, product_id, qty, unit_price, line_total, variant_selection)
           VALUES (?,?,?,?,?,?,?)`,
          [randomUUID(), id, PRODUCTO, 1, total, total, '[]']
        );
        await tx.execute(
          `INSERT INTO order_payments (id, order_id, method, amount) VALUES (?,?,?,?)`,
          [randomUUID(), id, 'cash', total]
        );
      });

      ventas.push({ id, total });
    }

    await base.execute(
      `INSERT INTO cash_movements (id, shift_id, kind, amount, reason, created_at)
       VALUES (?,?,?,?,?,?)`,
      [randomUUID(), turno, 'drop', RETIRO, 'deposito al banco', new Date().toISOString()]
    );

    // Nada subio, y sin embargo la pantalla las ve: lee de la replica, no de la
    // red (README 6).
    expect(await enLaCola(base)).toBeGreaterThan(0);
    // Por los ids de ESTA corrida, no por device_id: las corridas anteriores
    // dejaron sus propias ventas 'SIM' en dev y ya bajaron a la replica.
    const cuantasDeHoy = async (bd: PowerSyncDatabase): Promise<number> =>
      (
        await bd.getAll<{ n: number }>(
          `SELECT count(*) AS n FROM orders WHERE id IN (${ventas.map(() => '?').join(',')})`,
          ventas.map((v) => v.id)
        )
      )[0]?.n ?? 0;

    expect(await cuantasDeHoy(base)).toBe(LA_TARDE.length);
    console.log('vendido sin red ->', LA_TARDE.length, 'ordenes en la cola');

    // --- Y UN AGREGADO A MEDIAS NO QUEDA (TESTING 8) ----------------------
    // Una transaccion que revienta a la mitad no deja una orden fantasma sin
    // lineas, que es lo que el README 5.1 no permite.
    const fantasma = randomUUID();
    await expect(
      base.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO orders (id, device_id, seq, order_source, order_type, status,
             subtotal, discount_total, tax_total, total, business_day, employee_id,
             created_at, ticket_document)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            fantasma, 'SIM', 9999, 'admin', 'dine_in', 'pending',
            100, 0, 0, 100, dia, empleado.id, new Date().toISOString(), '{}'
          ]
        );
        throw new Error('se corto a la mitad');
      })
    ).rejects.toThrow();

    expect(
      await base.getAll('SELECT id FROM orders WHERE id = ?', [fantasma])
    ).toHaveLength(0);

    // ───────────────────────────────────────────────────────────────────────
    // EL TOKEN VENCE DURANTE EL CORTE. (README 5.8)
    // ───────────────────────────────────────────────────────────────────────
    const guardada = leerSesion();
    expect(guardada).not.toBeNull();
    guardarSesion({ ...guardada!, expiresAt: Math.floor(Date.now() / 1000) - 3600 });
    console.log('--- el token vencio durante el corte ---');

    // ───────────────────────────────────────────────────────────────────────
    // Y SE VA LA LUZ, con la base abierta.
    // ───────────────────────────────────────────────────────────────────────
    await base.close();
    db = null;

    const muerto = randomUUID();
    const apagon = spawnSync(
      process.execPath,
      [join('apps', 'kiosk', 'electron', 'sync', 'apagon.mjs'), ARCHIVO, muerto],
      { encoding: 'utf8' }
    );
    console.log(
      '--- apagon ---',
      apagon.stdout.trim().split('\n').join(' | '),
      '| status:',
      apagon.status,
      '| señal:',
      apagon.signal
    );

    // Llego a escribir: si se hubiera muerto antes, el "no quedo nada" de
    // abajo no probaria nada.
    expect(apagon.stdout).toContain('escrita-dentro-de-la-transaccion:1');

    // Y murio ahi mismo. No se mira la señal porque en Windows no hay: Node
    // traduce SIGKILL a TerminateProcess, que mata igual de duro pero se
    // reporta como `status: 1` y `signal: null`. Estas dos si valen en los dos
    // sistemas.
    expect(apagon.stdout).not.toContain('siguio-vivo');
    expect(apagon.status === 0 && apagon.signal === null).toBe(false);

    // ───────────────────────────────────────────────────────────────────────
    // VUELVE LA LUZ. La base abre, y lo de la transaccion muerta no esta.
    // ───────────────────────────────────────────────────────────────────────
    const { PRAGMAS_DE_DURABILIDAD } = await import('./replica.js');
    const despues = new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: ARCHIVO, initializeConnection: PRAGMAS_DE_DURABILIDAD }
    });
    db = despues;

    expect(
      (await despues.getAll<{ synchronous: number }>('PRAGMA synchronous'))[0]?.synchronous
    ).toBe(2);

    // La transaccion sin confirmar se deshizo entera.
    expect(
      await despues.getAll('SELECT id FROM ps_data__orders WHERE id = ?', [muerto])
    ).toHaveLength(0);

    // Y LA COLA SOBREVIVIO. Es lo que de verdad importa: son ventas cobradas
    // que solo existen en este disco.
    const colaTrasElApagon = await enLaCola(despues);
    console.log('--- volvio la luz --- cola:', colaTrasElApagon);
    expect(colaTrasElApagon).toBeGreaterThan(0);
    expect(await cuantasDeHoy(despues)).toBe(LA_TARDE.length);

    // El respaldo de la noche, con la base recien levantada de un apagon.
    const copia = await respaldar(despues, join(carpeta, 'backups'), dia, null);
    expect(copia.ok).toBe(true);

    // ───────────────────────────────────────────────────────────────────────
    // VUELVE LA RED. Con el token vencido: hay que refrescarlo o no sube nada.
    // ───────────────────────────────────────────────────────────────────────
    await despues.connect(
      new ConectorDeSync(
        { supabaseUrl: URL_BASE, anonKey: ANON, powersyncUrl: env['POWERSYNC_URL'] as string },
        (rechazos) => guardarEnBuzon(DESTINO, token, rechazos)
      )
    );

    await esperarA(
      async () => (await enLaCola(despues)) === 0,
      120000,
      'que se vacie la cola del dia entero'
    );

    // El token se renovo solo. Sin esto la cola no se habria movido y el dueño
    // habria tenido que teclear el PIN para que subieran las ventas de ayer.
    const renovada = leerSesion();
    expect(renovada!.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(renovada!.accessToken).not.toBe(guardada!.accessToken);
    console.log('--- volvio la red --- token renovado, cola vacia');

    // ───────────────────────────────────────────────────────────────────────
    // SE CIERRA CAJA. El cierre espera a sus ventas; ya llegaron todas.
    // ───────────────────────────────────────────────────────────────────────
    const contado = APERTURA + LA_TARDE.reduce((s, t) => s + t, 0) + RETIRO;
    await despues.execute(
      `UPDATE cash_shifts
          SET closed_at = ?, closed_by = ?, counted_amount = ?, closing_breakdown = ?
        WHERE id = ?`,
      [
        new Date().toISOString(),
        empleado.id,
        contado,
        JSON.stringify([{ valor: contado, cantidad: 1 }]),
        turno
      ]
    );

    await esperarA(async () => (await enLaCola(despues)) === 0, 120000, 'que suba el cierre');

    const arqueo = (await (
      await rest(
        `cash_shifts?id=eq.${turno}&select=closed_at,expected_amount,cash_sales,movements_total,difference`,
        token
      )
    ).json()) as {
      closed_at: string | null;
      expected_amount: number;
      cash_sales: number;
      movements_total: number;
      difference: number;
    }[];
    console.log('--- se cerro caja ---', JSON.stringify(arqueo[0]));

    expect(arqueo[0]?.closed_at).not.toBeNull();
    expect(arqueo[0]?.movements_total).toBe(RETIRO);

    // ───────────────────────────────────────────────────────────────────────
    // Y LA RECONCILIACION CIERRA EN CERO.
    // ───────────────────────────────────────────────────────────────────────
    // Antes se vacia lo que se pueda vaciar del buzon: son rechazos de otras
    // corridas cuyos datos YA estan arriba, y un buzon que solo acumula no deja
    // cerrar un dia nunca mas.
    const vaciado = await vaciarLoQueSePueda(DESTINO, token);
    console.log('--- buzon ---', JSON.stringify(vaciado));

    // Y lo que sigue trabado se DESCARTA A MANO, que es lo que haria el dueño
    // mirando Ajustes. Acá el test hace de dueño, y a proposito: son rechazos
    // de corridas fallidas de OTROS tests —ordenes que apuntan a un producto
    // que no existe— y ninguno es una venta de verdad.
    //
    // Este paso existe porque sin el, el buzon es una puerta de una sola
    // direccion: un rechazo irrecuperable deja el informe en "no cuadra" para
    // siempre. Se descarta con el motivo escrito, nunca en silencio.
    for (const trabado of await loQueEstaEnElBuzon(DESTINO, token)) {
      console.log('descartando escombro de otra corrida ->', trabado.targetId, trabado.motivo.slice(0, 120));
      await descartarDelBuzon(
        DESTINO,
        token,
        trabado.id,
        'escombro de una corrida de test que fallo antes de reenviar; no es una venta real'
      );
    }

    // La bajada de lo que acaba de subir puede tardar un instante mas que el
    // vaciado de la cola.
    let informe = await reconciliar(despues, DESTINO, token, dia);
    const desde = Date.now();
    while (informe.veredicto !== 'cuadra' && Date.now() - desde < 60000) {
      await new Promise((listo) => setTimeout(listo, 1000));
      informe = await reconciliar(despues, DESTINO, token, dia);
    }

    console.log('--- la reconciliacion ---', JSON.stringify(informe, null, 1));

    // Las tres del criterio de salida, palabra por palabra.
    expect(informe.ordenes.local).toBe(informe.ordenes.servidor); // mismas ordenes
    expect(informe.totales.local).toBe(informe.totales.servidor); // mismos totales
    expect(informe.enLaCola).toBe(0); //                             cola vacia

    // Y las que las sostienen: que no falte ninguna de las cuatro de la tarde.
    expect(informe.faltanEnElServidor).toEqual([]);
    expect(informe.faltanEnLocal).toEqual([]);
    expect(informe.totalesDistintos).toEqual([]);

    // El visto entero, que es lo que el README 5.19 quiere poder dar.
    expect(informe.veredicto).toBe('cuadra');
  }, 600000);
});
