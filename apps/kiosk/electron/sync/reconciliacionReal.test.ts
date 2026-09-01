import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppSchema } from '@agk/db';
import { businessDayOf } from '@agk/core';

/**
 * LA RECONCILIACION, CONTRA DEV. Capa 7 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync/reconciliacionReal
 *
 * La comparacion en si ya esta probada sin red en `reconciliacion.test.ts`. Lo
 * que SOLO se puede probar contra un servidor de verdad son las dos consultas:
 *
 *   - que la lista de ordenes del dia venga completa y no truncada;
 *   - que el conteo de pagos sea el DEL DIA y no el de la tabla entera.
 *
 * El segundo es el fragil. PostgREST filtra por una tabla embebida solo si el
 * join es `!inner`; sin eso devuelve TODOS los pagos con el objeto anidado en
 * null, y el conteo sale siendo el historico completo. Un informe que compara
 * los pagos de hoy contra los de siempre diria "no cuadra" todos los dias, y a
 * la semana nadie lo mira.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-reconc-'));
const raiz = mkdtempSync(join(tmpdir(), 'agk-reconc-bk-'));

vi.mock('electron', () => ({
  app: { getPath: () => carpeta },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (t: string) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0xff)),
    decryptString: (b: Buffer) => Buffer.from([...b].map((x) => x ^ 0xff)).toString('utf8')
  }
}));

const { leerServidor, reconciliar } = await import('./reconciliacion.js');
const { respaldar } = await import('./respaldo.js');

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const URL_BASE = env['SUPABASE_URL'] as string;
const ANON = env['SUPABASE_ANON_KEY'] as string;
const DESTINO = { supabaseUrl: URL_BASE, anonKey: ANON };
const ARCHIVO = 'reconciliacion-e2e.db';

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
  rmSync(raiz, { recursive: true, force: true });
});

describe.skipIf(process.env['E2E'] !== '1')('la reconciliacion contra dev', () => {
  it('local y servidor coinciden orden por orden, y los pagos son los del dia', async () => {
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

    const { guardarSesion } = await import('../auth/sessionStore.js');
    const { ConectorDeSync } = await import('./conector.js');
    const { guardarEnBuzon } = await import('./buzon.js');

    guardarSesion({
      empleadoId: empleado.id,
      nombre: empleado.nombre,
      rol: empleado.rol,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt: session.expires_at,
      guardadaEn: new Date().toISOString()
    });

    limpiarArchivo();
    const base = new PowerSyncDatabase({ schema: AppSchema, database: { dbFilename: ARCHIVO } });
    db = base;

    await base.connect(
      new ConectorDeSync(
        { supabaseUrl: URL_BASE, anonKey: ANON, powersyncUrl: env['POWERSYNC_URL'] as string },
        (rechazos) => guardarEnBuzon(DESTINO, session.access_token, rechazos)
      )
    );
    await base.waitForFirstSync({ signal: AbortSignal.timeout(45000) });

    const dia = businessDayOf(new Date());

    // La bajada puede tardar un momento mas que el primer checkpoint, asi que
    // se reintenta en vez de fallar por una carrera que no es el objeto del
    // test. Si en 45 s no converge, ahi si hay algo que mirar.
    let informe = await reconciliar(base, DESTINO, session.access_token, dia);
    const desde = Date.now();
    while (informe.faltanEnLocal.length > 0 && Date.now() - desde < 45000) {
      await new Promise((listo) => setTimeout(listo, 1000));
      informe = await reconciliar(base, DESTINO, session.access_token, dia);
    }

    console.log('el informe ->', JSON.stringify(informe, null, 2));

    // Nada de esta PC se quedo sin subir, y nada del servidor se quedo sin
    // bajar. Es la afirmacion que el README 5.19 quiere poder hacer.
    expect(informe.faltanEnElServidor).toEqual([]);
    expect(informe.faltanEnLocal).toEqual([]);
    expect(informe.totalesDistintos).toEqual([]);
    expect(informe.ordenes.local).toBe(informe.ordenes.servidor);
    expect(informe.totales.local).toBe(informe.totales.servidor);

    // Los pagos del dia coinciden de los dos lados. Ojo con lo que esto NO
    // prueba: hoy en dev TODOS los pagos son de hoy, asi que un filtro por dia
    // roto daria el mismo numero. Lo que discrimina es el test de abajo.
    expect(informe.pagos.servidor).toBe(informe.pagos.local);

    // --- Y el respaldo, SOBRE LA REPLICA CONECTADA (README 5.18) -----------
    // Los tests de respaldo.test.ts corren contra una base ociosa. En la PC del
    // negocio el respaldo pasa con el motor conectado y sincronizando, que es
    // cuando SQLite tiene mas de una conexion viva y `VACUUM INTO` podria
    // tropezar con un bloqueo. Aca se prueba en esa condicion.
    const carpeta = join(raiz, 'backups');
    const copia = await respaldar(base, carpeta, dia, null);
    console.log('respaldo en caliente ->', JSON.stringify(copia));
    expect(copia.ok).toBe(true);

    // Y la copia se abre y tiene las mismas ordenes del dia que la original.
    const respaldoAbierto = new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: copia.archivo as string }
    });
    try {
      const enLaCopia = await respaldoAbierto.getAll<{ n: number }>(
        'SELECT count(*) AS n FROM orders WHERE business_day = ?',
        [dia]
      );
      expect(enLaCopia[0]?.n).toBe(informe.ordenes.local);

      // Y la COLA viaja con ella. Es lo unico que este respaldo puede salvar y
      // ningun otro: lo que el servidor todavia no tiene.
      const tieneCola = await respaldoAbierto.getAll(
        "SELECT name FROM sqlite_master WHERE name = 'ps_crud'"
      );
      expect(tieneCola).toHaveLength(1);
    } finally {
      await respaldoAbierto.close();
    }
  }, 180000);

  it('EL FILTRO POR DIA FILTRA DE VERDAD: un dia sin ventas da cero', async () => {
    // Este es el test que discrimina, y por eso vale mas que el de arriba.
    //
    // PostgREST filtra por una tabla embebida SOLO si el join es `!inner`. Sin
    // eso devuelve todos los pagos con el objeto anidado en null, y el conteo
    // sale siendo el historico completo. Preguntando por un dia en el que el
    // negocio ni existia, la respuesta correcta es 0 y la respuesta de un join
    // roto es "todos" — dos numeros que no se pueden confundir.
    const r = await fetch(`${URL_BASE}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '483920' })
    });
    const { session } = (await r.json()) as { session: { access_token: string } };

    const vacio = await leerServidor(DESTINO, session.access_token, '2020-01-01');

    expect(vacio.ordenes).toEqual([]);
    expect(vacio.pagos).toBe(0);

    // Y que ese cero no sea trivial: la tabla TIENE pagos. Sin esta linea, una
    // base vacia haria pasar el test sin probar nada.
    const historico = await fetch(`${URL_BASE}/rest/v1/order_payments?select=id&limit=1`, {
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${session.access_token}`,
        Prefer: 'count=exact'
      }
    });
    const todos = Number.parseInt(
      (historico.headers.get('content-range') ?? '0/0').split('/')[1] ?? '0',
      10
    );
    console.log('pagos en 2020-01-01: 0, de', todos, 'que hay en la tabla');
    expect(todos).toBeGreaterThan(0);
  }, 60000);
});
