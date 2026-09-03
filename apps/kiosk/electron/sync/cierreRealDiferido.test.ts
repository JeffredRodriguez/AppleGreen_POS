import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppSchema } from '@agk/db';
import { businessDayOf } from '@agk/core';

/**
 * EL CIERRE DE CAJA ESPERA A SUS VENTAS — CONTRA DEV. Capa 7 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync/cierreRealDiferido
 *
 * Los cuatro renglones que TESTING pide para esto:
 *
 *   ✓ cierre encolado con ventas del turno pendientes → se difiere, no falla
 *   ✓ al subir la ultima venta del turno, el cierre se envia solo
 *   ✓ el orden de la cola por antiguedad NO adelanta el cierre
 *   ✓ un cierre diferido sobrevive al reinicio
 *
 * COMO SE PROVOCA LA ESPERA, y es el camino real y no uno inventado: una de las
 * ordenes del turno apunta a un producto que no existe. El cliente la deja
 * pasar —`agrupar` no consulta el catalogo, y lo dice— y el servidor la rechaza
 * con una violacion de clave foranea. Va al buzon, la cola avanza, y la venta
 * NO esta en el servidor. Que es exactamente la situacion en la que cerrar caja
 * escribiria un arqueo mas bajo de lo real, para siempre.
 *
 * Despues se "reenvia a mano" —que es lo que ofrece la reconciliacion (5.19)—
 * y el cierre se destraba solo.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-cierre-'));

vi.mock('electron', () => ({
  app: { getPath: () => carpeta },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (t: string) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0xff)),
    decryptString: (b: Buffer) => Buffer.from([...b].map((x) => x ^ 0xff)).toString('utf8')
  }
}));

const { guardarSesion } = await import('../auth/sessionStore.js');
const { ConectorDeSync } = await import('./conector.js');
const { guardarEnBuzon } = await import('./buzon.js');
const { cierreEnEspera } = await import('./cierreDiferido.js');

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const URL_BASE = env['SUPABASE_URL'] as string;
const ANON = env['SUPABASE_ANON_KEY'] as string;

const PRODUCTO = '01930000-5555-7000-8000-000000000002';
const ARCHIVO = 'cierre-e2e.db';
const APERTURA = 50000;
const VENTA = 9900;
const RETIRO = -20000;

let token = '';
let empleadoId = '';
let db: PowerSyncDatabase | null = null;

const rest = async (ruta: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`${URL_BASE}/rest/v1/${ruta}`, {
    ...init,
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {})
    }
  });

const rpc = async (nombre: string, payload: unknown): Promise<Response> =>
  rest(`rpc/${nombre}`, { method: 'POST', body: JSON.stringify({ payload }) });

const limpiarArchivo = (): void => {
  for (const s of ['', '-shm', '-wal']) {
    // En Windows el archivo queda tomado si la base no se alcanzo a cerrar
    // —lo que pasa cuando el test falla antes de llegar al close—. Que el
    // borrado falle no tiene que tapar el error de verdad.
    try {
      rmSync(`${ARCHIVO}${s}`, { force: true });
    } catch {
      /* la proxima corrida lo limpia */
    }
  }
};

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

