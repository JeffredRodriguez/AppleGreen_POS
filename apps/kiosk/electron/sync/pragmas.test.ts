import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppSchema } from '@agk/db';

/**
 * NINGUN PRAGMA SE DA POR PUESTO. SE LEE DE VUELTA.
 *
 * Es la regla que SPIKE.md dejo escrita para F1, y este test es su cumplimiento
 * tardio: el comentario de replica.ts describia `initializeConnection` desde
 * F2, y el codigo abria la base pasando solo el nombre del archivo. O sea que
 * el proyecto entero creia correr con `synchronous = FULL` y corria con
 * `NORMAL`, que en WAL puede perder las ultimas transacciones ante un apagon —
 * justo lo que el criterio 5 del spike existe para evitar.
 *
 * Lo que hace peligroso a un pragma mal puesto:
 *
 * > Y no lanza ningun error. La consulta responde bien, el pragma se aplico de
 * > verdad… en la conexion equivocada. Si nadie lo verifica, el proyecto entero
 * > cree tener FULL y corre con NORMAL.
 *
 * Se abre una base de verdad contra un directorio temporal. Simular SQLite
 * probaria el simulacro, y lo que hay que probar es el POOL del SDK.
 */

const carpeta = mkdtempSync(join(tmpdir(), 'agk-pragmas-'));

vi.mock('electron', () => ({ app: { getPath: () => carpeta } }));

const { PRAGMAS_DE_DURABILIDAD } = await import('./replica.js');

const ARCHIVO = join(carpeta, 'pragmas.db');

afterAll(() => {
  rmSync(carpeta, { recursive: true, force: true });
});

const abrir = (): PowerSyncDatabase =>
  new PowerSyncDatabase({
    schema: AppSchema,
    database: { dbFilename: ARCHIVO, initializeConnection: PRAGMAS_DE_DURABILIDAD }
  });

describe('los pragmas de durabilidad (README 5.18)', () => {
  it('synchronous = FULL, foreign_keys = ON y journal_mode = wal', async () => {
    const db = abrir();
    try {
      // 2 es FULL. 1 seria NORMAL, que es lo que habia sin esto.
      expect((await db.getAll<{ synchronous: number }>('PRAGMA synchronous'))[0]?.synchronous).toBe(
        2
      );
      expect(
        (await db.getAll<{ foreign_keys: number }>('PRAGMA foreign_keys'))[0]?.foreign_keys
      ).toBe(1);
      // WAL lo pone el SDK y es del ARCHIVO, no de la conexion. Se lee igual:
      // la regla es que ninguno se da por puesto.
      expect(
        (await db.getAll<{ journal_mode: string }>('PRAGMA journal_mode'))[0]?.journal_mode
      ).toBe('wal');
    } finally {
      await db.close();
    }
  }, 30000);

  it('EN TODAS LAS CONEXIONES DEL POOL, no solo en una', async () => {
    // El SDK abre una conexion de escritura y cinco de lectura. Un pragma
    // suelto se va a una cualquiera y las otras quedan en NORMAL sin que nada
    // falle. `initializeConnection` corre en cada una, y esto lo comprueba
    // contando las veces que se llamo.
    const vistas: boolean[] = [];
    const db = new PowerSyncDatabase({
      schema: AppSchema,
      database: {
        dbFilename: join(carpeta, 'pool.db'),
        async initializeConnection(conexion: { execute: (s: string) => Promise<unknown> }) {
          await PRAGMAS_DE_DURABILIDAD(conexion);
          const leido = (await conexion.execute('PRAGMA synchronous')) as {
            rows?: { _array?: { synchronous: number }[] };
          };
          vistas.push(leido.rows?._array?.[0]?.synchronous === 2);
        }
      }
    });

    try {
      // Varias lecturas para que el pool abra sus conexiones de verdad.
      await Promise.all(Array.from({ length: 8 }, () => db.getAll('SELECT 1')));

      expect(vistas.length).toBeGreaterThan(1);
      // Ni una sola conexion se queda en NORMAL.
      expect(vistas.every((ok) => ok)).toBe(true);
    } finally {
      await db.close();
    }
  }, 30000);
});
