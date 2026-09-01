import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PowerSyncDatabase } from '@powersync/node';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppSchema } from '@agk/db';
import {
  CUANTOS_SE_GUARDAN,
  carpetaEspejo,
  cualesSobran,
  nombreDelRespaldo,
  respaldar
} from './respaldo.js';

/**
 * EL RESPALDO NOCTURNO (README 5.18).
 *
 * TESTING pide "la copia de db.backup() abre y tiene los mismos datos", y eso
 * es lo unico que hace util a un respaldo: un archivo que se escribe y nadie
 * vuelve a abrir es una carpeta que ocupa disco. Aca se abre de verdad.
 *
 * La base es de verdad, contra un directorio temporal: simular SQLite probaria
 * el simulacro, y lo que hay que probar es que `VACUUM INTO` produce una copia
 * consistente a traves del SDK.
 */

const raiz = mkdtempSync(join(tmpdir(), 'agk-respaldo-'));
const CARPETA = join(raiz, 'backups');
const ESPEJO = join(raiz, 'espejo');
let cuantas = 0;

afterAll(() => {
  rmSync(raiz, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(CARPETA, { recursive: true, force: true });
  rmSync(ESPEJO, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('cuales sobran', () => {
  it('con menos de siete no sobra ninguno', () => {
    const cinco = ['2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01'].map(
      nombreDelRespaldo
    );

    expect(cualesSobran(cinco)).toEqual([]);
  });

  it('con nueve sobran los DOS MAS VIEJOS', () => {
    const dias = [
      '2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28',
      '2026-08-29', '2026-08-30', '2026-08-31', '2026-09-01'
    ];

    expect(cualesSobran(dias.map(nombreDelRespaldo))).toEqual([
      nombreDelRespaldo('2026-08-24'),
      nombreDelRespaldo('2026-08-25')
    ]);
  });

  it('el orden sale del NOMBRE, aunque lleguen desordenados', () => {
    // readdirSync no promete orden, y la fecha del sistema de archivos cambia
    // con una copia o una restauracion. La fecha ISO del nombre no.
    const desordenados = [
      '2026-09-01', '2026-08-24', '2026-08-30', '2026-08-25', '2026-08-31',
      '2026-08-26', '2026-08-29', '2026-08-27', '2026-08-28'
    ].map(nombreDelRespaldo);

    expect(cualesSobran(desordenados)).toEqual([
      nombreDelRespaldo('2026-08-24'),
      nombreDelRespaldo('2026-08-25')
    ]);
  });

  it('NO toca nada que no haya escrito este codigo', () => {
    // Es la diferencia entre limpiar respaldos viejos y borrar lo que alguien
    // dejo en la carpeta. Tambien deja afuera los `.parcial` de una copia que
    // se corto a la mitad.
    const mezcla = [
      'notas.txt',
      'replica.db',
      'replica-2026-08-24.db.parcial',
      'respaldo-viejo.db',
      ...['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28',
          '2026-08-29', '2026-08-30', '2026-08-31'].map(nombreDelRespaldo)
    ];

    expect(cualesSobran(mezcla)).toEqual([nombreDelRespaldo('2026-08-24')]);
  });

  it('siete es siete', () => {
    expect(CUANTOS_SE_GUARDAN).toBe(7);
  });
});

describe('la carpeta de afuera', () => {
  it('se puede fijar a mano', () => {
    vi.stubEnv('RESPALDO_ESPEJO', 'D:\\\\respaldos');
    expect(carpetaEspejo()).toBe('D:\\\\respaldos');
  });

  it('si no, sale de OneDrive', () => {
    vi.stubEnv('RESPALDO_ESPEJO', '');
    vi.stubEnv('OneDrive', join(raiz, 'od'));
    expect(carpetaEspejo()).toContain('Apple Green');
  });

  it('sin OneDrive no hay copia de afuera, y eso NO es un error', () => {
    // Una PC sin OneDrive respalda igual. Devolver una ruta inventada seria
    // escribir en un lugar que nadie mira.
    vi.stubEnv('RESPALDO_ESPEJO', '');
    vi.stubEnv('OneDrive', '');
    expect(carpetaEspejo()).toBeNull();
  });
});

describe('la copia, contra una base de verdad', () => {
  /**
   * Una base NUEVA por test. En Windows el archivo queda tomado si un test
   * murio antes de cerrarla, y entonces el `rm` del siguiente falla con EPERM y
   * el error real queda enterrado bajo seis fallos en cascada.
   */
  const abrir = (): PowerSyncDatabase => {
    cuantas += 1;
    return new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: join(raiz, `origen-${cuantas}.db`) }
    });
  };

  it('LA COPIA ABRE Y TIENE LOS MISMOS DATOS', async () => {
    // El renglon de TESTING 8. Un respaldo que no se puede abrir es una carpeta
    // que ocupa disco y una falsa tranquilidad.
    const db = abrir();
    await db.execute(
      `INSERT INTO products (id, category_id, name, price, is_available, is_active)
       VALUES (?,?,?,?,?,?)`,
      ['01930000-8888-7000-8000-000000000101', null, 'Casado', 4500, 1, 1]
    );

    const r = await respaldar(db, CARPETA, '2026-09-01', null);
    expect(r.ok).toBe(true);
    expect(existsSync(r.archivo as string)).toBe(true);

    // Se abre la COPIA como una base cualquiera y se le pregunta.
    const copia = new PowerSyncDatabase({
      schema: AppSchema,
      database: { dbFilename: r.archivo as string }
    });
    try {
      const filas = await copia.getAll<{ name: string; price: number }>(
        'SELECT name, price FROM products WHERE id = ?',
        ['01930000-8888-7000-8000-000000000101']
      );
      expect(filas[0]).toEqual({ name: 'Casado', price: 4500 });
    } finally {
      await copia.close();
      await db.close();
    }
  }, 60000);

  it('rota a siete y borra los viejos', async () => {
    const db = abrir();
    try {
      mkdirSync(CARPETA, { recursive: true });
      // Ocho respaldos viejos de mentira, mas uno de verdad = nueve.
      for (const d of ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27',
                       '2026-08-28', '2026-08-29', '2026-08-30', '2026-08-31']) {
        writeFileSync(join(CARPETA, nombreDelRespaldo(d)), 'viejo', 'utf8');
      }

      const r = await respaldar(db, CARPETA, '2026-09-01', null);

      expect(r.ok).toBe(true);
      expect(r.borrados).toBe(2);
      const quedan = readdirSync(CARPETA).filter((a) => a.endsWith('.db')).sort();
      expect(quedan).toHaveLength(CUANTOS_SE_GUARDAN);
      expect(quedan[0]).toBe(nombreDelRespaldo('2026-08-26'));
      expect(quedan[6]).toBe(nombreDelRespaldo('2026-09-01'));
    } finally {
      await db.close();
    }
  }, 60000);

  it('no deja archivos a medias con nombre de respaldo', async () => {
    const db = abrir();
    try {
      await respaldar(db, CARPETA, '2026-09-01', null);
      // El `.parcial` existe mientras se escribe y no despues. Un archivo a
      // medias con nombre de respaldo es el peor archivo posible en una carpeta
      // a la que alguien va a acudir un dia malo.
      expect(readdirSync(CARPETA).some((a) => a.endsWith('.parcial'))).toBe(false);
    } finally {
      await db.close();
    }
  }, 60000);

  it('el mismo dia dos veces no acumula: se sobreescribe', async () => {
    const db = abrir();
    try {
      await respaldar(db, CARPETA, '2026-09-01', null);
      await respaldar(db, CARPETA, '2026-09-01', null);

      expect(readdirSync(CARPETA).filter((a) => a.endsWith('.db'))).toHaveLength(1);
    } finally {
      await db.close();
    }
  }, 60000);

  it('copia afuera, y afuera guarda UNA sola', async () => {
    const db = abrir();
    try {
      mkdirSync(ESPEJO, { recursive: true });
      writeFileSync(join(ESPEJO, nombreDelRespaldo('2026-08-20')), 'viejo', 'utf8');

      const r = await respaldar(db, CARPETA, '2026-09-01', ESPEJO);

      expect(r.espejo).toBe(join(ESPEJO, nombreDelRespaldo('2026-09-01')));
      // La carpeta del negocio no es un archivo historico: es el bote
      // salvavidas si el disco muere.
      expect(readdirSync(ESPEJO)).toEqual([nombreDelRespaldo('2026-09-01')]);
    } finally {
      await db.close();
    }
  }, 60000);

  it('que falle la copia de afuera NO invalida el respaldo local', async () => {
    // OneDrive pausado, disco lleno, permisos. El local es el que importa.
    const db = abrir();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      // Un archivo donde deberia ir la carpeta: mkdir falla.
      writeFileSync(ESPEJO, 'esto no es una carpeta', 'utf8');

      const r = await respaldar(db, CARPETA, '2026-09-01', ESPEJO);

      expect(r.ok).toBe(true);
      expect(r.espejo).toBeUndefined();
      expect(existsSync(r.archivo as string)).toBe(true);
    } finally {
      await db.close();
      rmSync(ESPEJO, { force: true });
    }
  }, 60000);

  it('NUNCA lanza: un respaldo roto no puede tumbar una venta', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rota = { execute: () => Promise.reject(new Error('disco lleno')) };

    const r = await respaldar(rota, CARPETA, '2026-09-01', null);

    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('disco lleno');
  });
});
