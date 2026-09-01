import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppSchema } from '@agk/db';

/**
 * EL CONECTOR COMPLETO, CONTRA DEV. Capa 7 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync
 *
 * Esto es lo que cierra F2: una orden se escribe SOLO en la replica local —como
 * la escribiria la pantalla de Tomar Orden— y el conector se encarga del resto.
 * Nadie llama al RPC a mano.
 *
 * Se simula `electron` y nada mas: es la frontera. safeStorage se reemplaza por
 * un cifrado de mentira, porque lo que se prueba es el conector, no DPAPI.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-conector-'));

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

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const EMPLEADO = '01930000-1111-7000-8000-000000000001';
const PRODUCTO = '01930000-5555-7000-8000-000000000002';
const ARCHIVO = 'conector-e2e.db';

const limpiar = (): void => {
  for (const s of ['', '-shm', '-wal']) rmSync(`${ARCHIVO}${s}`, { force: true });
};

afterAll(() => {
  limpiar();
  rmSync(carpeta, { recursive: true, force: true });
});

describe.skipIf(process.env['E2E'] !== '1')('el conector sube lo que se escribe en local', () => {
  it('una orden escrita solo en la replica llega a Postgres', async () => {
    // --- Entrar, y dejar la sesion donde el conector la busca ----------------
    const r = await fetch(`${env['SUPABASE_URL']}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env['SUPABASE_ANON_KEY']}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ pin: '483920' })
    });
    expect(r.status).toBe(200);
    const { empleado, session } = (await r.json()) as {
      empleado: { id: string; nombre: string; rol: 'owner' | 'employee' };
      session: { access_token: string; refresh_token: string; expires_at: number };
    };

    guardarSesion({
      empleadoId: empleado.id,
      nombre: empleado.nombre,
      rol: empleado.rol,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt: session.expires_at,
      guardadaEn: new Date().toISOString()
    });

    limpiar();
    const db = new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: ARCHIVO } });

    const conector = new ConectorDeSync(
      {
        supabaseUrl: env['SUPABASE_URL'] as string,
        anonKey: env['SUPABASE_ANON_KEY'] as string,
        powersyncUrl: env['POWERSYNC_URL'] as string
      },
      (rechazos) =>
        guardarEnBuzon(
          { supabaseUrl: env['SUPABASE_URL'] as string, anonKey: env['SUPABASE_ANON_KEY'] as string },
          session.access_token,
          rechazos
        )
    );

    await db.connect(conector);
    await db.waitForFirstSync({ signal: AbortSignal.timeout(45000) });

    // --- El consecutivo, como lo saca el cliente de verdad (README 5.17) -----
    const hoy = new Date().toISOString().slice(0, 10);
    const ultimo = await db.getAll<{ seq: number }>(
      'SELECT seq FROM orders WHERE device_id = ? AND business_day = ? ORDER BY seq DESC LIMIT 1',
      ['K1', hoy]
    );
    const seq = (ultimo[0]?.seq ?? 0) + 1;

    const ordenId = randomUUID();
    const lineaId = randomUUID();
    const pagoId = randomUUID();

    // --- Escribir SOLO en local, en UNA transaccion (README 5.1) ------------
    await db.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO orders (id, device_id, seq, order_source, order_type, status,
           subtotal, discount_total, tax_total, total, business_day, employee_id,
           created_at, ticket_document)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          ordenId, 'K1', seq, 'admin', 'dine_in', 'pending',
          9900, 0, 0, 9900, hoy, EMPLEADO,
          new Date().toISOString(), JSON.stringify({ number: `K1-${seq}` })
        ]
      );
      await tx.execute(
        `INSERT INTO order_items (id, order_id, product_id, qty, unit_price, line_total, variant_selection)
         VALUES (?,?,?,?,?,?,?)`,
        [lineaId, ordenId, PRODUCTO, 2, 4950, 9900, '[]']
      );
      await tx.execute(
        `INSERT INTO order_payments (id, order_id, method, amount) VALUES (?,?,?,?)`,
        [pagoId, ordenId, 'cash', 9900]
      );
    });

    // --- Y esperar a que el conector haga su trabajo ------------------------
    const desde = Date.now();
    let pendientes = 1;
    while (Date.now() - desde < 30000) {
      const cola = await db.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud');
      pendientes = cola[0]?.n ?? 0;
      if (pendientes === 0) break;
      await new Promise((listo) => setTimeout(listo, 500));
    }
    console.log('cola pendiente tras subir ->', pendientes);
    expect(pendientes).toBe(0);

    // --- Comprobar en Postgres, no en la replica ---------------------------
    const enServidor = await fetch(
      `${env['SUPABASE_URL']}/rest/v1/orders?id=eq.${ordenId}` +
        '&select=id,seq,total,ticket_document,order_items(id),order_payments(amount)',
      {
        headers: {
          apikey: env['SUPABASE_ANON_KEY'] as string,
          Authorization: `Bearer ${session.access_token}`
        }
      }
    );
    const filas = (await enServidor.json()) as {
      id: string;
      total: number;
      order_items: unknown[];
      order_payments: { amount: number }[];
    }[];
    console.log('en Postgres ->', JSON.stringify(filas));

    expect(filas).toHaveLength(1);
    expect(filas[0]?.total).toBe(9900);
    expect(filas[0]?.order_items).toHaveLength(1);
    expect(filas[0]?.order_payments?.[0]?.amount).toBe(9900);

    await db.disconnectAndClear();
    await db.close();
  }, 120000);
});
