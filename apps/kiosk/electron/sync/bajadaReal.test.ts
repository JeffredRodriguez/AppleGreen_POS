import { readFileSync, rmSync } from 'node:fs';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it } from 'vitest';
import { AppSchema } from '@agk/db';

/**
 * LA BAJADA, CONTRA LA INSTANCIA DE VERDAD. Capa 7 de TESTING.
 *
 * NO corre con `pnpm test`: toca la red, tarda y necesita credenciales. Se
 * corre a mano:
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync
 *
 * Lo que prueba, y que ninguna otra capa puede probar: que los sync streams
 * desplegados y el AppSchema de packages/db hablen del mismo esquema. El test
 * de paridad compara el .prisma contra el AppSchema; ESTE compara el AppSchema
 * contra lo que el servicio entrega de verdad.
 *
 * Es el hueco por el que se colo toda F1: la instancia sincronizaba feliz y
 * bajaba cero filas, porque las reglas hablaban de tablas que ya no existian.
 */

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const ARCHIVO = 'bajada-e2e.db';

afterAll(() => {
  for (const sufijo of ['', '-shm', '-wal']) {
    rmSync(`${ARCHIVO}${sufijo}`, { force: true });
  }
});

describe.skipIf(process.env['E2E'] !== '1')('la replica local se llena', () => {
  it('el catalogo, los empleados y las ordenes bajan a SQLite', async () => {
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

    // Arranca de cero a proposito: una replica con datos viejos podria hacer
    // pasar el test sin que el servicio haya entregado nada.
    for (const sufijo of ['', '-shm', '-wal']) {
      rmSync(`${ARCHIVO}${sufijo}`, { force: true });
    }

    const db = new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: ARCHIVO }
    });

    await db.connect({
      fetchCredentials: () =>
        Promise.resolve({ endpoint: env['POWERSYNC_URL'] as string, token: session.access_token }),
      uploadData: () => Promise.resolve()
    });

    await db.waitForFirstSync({ signal: AbortSignal.timeout(45000) });

    const contar = async (tabla: string): Promise<number> => {
      const filas = await db.getAll<{ n: number }>(`SELECT count(*) AS n FROM ${tabla}`);
      return filas[0]?.n ?? 0;
    };

    const conteo = {
      categories: await contar('categories'),
      products: await contar('products'),
      employees: await contar('employees'),
      orders: await contar('orders'),
      order_items: await contar('order_items'),
      order_payments: await contar('order_payments')
    };
    console.log('bajaron ->', JSON.stringify(conteo));

    // El catalogo y el empleado sembrados en dev tienen que estar.
    expect(conteo.categories).toBeGreaterThan(0);
    expect(conteo.products).toBeGreaterThan(0);
    expect(conteo.employees).toBeGreaterThan(0);

    // Y las ordenes que subio subidaReal.test.ts, con sus hijos.
    expect(conteo.orders).toBeGreaterThan(0);
    expect(conteo.order_items).toBeGreaterThan(0);
    expect(conteo.order_payments).toBeGreaterThan(0);

    // El hash tiene que llegar entero: sin el no hay login sin red (README 5.8).
    const empleados = await db.getAll<{ name: string; pin_hash: string; role: string }>(
      'SELECT name, pin_hash, role FROM employees'
    );
    console.log('empleado ->', empleados[0]?.name, '/', empleados[0]?.role);
    expect(empleados[0]?.pin_hash).toMatch(/^pbkdf2-sha256\$/);

    // Y el dinero tiene que seguir siendo entero del otro lado del cable.
    const ordenes = await db.getAll<{ total: number; subtotal: number }>(
      'SELECT total, subtotal FROM orders LIMIT 1'
    );
    expect(Number.isInteger(ordenes[0]?.total)).toBe(true);

    await db.disconnectAndClear();
    await db.close();
  }, 90000);
});
