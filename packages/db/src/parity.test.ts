import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AppSchema, COLUMNAS, TABLAS_SOLO_DEL_SERVIDOR } from './appSchema.js';
import { leerSchemaPrisma } from './prismaSchema.js';
import type { ColumnaPostgres } from './prismaSchema.js';

/**
 * PARIDAD POSTGRES <-> REPLICA LOCAL (TESTING 4.2).
 *
 * POR QUE EXISTE, con nombre propio: es exactamente el drift que hoy tiene
 * `pos-modern-v2`, donde el schema de Postgres vive en Prisma y el de SQLite
 * esta escrito a mano sin nada que los compare. Dos verdades sobre la misma
 * tabla, y la que se descubre tarde es siempre la del cliente.
 *
 * Se comparan ARCHIVOS, no la base: la paridad tiene que poder comprobarse en
 * CI, sin Postgres y sin credenciales.
 */

const aqui = dirname(fileURLToPath(import.meta.url));
const PRISMA = join(aqui, '..', 'prisma', 'schema.prisma');

const tablas = leerSchemaPrisma(readFileSync(PRISMA, 'utf8'));
const porNombre = new Map(tablas.map((t) => [t.nombre, t]));

/**
 * Los tres tipos locales, y a que tipo de Postgres corresponde cada uno.
 *
 * `real` NO aparece como destino de nada. Es deliberado: no hay ningun tipo de
 * Postgres que deba bajar como punto flotante en este proyecto, porque no hay
 * ningun numero que no sea dinero entero o una cuenta.
 */
function tipoLocalEsperado(columna: ColumnaPostgres): 'text' | 'integer' {
  // Un arreglo baja serializado, sea de lo que sea.
  if (columna.esArreglo) return 'text';

  switch (columna.tipo) {
    case 'Int':
    case 'BigInt':
    case 'Boolean': // no hay boolean local: 0 y 1
      return 'integer';
    case 'String':
    case 'DateTime': // no hay tipo fecha: ISO-8601 con Z, o 'YYYY-MM-DD'
    case 'Json':
    case 'Bytes':
      return 'text';
    default:
      // Los enum de Postgres bajan como su etiqueta.
      return 'text';
  }
}

/** Las columnas que llevan plata. Ninguna puede ser `real` en ningun lado. */
const COLUMNAS_DE_DINERO = new Set([
  'price',
  'price_delta',
  'unit_price',
  'line_total',
  'subtotal',
  'discount_total',
  'tax_total',
  'total',
  'amount',
  'value',
  'opening_amount',
  'counted_amount',
  'expected_amount',
  'cash_sales',
  'movements_total',
  'difference'
]);

describe('el AppSchema se construye de verdad', () => {
  // Los chequeos de abajo leen COLUMNAS, que es un objeto plano y siempre se
  // deja leer. Construir el Schema del motor es otra cosa: un nombre de columna
  // que el SDK rechace, o un cambio de su API, revienta ACA — y sin este test
  // reventaria al arrancar la app en el mostrador, que es el peor lugar.
  it('el SDK acepta las catorce tablas', () => {
    expect(AppSchema).toBeDefined();
    expect(Object.keys(COLUMNAS)).toHaveLength(14);
  });

  it('ninguna tabla declara `id`: el motor lo da por sentado', () => {
    const conId = Object.entries(COLUMNAS)
      .filter(([, cols]) => 'id' in cols)
      .map(([t]) => t);

    expect(conId).toEqual([]);
  });

  it('ninguna tabla queda sin columnas', () => {
    const vacias = Object.entries(COLUMNAS)
      .filter(([, cols]) => Object.keys(cols).length === 0)
      .map(([t]) => t);

    expect(vacias).toEqual([]);
  });
});

describe('toda tabla de Postgres existe en la replica', () => {
  it('no falta ninguna, salvo las declaradas como solo del servidor', () => {
    const faltantes = tablas
      .map((t) => t.nombre)
      .filter((n) => COLUMNAS[n] === undefined && !TABLAS_SOLO_DEL_SERVIDOR.includes(n));

    // Si esto falla, o se agrega la tabla al AppSchema o se declara en
    // TABLAS_SOLO_DEL_SERVIDOR. Lo que no se puede es dejarla afuera en
    // silencio: eso es una vista que no carga en la PC del negocio y nadie
    // sabe por que.
    expect(faltantes).toEqual([]);
  });

  it('la replica no inventa tablas que Postgres no tiene', () => {
    const inventadas = Object.keys(COLUMNAS).filter((n) => !porNombre.has(n));

    expect(inventadas).toEqual([]);
  });

  it('lo declarado como solo del servidor existe de verdad en Postgres', () => {
    const fantasmas = TABLAS_SOLO_DEL_SERVIDOR.filter((n) => !porNombre.has(n));

    expect(fantasmas).toEqual([]);
  });
});

