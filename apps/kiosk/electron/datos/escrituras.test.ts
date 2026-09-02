import { describe, expect, it } from 'vitest';
import { aplicar, escrituraSchema } from './escrituras.js';
import type { BaseEscribible, Transaccion } from './escrituras.js';

/**
 * LO QUE EL RENDERER PUEDE ESCRIBIR (TESTING capa 4).
 *
 * Se prueba con una base falsa que anota el SQL. Lo que importa no es que
 * SQLite lo ejecute —eso lo prueba el E2E— sino QUE se manda: un UPDATE que
 * toca dos columnas cuando tenia que tocar una es un precio pisado por otra
 * PC, y no se ve en ningun error.
 */

const CAT = '01930000-5555-7000-8000-000000000001';
const PROD = '01930000-5555-7000-8000-000000000002';

interface Anotado {
  sql: string;
  params: unknown[];
}

function baseFalsa(respuestas: Record<string, unknown[]> = {}): {
  db: BaseEscribible;
  hecho: Anotado[];
} {
  const hecho: Anotado[] = [];

  const tx: Transaccion = {
    execute: (sql, params = []) => {
      hecho.push({ sql, params });
      return Promise.resolve(undefined);
    },
    getAll: <T,>(sql: string, params: unknown[] = []) => {
      hecho.push({ sql, params });
      // La clave es la primera palabra util de la consulta, para no tener que
      // repetir el SQL entero en cada test.
      for (const [pista, filas] of Object.entries(respuestas)) {
        if (sql.includes(pista)) return Promise.resolve(filas as T[]);
      }
      return Promise.resolve([] as T[]);
    }
  };

  return {
    hecho,
    db: { writeTransaction: <T,>(fn: (t: Transaccion) => Promise<T>) => fn(tx) }
  };
}

const categoria = { id: CAT, nombre: 'Bebidas', orden: 1, activa: true, eliminada: false };
const producto = {
  id: PROD,
  categoriaId: CAT,
  nombre: 'Café',
  precio: 1500,
  foto: null,
  disponible: true,
  activo: true,
  eliminado: false
};

describe('el contrato de lo que cruza', () => {
  it('rechaza un nombre de operacion que no existe', () => {
    expect(escrituraSchema.safeParse({ nombre: 'borrarTodo', id: PROD }).success).toBe(false);
  });

  it('rechaza un producto con precio negativo antes de tocar la base', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'guardarProducto',
      producto: { ...producto, precio: -1 }
    });
    expect(leido.success).toBe(false);
  });

  it('rechaza un id que no es uuid', () => {
    expect(escrituraSchema.safeParse({ nombre: 'eliminarProducto', id: 'x' }).success).toBe(false);
  });
});