describe.skipIf(process.env['E2E'] !== '1')('el cierre de caja espera a sus ventas', () => {
  beforeAll(async () => {
    const r = await fetch(`${URL_BASE}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '483920' })
    });
    expect(r.status).toBe(200);
    const { empleado, session } = (await r.json()) as {
      empleado: { id: string; nombre: string; rol: 'owner' | 'employee' };
      session: { access_token: string; refresh_token: string; expires_at: number };
    };
    token = session.access_token;
    // El id sale del login: create_order exige que la orden sea de QUIEN la crea.
    empleadoId = empleado.id;

    guardarSesion({
      empleadoId: empleado.id,
      nombre: empleado.nombre,
      rol: empleado.rol,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt: session.expires_at,
      guardadaEn: new Date().toISOString()
    });

    // Un turno abierto que quedo de una corrida anterior haria fallar a
    // open_shift con 23505, porque el indice unico parcial solo deja uno. Se
    // cierra antes de empezar: en dev un turno abierto es siempre basura de un
    // test, nunca la caja de alguien.
    const abiertos = (await (
      await rest('cash_shifts?closed_at=is.null&select=id')
    ).json()) as { id: string }[];
    for (const t of abiertos) {
      console.log('cerrando un turno que quedo abierto de antes ->', t.id);
      await rpc('close_shift', {
        id: t.id,
        closedAt: new Date().toISOString(),
        countedAmount: 0,
        closingBreakdown: []
      });
    }
  }, 60000);

  afterAll(async () => {
    // Cerrar SIEMPRE, no solo si el test paso: una base abierta deja el archivo
    // tomado y la corrida siguiente arranca sobre datos viejos.
    try {
      await db?.disconnectAndClear();
      await db?.close();
    } catch {
      /* ya estaba cerrada */
    }
    limpiarArchivo();
    rmSync(carpeta, { recursive: true, force: true });
  });

  it('se difiere hasta que llega la ultima venta, y recien ahi cierra', async () => {
    limpiarArchivo();
    // Se guarda tambien en `db` para que el afterAll pueda cerrarla aunque el
    // test falle a la mitad; adentro se usa `base`, que no es nullable.
    const base = new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: ARCHIVO } });
    db = base;

    const conector = new ConectorDeSync(
      { supabaseUrl: URL_BASE, anonKey: ANON, powersyncUrl: env['POWERSYNC_URL'] as string },
      (rechazos) => guardarEnBuzon({ supabaseUrl: URL_BASE, anonKey: ANON }, token, rechazos)
    );

    await base.connect(conector);
    await base.waitForFirstSync({ signal: AbortSignal.timeout(45000) });

    const turno = randomUUID();
    const buena = randomUUID();
    const rota = randomUUID();
    /*
     * EL DIA DE NEGOCIO, no la fecha UTC.
     *
     * `toISOString().slice(0, 10)` da el dia de Greenwich: en Costa Rica, entre
     * las 6 de la tarde y la medianoche ya es el dia siguiente alla, y entre
     * medianoche y las 5 am el dia de negocio todavia es el anterior aca. En
     * las dos franjas este test armaba ordenes de un dia que el turno no
     * adopta. `businessDayOf` es la misma funcion que el servidor espeja en
     * SQL, con su test de paridad detras.
     */
    const hoy = businessDayOf(new Date());

    const siguienteSeq = async (): Promise<number> => {
      const ultimo = await base.getAll<{ seq: number }>(
        'SELECT seq FROM orders WHERE device_id = ? AND business_day = ? ORDER BY seq DESC LIMIT 1',
        ['K1', hoy]
      );
      return (ultimo[0]?.seq ?? 0) + 1;
    };

    const escribirOrden = async (id: string, producto: string): Promise<void> => {
      const seq = await siguienteSeq();
      await base.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO orders (id, device_id, seq, order_source, order_type, status,
             subtotal, discount_total, tax_total, total, business_day, employee_id,
             shift_id, created_at, ticket_document)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            id, 'K1', seq, 'admin', 'dine_in', 'pending',
            VENTA, 0, 0, VENTA, hoy, empleadoId,
            turno, new Date().toISOString(), JSON.stringify({ number: `K1-${seq}` })
          ]
        );
        await tx.execute(
          `INSERT INTO order_items (id, order_id, product_id, qty, unit_price, line_total, variant_selection)
           VALUES (?,?,?,?,?,?,?)`,
          [randomUUID(), id, producto, 2, VENTA / 2, VENTA, '[]']
        );
        await tx.execute(
          `INSERT INTO order_payments (id, order_id, method, amount) VALUES (?,?,?,?)`,
          [randomUUID(), id, 'cash', VENTA]
        );
      });
    };

    // --- 1. Abrir caja ------------------------------------------------------
    await base.execute(
      `INSERT INTO cash_shifts (id, opened_at, opened_by, opening_amount, opening_breakdown)
       VALUES (?,?,?,?,?)`,
      [
        turno,
        new Date().toISOString(),
        empleadoId,
        APERTURA,
        JSON.stringify([{ valor: 10000, cantidad: 5 }])
      ]
    );

    // --- 2. Una venta buena y una que el servidor va a rechazar -------------
    await escribirOrden(buena, PRODUCTO);
    // Un producto que no existe: agrupar la deja pasar —no consulta el
    // catalogo, y lo dice— y Postgres la para con una foranea. Al buzon.
    await escribirOrden(rota, randomUUID());

    // --- 3. Un retiro, para que movements_total no sea cero -----------------
    await base.execute(
      `INSERT INTO cash_movements (id, shift_id, kind, amount, reason, created_at)
       VALUES (?,?,?,?,?,?)`,
      [randomUUID(), turno, 'drop', RETIRO, 'deposito al banco', new Date().toISOString()]
    );

    // --- 4. Y el cierre -----------------------------------------------------
    await base.execute(
      `UPDATE cash_shifts
          SET closed_at = ?, closed_by = ?, counted_amount = ?, closing_breakdown = ?
        WHERE id = ?`,
      [
        new Date().toISOString(),
        empleadoId,
        39800,
        JSON.stringify([{ valor: 10000, cantidad: 3 }, { valor: 5000, cantidad: 1 }, { valor: 1000, cantidad: 4 }, { valor: 500, cantidad: 1 }, { valor: 100, cantidad: 3 }]),
        turno
      ]
    );

    // --- 5. SE DIFIERE ------------------------------------------------------
    // La orden rota nunca va a llegar sola, asi que el cierre se queda
    // esperando. Es lo que hay que ver: no falla, no va al buzon, espera.
    await esperarA(
      async () => cierreEnEspera()?.turnoId === turno,
      60000,
      'que el conector anote que el cierre esta esperando'
    );

    const esperando = cierreEnEspera();
    console.log('el cierre espera ->', JSON.stringify(esperando));
    // Por ID, no por cantidad: es lo que la reconciliacion necesita poder
    // decir, y ademas es inmune a las huerfanas que adopto open_shift.
    expect(esperando?.faltan).toEqual([rota]);

    // El turno SIGUE ABIERTO en el servidor. Este es el renglon que importa:
    // el orden de la cola por antiguedad no adelanto el cierre.
    const antes = (await (
      await rest(`cash_shifts?id=eq.${turno}&select=closed_at,expected_amount`)
    ).json()) as { closed_at: string | null }[];
    expect(antes[0]?.closed_at).toBeNull();

    // Y sigue en la cola local, que es lo que lo hace sobrevivir a un reinicio:
    // ps_crud es una tabla de SQLite, no memoria del proceso.
    const cola = await base.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud');
    expect(cola[0]?.n ?? 0).toBeGreaterThan(0);

    // Lo que el servidor tenia de efectivo ANTES de destrabar. Sirve para
    // probar despues que esperar sirvio de algo.
    //
    // NO se compara contra un numero fijo: al abrir, el turno ADOPTA las
    // ordenes huerfanas del dia (README 5.6), y en dev esas son las que
    // dejaron las corridas anteriores. Lo que importa no es cuanto habia sino
    // que la venta rechazada NO estuviera.
    const efectivoAntes = await sumaDeEfectivo(turno);
    expect(await idsEnElServidor(turno)).not.toContain(rota);

    // --- 6. Se reenvia a mano la que fallo, ya con un producto de verdad ----
    // Es lo que ofrece la reconciliacion diaria (5.19) para un elemento del
    // buzon. Mismo id, que es la clave de idempotencia.
    const reenvio = await rpc('create_order', {
      id: rota,
      deviceId: 'K1',
      seq: await siguienteSeq(),
      orderSource: 'admin',
      orderType: 'dine_in',
      status: 'pending',
      subtotal: VENTA,
      discountTotal: 0,
      taxTotal: 0,
      total: VENTA,
      businessDay: hoy,
      employeeId: empleadoId,
      shiftId: turno,
      createdAt: new Date().toISOString(),
      clockOffsetMs: null,
      ticketDocument: { number: 'reenvio' },
      items: [
        {
          id: randomUUID(),
          productId: PRODUCTO,
          qty: 2,
          unitPrice: VENTA / 2,
          variantSelection: [],
          lineTotal: VENTA
        }
      ],
      payments: [{ id: randomUUID(), method: 'cash', amount: VENTA }],
      discounts: []
    });
    expect(reenvio.status).toBe(200);

    // --- 7. Y el cierre se va solo -----------------------------------------
    await esperarA(
      async () => {
        const c = await base.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud');
        return (c[0]?.n ?? 0) === 0;
      },
      60000,
      'que la cola se vacie sola despues de destrabar'
    );

    expect(cierreEnEspera()).toBeNull();

    // --- 8. El arqueo, y que incluya la venta por la que se espero ----------
    const cerrado = (await (
      await rest(
        `cash_shifts?id=eq.${turno}&select=closed_at,opening_amount,counted_amount,expected_amount,cash_sales,movements_total,difference`
      )
    ).json()) as {
      closed_at: string | null;
      opening_amount: number;
      counted_amount: number;
      expected_amount: number;
      cash_sales: number;
      movements_total: number;
      difference: number;
    }[];
    const t = cerrado[0];
    console.log('el arqueo ->', JSON.stringify(t));

    expect(t?.closed_at).not.toBeNull();

    // LA VENTA POR LA QUE SE ESPERO ESTA ADENTRO. Si el cierre no hubiera
    // esperado, cash_sales seria exactamente 9900 colones mas bajo y el arqueo
    // habria quedado corto para siempre — lista corta n.o 15, un turno cerrado
    // no cambia de numero nunca mas.
    expect(await idsEnElServidor(turno)).toContain(rota);
    const efectivoDespues = await sumaDeEfectivo(turno);
    expect(efectivoDespues).toBe(efectivoAntes + VENTA);
    expect(t?.cash_sales).toBe(efectivoDespues);

    expect(t?.movements_total).toBe(RETIRO);
    expect(t?.expected_amount).toBe(APERTURA + efectivoDespues + RETIRO);
    // Y `difference` es columna generada: se lee, no se manda.
    expect(t?.difference).toBe((t?.counted_amount ?? 0) - (t?.expected_amount ?? 0));

  }, 240000);
});

/** Los ids que el servidor tiene para el turno. */
async function idsEnElServidor(turno: string): Promise<string[]> {
  const filas = (await (
    await rest(`orders?shift_id=eq.${turno}&select=id&limit=5000`)
  ).json()) as { id: string }[];
  return filas.map((f) => f.id);
}

/**
 * El efectivo del turno segun el servidor, sumado ACA y no por la misma
 * consulta que usa close_shift: comparar la funcion consigo misma no probaria
 * nada.
 */
async function sumaDeEfectivo(turno: string): Promise<number> {
  const filas = (await (
    await rest(`order_payments?select=amount,method,orders!inner(shift_id)&orders.shift_id=eq.${turno}`)
  ).json()) as { amount: number; method: string }[];
  return filas.filter((f) => f.method === 'cash').reduce((s, f) => s + f.amount, 0);
}