describe('toda columna existe en los dos lados', () => {
  for (const tabla of tablas) {
    const locales = COLUMNAS[tabla.nombre];
    if (locales === undefined) continue;

    it(`${tabla.nombre}: las mismas columnas`, () => {
      // `id` no se declara en el schema local: el motor lo da por sentado como
      // clave primaria de texto. Declararlo seria el error.
      const enPostgres = tabla.columnas.map((c) => c.nombre).filter((n) => n !== 'id');
      const enLocal = Object.keys(locales);

      expect([...enLocal].sort()).toEqual([...enPostgres].sort());
    });
  }
});

describe('los tipos son compatibles', () => {
  for (const tabla of tablas) {
    const locales = COLUMNAS[tabla.nombre];
    if (locales === undefined) continue;

    it(`${tabla.nombre}: cada columna baja al tipo que le toca`, () => {
      const discrepancias: string[] = [];

      for (const columna of tabla.columnas) {
        if (columna.nombre === 'id') continue;
        const local = locales[columna.nombre];
        if (local === undefined) continue; // ya lo reporta el bloque anterior

        const esperado = tipoLocalEsperado(columna);
        if (local !== esperado) {
          discrepancias.push(
            `${columna.nombre}: Postgres ${columna.tipo}${columna.esArreglo ? '[]' : ''} -> esperaba '${esperado}', el local dice '${local}'`
          );
        }
      }

      expect(discrepancias).toEqual([]);
    });
  }
});

describe('ninguna columna de dinero es punto flotante', () => {
  it('en Postgres son Int y nunca Float ni Decimal', () => {
    const malas = tablas.flatMap((t) =>
      t.columnas
        .filter((c) => COLUMNAS_DE_DINERO.has(c.nombre) && c.tipo !== 'Int')
        .map((c) => `${t.nombre}.${c.nombre} es ${c.tipo}`)
    );

    // README 5.15: es el punto 12 de la lista corta de TESTING, lo que no se
    // recorta ni aunque haya que recortar.
    expect(malas).toEqual([]);
  });

  it('en la replica son integer y nunca real', () => {
    const malas = Object.entries(COLUMNAS).flatMap(([tabla, cols]) =>
      Object.entries(cols)
        .filter(([nombre, tipo]) => COLUMNAS_DE_DINERO.has(nombre) && tipo !== 'integer')
        .map(([nombre, tipo]) => `${tabla}.${nombre} es ${tipo}`)
    );

    expect(malas).toEqual([]);
  });

  it('la replica no usa `real` en NINGUNA columna', () => {
    // Ni siquiera fuera del dinero. Si algun dia hace falta un flotante de
    // verdad, que sea una decision con su porque, no un descuido heredado.
    const flotantes = Object.entries(COLUMNAS).flatMap(([tabla, cols]) =>
      Object.entries(cols)
        .filter(([, tipo]) => tipo === 'real')
        .map(([nombre]) => `${tabla}.${nombre}`)
    );

    expect(flotantes).toEqual([]);
  });
});

describe('el lector del schema de Prisma no se traga las relaciones', () => {
  // Si el lector contara los campos de relacion como columnas, TODO el chequeo
  // de arriba fallaria a lo loco y alguien lo "arreglaria" relajandolo. Estos
  // dos casos fijan que lo que lee es lo que hay.
  it('orders tiene device_id pero no un campo `employee`', () => {
    const orders = porNombre.get('orders');
    const nombres = orders?.columnas.map((c) => c.nombre) ?? [];

    expect(nombres).toContain('device_id');
    expect(nombres).toContain('employee_id');
    expect(nombres).not.toContain('employee');
    expect(nombres).not.toContain('items');
  });

  it('resuelve los @map a nombres de columna reales', () => {
    const products = porNombre.get('products');
    const nombres = products?.columnas.map((c) => c.nombre) ?? [];

    expect(nombres).toContain('category_id');
    expect(nombres).not.toContain('categoryId');
  });
});