describe('guardar', () => {
  it('inserta cuando la fila no existe', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'guardarCategoria', categoria });

    const escritura = hecho.find((h) => h.sql.startsWith('INSERT'));
    expect(escritura?.sql).toMatch(/INSERT INTO categories/);
    expect(escritura?.params[0]).toBe(CAT);
  });

  it('actualiza cuando ya existe, en vez de insertar de nuevo', async () => {
    const { db, hecho } = baseFalsa({
      'FROM categories WHERE id': [{ name: 'Otro nombre', sort_order: 9, is_active: 1 }]
    });

    await aplicar(db, { nombre: 'guardarCategoria', categoria });

    expect(hecho.some((h) => h.sql.startsWith('INSERT'))).toBe(false);
    expect(hecho.some((h) => h.sql.startsWith('UPDATE categories SET'))).toBe(true);
  });

  /**
   * EL UPDATE MANDA SOLO LO QUE CAMBIO, y no es una optimizacion: el motor de
   * sync sube las columnas que TOCO el update. Escribirlas todas hacia que
   * corregir una tilde en el nombre subiera tambien el precio, pisando el que
   * otra PC acababa de cambiar.
   */
  it('solo escribe las columnas que cambiaron', async () => {
    const { db, hecho } = baseFalsa({
      'FROM products WHERE id': [
        {
          category_id: CAT,
          name: 'Cafe',
          price: 1500,
          image_url: null,
          is_available: 1,
          is_active: 1
        }
      ],
      'SELECT deleted_at FROM categories': [{ deleted_at: null }]
    });

    await aplicar(db, { nombre: 'guardarProducto', producto: { ...producto, nombre: 'Café' } });

    const update = hecho.find((h) => h.sql.startsWith('UPDATE products'));
    expect(update?.sql).toBe('UPDATE products SET name = ? WHERE id = ?');
    expect(update?.params).toEqual(['Café', PROD]);
  });

  /** Abrir un producto y darle a Guardar sin tocar nada no manda nada. */
  it('si no cambio nada, no escribe', async () => {
    const { db, hecho } = baseFalsa({
      'FROM products WHERE id': [
        {
          category_id: CAT,
          name: 'Café',
          price: 1500,
          image_url: null,
          is_available: 1,
          is_active: 1
        }
      ],
      'SELECT deleted_at FROM categories': [{ deleted_at: null }]
    });

    const r = await aplicar(db, { nombre: 'guardarProducto', producto });

    expect(r).toEqual({ ok: true });
    expect(hecho.some((h) => /^(INSERT|UPDATE)/.test(h.sql))).toBe(false);
  });

  /**
   * La replica devuelve enteros y el dominio manda enteros, pero una columna
   * puede volver como texto segun la consulta. Comparadas con `===` se verian
   * distintas y cada guardado mandaria columnas que no cambiaron.
   */
  it('un 1 y un "1" son la misma columna', async () => {
    const { db, hecho } = baseFalsa({
      'FROM products WHERE id': [
        {
          category_id: CAT,
          name: 'Café',
          price: '1500',
          image_url: null,
          is_available: '1',
          is_active: '1'
        }
      ],
      'SELECT deleted_at FROM categories': [{ deleted_at: null }]
    });

    await aplicar(db, { nombre: 'guardarProducto', producto });

    expect(hecho.some((h) => /^(INSERT|UPDATE)/.test(h.sql))).toBe(false);
  });

  /**
   * Guardar no borra ni restaura: son operaciones distintas. Si `deleted_at`
   * entrara aca, guardar un producto borrado lo reviviria sin que nadie lo
   * pidiera.
   */
  it('guardar no toca deleted_at', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT deleted_at FROM categories': [{ deleted_at: null }],
      'FROM products WHERE id': [
        {
          category_id: CAT,
          name: 'Otro',
          price: 999,
          image_url: null,
          is_available: 0,
          is_active: 1
        }
      ]
    });

    await aplicar(db, { nombre: 'guardarProducto', producto });

    // Solo las ESCRITURAS. La lectura que comprueba la categoria si nombra la
    // columna, y eso esta bien: mirar no es escribir.
    const escrituras = hecho.filter((h) => /^(INSERT|UPDATE)/.test(h.sql));
    expect(escrituras.length).toBeGreaterThan(0);
    expect(escrituras.some((h) => h.sql.includes('deleted_at'))).toBe(false);
  });

  it('no guarda un producto en una categoria que no existe', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(db, { nombre: 'guardarProducto', producto });

    expect(r).toEqual({ ok: false, motivo: 'Esa categoría ya no existe.' });
    expect(hecho.some((h) => h.sql.startsWith('INSERT INTO products'))).toBe(false);
  });

  it('no guarda un producto en una categoria borrada', async () => {
    const { db } = baseFalsa({
      'SELECT deleted_at FROM categories': [{ deleted_at: '2026-09-01T00:00:00.000Z' }]
    });

    const r = await aplicar(db, { nombre: 'guardarProducto', producto });

    expect(r).toEqual({ ok: false, motivo: 'Esa categoría está borrada.' });
  });

  it('si la categoria existe y esta viva, el producto se guarda', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT deleted_at FROM categories': [{ deleted_at: null }]
    });

    const r = await aplicar(db, { nombre: 'guardarProducto', producto });

    expect(r).toEqual({ ok: true });
    expect(hecho.some((h) => h.sql.startsWith('INSERT INTO products'))).toBe(true);
  });
});

describe('la disponibilidad', () => {
  /**
   * ES SU PROPIA OPERACION Y TOCA UNA SOLA COLUMNA. Si fuera un guardado
   * entero, apagar "se acabo el pollo" desde la lista subiria tambien el precio
   * que esta PC tenia en memoria, y pisaria el que otra acaba de cambiar.
   */
  it('cambia solo is_available', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'disponibilidad', id: PROD, disponible: false });

    const update = hecho.find((h) => h.sql.startsWith('UPDATE'));
    expect(update?.sql).toBe('UPDATE products SET is_available = ? WHERE id = ?');
    expect(update?.params).toEqual([0, PROD]);
  });

  it('prende con 1 y apaga con 0, no con true y false', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(db, { nombre: 'disponibilidad', id: PROD, disponible: true });
    expect(hecho[0]?.params[0]).toBe(1);
  });
});

describe('el borrado suave', () => {
  /**
   * Las dos columnas en el MISMO update. Separadas, existirian filas activas
   * pero borradas y cada pantalla decidiria cual gana.
   */
  it('apaga is_active y sella deleted_at a la vez', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'eliminarProducto', id: PROD }, '2026-09-02T10:00:00.000Z');

    expect(hecho[0]?.sql).toBe('UPDATE products SET is_active = 0, deleted_at = ? WHERE id = ?');
    expect(hecho[0]?.params).toEqual(['2026-09-02T10:00:00.000Z', PROD]);
  });

  it('restaurar deja deleted_at en NULL y vuelve a activar', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'restaurarProducto', id: PROD });

    expect(hecho[0]?.sql).toBe('UPDATE products SET is_active = 1, deleted_at = NULL WHERE id = ?');
  });

  it('NUNCA emite un DELETE', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'eliminarProducto', id: PROD });
    await aplicar(db, { nombre: 'eliminarCategoria', id: CAT });

    expect(hecho.some((h) => h.sql.includes('DELETE'))).toBe(false);
  });
});

describe('borrar una categoria', () => {
  /**
   * Sus productos quedarian apuntando a algo que ninguna pantalla muestra: al
   * tomar orden desaparecerian sin que nadie los haya tocado.
   */
  it('no se puede si todavia tiene productos vivos', async () => {
    const { db, hecho } = baseFalsa({
      'FROM products WHERE category_id': [{ id: PROD }, { id: 'otro' }]
    });

    const r = await aplicar(db, { nombre: 'eliminarCategoria', id: CAT });

    expect(r).toEqual({
      ok: false,
      motivo: 'Esa categoría todavía tiene 2 productos. Borralos primero.'
    });
    expect(hecho.some((h) => h.sql.startsWith('UPDATE categories'))).toBe(false);
  });

  it('dice "1 producto" en singular cuando queda uno', async () => {
    const { db } = baseFalsa({ 'FROM products WHERE category_id': [{ id: PROD }] });
    const r = await aplicar(db, { nombre: 'eliminarCategoria', id: CAT });
    expect(r).toEqual({
      ok: false,
      motivo: 'Esa categoría todavía tiene 1 producto. Borralo primero.'
    });
  });

  /** Los productos ya borrados no cuentan: por eso la consulta filtra. */
  it('se puede cuando los productos que quedan estan borrados', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(db, { nombre: 'eliminarCategoria', id: CAT }, '2026-09-02T10:00:00.000Z');

    expect(r).toEqual({ ok: true });
    expect(hecho.some((h) => h.sql.startsWith('UPDATE categories SET is_active = 0'))).toBe(true);
  });
});
