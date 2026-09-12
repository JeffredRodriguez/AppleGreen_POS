import { describe, expect, it } from 'vitest';
import { hashDePin } from '@agk/core';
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

/* ==========================================================================
   CREAR UNA ORDEN.

   README 5.1: una orden se escribe COMPLETA O NO SE ESCRIBE. Lo que se prueba
   aca es que ninguna de las cuatro tablas pueda quedarse afuera, y que lo que
   la pantalla no puede decidir no lo decida la pantalla.
   ========================================================================== */

const CONTEXTO = {
  deviceId: 'K1',
  employeeId: '01930000-7777-7000-8000-000000000001',
  employeeName: 'María Fernanda Rojas',
  employeeRole: 'owner',
  businessDay: '2026-09-01',
  createdAt: '2026-09-01T18:30:00.000Z',
  clockOffsetMs: -381,
  negocio: 'Apple Green',
  paperWidth: 80 as const
};

const LINEA = '01930000-8888-7000-8000-000000000001';
const PAGO = '01930000-8888-7000-8000-000000000002';
const ORDEN = '01930000-8888-7000-8000-000000000003';

const ordenSimple = {
  id: ORDEN,
  orderType: 'dine_in' as const,
  items: [
    {
      id: LINEA,
      productId: PROD,
      nombre: 'Café',
      qty: 2,
      unitPrice: 1500,
      variantSelection: []
    }
  ],
  discounts: [],
  payments: [{ id: PAGO, method: 'cash' as const, amount: 3000 }]
};

const inserts = (hecho: Anotado[]): string[] =>
  hecho.filter((h) => h.sql.startsWith('INSERT')).map((h) => h.sql.split(' ')[2] as string);

describe('crear una orden', () => {
  it('escribe la cabecera, las lineas y los pagos en la misma transaccion', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: true, id: ORDEN, numero: '1' });
    expect(inserts(hecho)).toEqual(['orders', 'order_items', 'order_payments']);
  });

  /**
   * La fila inicial la crea `create_order` del lado del SERVIDOR. Una escrita
   * en local se rechazaria al subir —`agrupar` no la deja pasar— y ademas
   * llegaria duplicada al bajar.
   */
  it('NO escribe order_status_history', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);
    expect(inserts(hecho)).not.toContain('order_status_history');
  });

  it('el consecutivo sigue al ultimo del dia', async () => {
    const { db, hecho } = baseFalsa({ 'max(seq)': [{ ultimo: 41 }] });
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[2]).toBe(42);
  });

  it('sin ordenes previas, el primero es el 1', async () => {
    const { db, hecho } = baseFalsa({ 'max(seq)': [{ ultimo: null }] });
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[2]).toBe(1);
  });

  /**
   * EL CONSECUTIVO SE LEE ADENTRO DE LA TRANSACCION. Afuera, dos cobros
   * seguidos leerian el mismo maximo y sacarian el mismo numero — y el indice
   * unico (device_id, business_day, seq) rechazaria el segundo del lado del
   * servidor, con la venta ya cobrada.
   */
  it('el consecutivo se consulta antes de insertar, no despues', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const donde = (frag: string): number => hecho.findIndex((h) => h.sql.includes(frag));
    expect(donde('max(seq)')).toBeLessThan(donde('INSERT INTO orders'));
  });

  /**
   * IDEMPOTENCIA (README 5.17). Tocar "Cobrar" dos veces, o que la pantalla se
   * recargue en el medio, no puede producir dos ventas.
   */
  it('la misma orden dos veces no escribe dos veces', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT id FROM orders': [{ id: ORDEN }],
      'SELECT seq FROM orders': [{ seq: 7 }]
    });

    const r = await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    // EL MISMO NUMERO, no uno nuevo: quien reintenta tiene que poder repetir en
    // voz alta el numero que ya dijo. Sale del `seq` que la orden YA tiene.
    expect(r).toEqual({ ok: true, id: ORDEN, numero: '7' });
    expect(inserts(hecho)).toEqual([]);
  });

  it('se cuelga del turno abierto si hay uno', async () => {
    const { db, hecho } = baseFalsa({
      'FROM cash_shifts WHERE closed_at IS NULL': [{ id: CAT }]
    });
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[13]).toBe(CAT);
  });

  /**
   * Se puede vender sin haber abierto caja: `open_shift` adopta despues las
   * huerfanas del mismo dia (README 5.6). Frenar la venta por un tramite seria
   * frenar el negocio.
   */
  it('sin turno abierto la orden se crea igual, con shift_id nulo', async () => {
    const { db, hecho } = baseFalsa();
    const r = await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: true, id: ORDEN, numero: '1' });
    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[13]).toBeNull();
  });
});

describe('los invariantes de la orden', () => {
  /**
   * Suma de pagos igual al total, EXACTO. Es todo el punto de guardar el dinero
   * como entero, y se comprueba antes de escribir: una orden que el servidor va
   * a rechazar se encolaria igual y se reintentaria para siempre.
   */
  it('no se escribe nada si los pagos no dan el total', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      {
        nombre: 'crearOrden',
        orden: { ...ordenSimple, payments: [{ id: PAGO, method: 'cash', amount: 2999 }] }
      },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(false);
    expect(inserts(hecho)).toEqual([]);
  });

  it('el pago dividido cuadra si las partes suman', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      {
        nombre: 'crearOrden',
        orden: {
          ...ordenSimple,
          payments: [
            { id: PAGO, method: 'cash', amount: 2000 },
            { id: CAT, method: 'sinpe', amount: 1000, referenceNumber: '12345678' }
          ]
        }
      },
      undefined,
      CONTEXTO
    );

    expect(r).toMatchObject({ ok: true, id: ORDEN, numero: '1' });
    expect(hecho.filter((h) => h.sql.startsWith('INSERT INTO order_payments'))).toHaveLength(2);
  });

  it('un descuento baja el total y el pago tiene que seguirlo', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      {
        nombre: 'crearOrden',
        orden: {
          ...ordenSimple,
          discounts: [
            {
              id: CAT,
              kind: 'amount' as const,
              value: 500,
              reason: 'cortesia' as const,
              amount: 500
            }
          ],
          payments: [{ id: PAGO, method: 'cash' as const, amount: 2500 }]
        }
      },
      undefined,
      CONTEXTO
    );

    expect(r).toMatchObject({ ok: true, id: ORDEN, numero: '1' });
    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[7]).toBe(3000);
    expect(cabecera?.params[8]).toBe(500);
    expect(cabecera?.params[10]).toBe(2500);
  });

  /**
   * EL RASTRO SALE DE LA SESION. Si la pantalla pudiera elegir quien aplico un
   * descuento, se podria escribir a nombre de otra persona — y el rastro es
   * todo el control que tiene el negocio (README 5.8).
   */
  it('el descuento se firma con el empleado de la sesion', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(
      db,
      {
        nombre: 'crearOrden',
        orden: {
          ...ordenSimple,
          discounts: [
            { id: CAT, kind: 'percent' as const, value: 10, reason: 'promo' as const, amount: 300 }
          ],
          payments: [{ id: PAGO, method: 'cash' as const, amount: 2700 }]
        }
      },
      undefined,
      CONTEXTO
    );

    const descuento = hecho.find((h) => h.sql.startsWith('INSERT INTO order_discounts'));
    expect(descuento?.params[7]).toBe(CONTEXTO.employeeId);
  });

  it('sin sesion no se crea ninguna orden', async () => {
    const { db, hecho } = baseFalsa();
    const r = await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple });

    expect(r).toEqual({ ok: false, motivo: 'No se pudo saber quién está cobrando.' });
    expect(hecho).toEqual([]);
  });

  it('una orden sin lineas no pasa ni el contrato', () => {
    expect(
      escrituraSchema.safeParse({ nombre: 'crearOrden', orden: { ...ordenSimple, items: [] } })
        .success
    ).toBe(false);
  });

  it('una orden sin pagos tampoco', () => {
    expect(
      escrituraSchema.safeParse({ nombre: 'crearOrden', orden: { ...ordenSimple, payments: [] } })
        .success
    ).toBe(false);
  });
});

/* ==========================================================================
   LA NOTA DE TODA LA ORDEN.

   Distinta de la nota de una linea, que va en `order_items`. Esta va en
   `orders.notes` y ademas ADENTRO del ticket, porque el ticket es lo que la
   cocina lee — una nota que se guarda y no se imprime no le sirve a nadie.
   ========================================================================== */

describe('la nota de toda la orden', () => {
  /** El indice de `notes` en el INSERT de orders: es la ultima columna. */
  const LA_NOTA = 18;

  it('se guarda en su columna y va en el ticket', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'crearOrden', orden: { ...ordenSimple, notes: 'sin cebolla en nada' } },
      undefined,
      CONTEXTO
    );

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[LA_NOTA]).toBe('sin cebolla en nada');

    const ticket = JSON.parse(cabecera?.params[16] as string) as Record<string, unknown>;
    expect(ticket['notes']).toBe('sin cebolla en nada');
  });

  /** Sin nota la columna queda NULA, no en cadena vacia: son cosas distintas. */
  it('sin nota la columna queda nula', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[LA_NOTA]).toBe(null);
    const ticket = JSON.parse(cabecera?.params[16] as string) as Record<string, unknown>;
    expect(ticket).not.toHaveProperty('notes');
  });

  /**
   * Una nota de puros espacios es no tener nota. Guardarla igual obligaria a
   * todas las consultas a acordarse de los dos casos.
   */
  it('una nota en blanco no se guarda', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'crearOrden', orden: { ...ordenSimple, notes: '   ' } },
      undefined,
      CONTEXTO
    );

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[LA_NOTA]).toBe(null);
  });

  /** Se recorta al escribirla, igual que el nombre del cliente. */
  it('se recorta al guardarla', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'crearOrden', orden: { ...ordenSimple, notes: '  para las 3pm  ' } },
      undefined,
      CONTEXTO
    );

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    expect(cabecera?.params[LA_NOTA]).toBe('para las 3pm');
  });
});

describe('el ticket que se guarda con la orden', () => {
  /**
   * La columna es NOT NULL y viaja como TEXTO en la replica. Sin el stringify
   * guardaria "[object Object]" y la orden subiria con un ticket que no es un
   * ticket.
   */
  it('se guarda serializado, no como objeto', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    const ticket = JSON.parse(cabecera?.params[16] as string) as Record<string, unknown>;
    expect(ticket['number']).toBe('1');
  });

  /** Reimprimir dentro de un mes no puede recalcular con el catalogo de hoy. */
  it('lleva los nombres y los montos ya resueltos', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    const cabecera = hecho.find((h) => h.sql.startsWith('INSERT INTO orders'));
    const ticket = JSON.parse(cabecera?.params[16] as string) as {
      lines: { name: string; unitPrice: number; lineTotal: number }[];
      employeeName: string;
      payments: { method: string }[];
      total: number;
    };

    expect(ticket.lines[0]?.name).toBe('Café');
    expect(ticket.lines[0]?.unitPrice).toBe(1500);
    expect(ticket.lines[0]?.lineTotal).toBe(3000);
    expect(ticket.employeeName).toBe('María Fernanda Rojas');
    expect(ticket.payments[0]?.method).toBe('Efectivo');
    expect(ticket.total).toBe(3000);
  });
});

/* ==========================================================================
   LAS VARIANTES.
   ========================================================================== */

const GRUPO = '01930000-aaaa-7000-8000-000000000001';
const VAR = '01930000-aaaa-7000-8000-000000000002';

const grupo = {
  id: GRUPO,
  productoId: PROD,
  nombre: 'Tamaño',
  min: 1,
  max: 1,
  eliminado: false
};

const varianteGrande = {
  id: VAR,
  grupoId: GRUPO,
  nombre: 'Grande',
  delta: 500,
  eliminado: false
};

describe('los tamaños y los agregados', () => {
  it('un grupo que pide mas de lo que deja elegir no cruza el puente', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'guardarGrupo',
      grupo: { ...grupo, min: 3, max: 1 }
    });
    expect(leido.success).toBe(false);
  });

  it('guardar un grupo lo inserta con su producto', async () => {
    const { db, hecho } = baseFalsa({ 'SELECT deleted_at FROM products': [{ deleted_at: null }] });

    const r = await aplicar(db, { nombre: 'guardarGrupo', grupo });

    expect(r).toEqual({ ok: true });
    const escritura = hecho.find((h) => h.sql.startsWith('INSERT'));
    expect(escritura?.sql).toMatch(/INSERT INTO variant_groups/);
  });

  /**
   * La clave foranea de Postgres lo frenaria igual, pero recien AL SUBIR: seria
   * un elemento del buzon horas despues, con la persona ya en su casa. Aca se
   * dice mientras el formulario esta abierto.
   */
  it('no se le cuelga un grupo a un producto que no existe', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(db, { nombre: 'guardarGrupo', grupo });

    expect(r).toEqual({ ok: false, motivo: 'Ese producto ya no existe.' });
    expect(hecho.some((h) => h.sql.startsWith('INSERT'))).toBe(false);
  });

  it('ni a un producto borrado', async () => {
    const { db } = baseFalsa({
      'SELECT deleted_at FROM products': [{ deleted_at: '2026-09-01T00:00:00.000Z' }]
    });

    const r = await aplicar(db, { nombre: 'guardarGrupo', grupo });

    expect(r).toEqual({ ok: false, motivo: 'Ese producto está borrado.' });
  });

  it('una variante necesita su grupo vivo', async () => {
    const { db } = baseFalsa({
      'SELECT deleted_at FROM variant_groups': [{ deleted_at: '2026-09-01T00:00:00.000Z' }]
    });

    const r = await aplicar(db, { nombre: 'guardarVariante', variante: varianteGrande });

    expect(r).toEqual({ ok: false, motivo: 'Ese grupo está borrado.' });
  });

  /** "Sin queso −200" es legitimo: el delta baja el precio de esa unidad. */
  it('una variante con delta negativo se guarda tal cual', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT deleted_at FROM variant_groups': [{ deleted_at: null }]
    });

    await aplicar(db, {
      nombre: 'guardarVariante',
      variante: { ...varianteGrande, nombre: 'Sin queso', delta: -200 }
    });

    const escritura = hecho.find((h) => h.sql.startsWith('INSERT'));
    expect(escritura?.sql).toMatch(/INSERT INTO variants/);
    expect(escritura?.params).toContain(-200);
  });

  /**
   * BORRAR ES UNA SOLA COLUMNA. `variant_groups` NO tiene `is_active` —una
   * variante no "se acaba hoy", o esta en la carta o no esta—, y un UPDATE que
   * la nombrara subiria una columna que del otro lado no existe.
   */
  it('borrar un grupo solo toca deleted_at', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'eliminarGrupo', id: GRUPO }, '2026-09-02T10:00:00.000Z');

    const escritura = hecho.find((h) => h.sql.startsWith('UPDATE'));
    expect(escritura?.sql).toBe('UPDATE variant_groups SET deleted_at = ? WHERE id = ?');
    expect(escritura?.params).toEqual(['2026-09-02T10:00:00.000Z', GRUPO]);
  });

  it('borrar una variante tambien', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'eliminarVariante', id: VAR }, '2026-09-02T10:00:00.000Z');

    const escritura = hecho.find((h) => h.sql.startsWith('UPDATE'));
    expect(escritura?.sql).toBe('UPDATE variants SET deleted_at = ? WHERE id = ?');
  });

  /** No hay policy de DELETE en ninguna tabla: el borrado del proyecto es suave. */
  it('nunca se emite un DELETE', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'eliminarGrupo', id: GRUPO });
    await aplicar(db, { nombre: 'eliminarVariante', id: VAR });

    expect(hecho.some((h) => h.sql.toUpperCase().includes('DELETE FROM'))).toBe(false);
  });
});

/* ==========================================================================
   AVANZAR Y ANULAR.
   ========================================================================== */

describe('cambiar el estado de una orden', () => {
  /*
   * OTRO_EMPLEADO es quien MOVIO la orden, distinto de quien tiene la sesion.
   * Es todo el punto del campo: si los dos fueran el mismo, los tests pasarian
   * igual con el codigo viejo, que firmaba con la sesion.
   */
  const OTRO_EMPLEADO = '01930000-7777-7000-8000-000000000009';

  const conEstado = (status: string, extra: Record<string, unknown[]> = {}) =>
    baseFalsa({
      'SELECT status, total FROM orders': [{ status, total: 9900 }],
      // El autor existe, esta activo y no esta borrado.
      'FROM employees WHERE id': [{ id: OTRO_EMPLEADO }],
      ...extra
    });

  it('avanzar escribe el UPDATE y su fila de rastro, en la misma transaccion', async () => {
    const { db, hecho } = conEstado('pending');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'preparing', porQuien: OTRO_EMPLEADO },
      '2026-09-02T18:00:00.000Z',
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    expect(hecho.some((h) => h.sql === 'UPDATE orders SET status = ? WHERE id = ?')).toBe(true);
    expect(hecho.some((h) => h.sql.startsWith('INSERT INTO order_status_history'))).toBe(true);
  });

  /**
   * LA MISMA PUERTA QUE EL SERVIDOR. Sin esto, el rechazo del RPC aparece en el
   * buzon a las once de la noche en vez de en la pantalla, ahora.
   *
   * El unico salto prohibido es salir de `cancelled`: anular mueve plata y no
   * tiene vuelta (README 5.12 y 5.20).
   */
  it('una orden anulada no revive', async () => {
    const { db, hecho } = conEstado('cancelled');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'preparing', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(false);
    expect(hecho.some((h) => h.sql.startsWith('UPDATE'))).toBe(false);
  });

  /**
   * VOLVER ATRAS SI SE PUEDE, y es la razon por la que la tabla cambio: quien
   * toco "Empezar" en la tarjeta equivocada no tenia como arreglarlo.
   */
  it('de lista se vuelve a en preparacion', async () => {
    const { db, hecho } = conEstado('ready');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'preparing', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    const parche = hecho.find((h) => h.sql === 'UPDATE orders SET status = ? WHERE id = ?');
    expect(parche?.params).toContain('preparing');
  });

  /**
   * Y SE PUEDE SALTAR HASTA `delivered`. Es el caso de la cuenta que se cobra
   * con tres rondas en `pending`: se entregaron las tres juntas cuando el
   * cliente se levanto, y hacerlas pasar por dos estados mas serian seis toques
   * para escribir un rastro que no ocurrio asi.
   */
  it('de pendiente se entrega directo', async () => {
    const { db, hecho } = conEstado('pending');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'delivered', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    const parche = hecho.find((h) => h.sql === 'UPDATE orders SET status = ? WHERE id = ?');
    expect(parche?.params).toContain('delivered');
  });

  it('tocar dos veces el mismo boton lo dice, en vez de encolar dos cambios', async () => {
    const { db } = conEstado('preparing');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'preparing', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Esa orden ya está así.' });
  });

  /**
   * EL MOTIVO ES OPCIONAL DESDE F6, y antes era obligatorio y de una lista
   * cerrada. Lo que hace auditable la anulacion no es el texto: es el rastro
   * —quien y cuando— y `cancelled_by`, que dice desde que sesion se autorizo.
   *
   * Vacio se guarda como NULL y no como cadena vacia: son la misma cosa, y
   * tener las dos obliga a preguntar por las dos en cada consulta.
   */
  it('anular sin motivo se hace igual, y el motivo queda en null', async () => {
    const { db, hecho } = conEstado('pending');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO, motivo: '   ' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    const parche = hecho.find((h) => h.sql.startsWith('UPDATE orders SET status = ?, cancelled_by'));
    expect(parche?.params).toContain(null);
    expect(parche?.params).not.toContain('');
    // Y el rastro se escribe igual: eso es lo que la separa de un borrado.
    expect(hecho.some((h) => h.sql.startsWith('INSERT INTO order_status_history'))).toBe(true);
  });

  /** Ni siquiera hace falta mandarlo: la pantalla puede no traer el campo. */
  it('anular sin el campo del motivo tampoco falla', async () => {
    const { db, hecho } = conEstado('ready');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    expect(hecho.some((h) => h.sql.startsWith('UPDATE orders SET status'))).toBe(true);
  });

  /**
   * EL MOVIMIENTO DE CAJA SIEMPRE LLEVA TEXTO, tenga motivo o no: es plata
   * saliendo del cajon y su `reason` es lo que se lee en el arqueo. Sin motivo
   * dice que fue, aunque no diga por que.
   */
  it('la devolucion sin motivo igual se explica sola en el arqueo', async () => {
    const { db, hecho } = conEstado('pending', {
      "method = 'cash'": [{ suma: 4000 }],
      'FROM cash_shifts WHERE closed_at IS NULL': [{ id: CAT }]
    });

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(true);
    const movimiento = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_movements'));
    expect(movimiento?.params).toContain('Devolución por anular la orden');
  });

  /** Un SINPE devuelto no sale del cajon: anotarlo descuadraria el arqueo. */
  it('anular una pagada por SINPE no mueve la caja', async () => {
    const { db, hecho } = conEstado('pending', {
      "method = 'cash'": [{ suma: 0 }]
    });

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO, motivo: 'se equivocaron' },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(true);
    expect(hecho.some((h) => h.sql.startsWith('INSERT INTO cash_movements'))).toBe(false);
    const parche = hecho.find((h) => h.sql.startsWith('UPDATE orders SET status = ?, cancelled_by'));
    expect(parche?.params).toContain('se equivocaron');
  });

  it('anular una pagada en efectivo saca la plata de la caja, en negativo', async () => {
    const { db, hecho } = conEstado('pending', {
      "method = 'cash'": [{ suma: 9900 }],
      'FROM cash_shifts WHERE closed_at IS NULL': [{ id: CAT }]
    });

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO, motivo: 'se cayó' },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(true);
    const movimiento = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_movements'));
    expect(movimiento?.params).toContain('payout');
    expect(movimiento?.params).toContain(-9900);
  });

  /**
   * "El dinero que sale de la caja siempre deja rastro" (README 5.12) no admite
   * un caso sin rastro: sin turno abierto no hay donde anotarlo, y la anulacion
   * espera.
   */
  it('sin caja abierta, una anulacion con efectivo no se puede hacer', async () => {
    const { db, hecho } = conEstado('pending', { "method = 'cash'": [{ suma: 9900 }] });

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO, motivo: 'se cayó' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({
      ok: false,
      motivo: 'Hay efectivo que devolver y la caja está cerrada. Abrila primero.'
    });
    expect(hecho.some((h) => h.sql.startsWith('INSERT'))).toBe(false);
    expect(hecho.some((h) => h.sql.startsWith('UPDATE'))).toBe(false);
  });

  /**
   * LA UNICA SALIDA DE UNA CUENTA INCOBRABLE, y por eso se prueba.
   *
   * Una cuenta de un turno ya cerrado no se cobra nunca mas: `settle_order` la
   * rechaza y `open_shift` no la vuelve a adoptar. Anularla es lo unico que
   * queda, y solo funciona porque no tiene un cinco de efectivo que devolver —
   * el `if (efectivo > 0)` se salta entero y no hace falta ninguna caja.
   *
   * Si alguien "endurece" la anulacion pidiendo caja abierta siempre, esa
   * cuenta se queda en la lista para siempre, sumando a "Sin cobrar" una plata
   * que ya no existe. Es un renglon de una linea y no se ve leyendo el codigo.
   */
  it('una cuenta SIN pagos se anula con la caja cerrada, y sin mover plata', async () => {
    // `sum(amount)` sobre cero filas devuelve NULL, no 0: es lo que contesta
    // SQLite de verdad y lo que el `?? 0` tiene que absorber.
    const { db, hecho } = conEstado('ready', { "method = 'cash'": [{ suma: null }] });

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'cancelled', porQuien: OTRO_EMPLEADO, motivo: 'Cuenta incobrable' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    // Ni un movimiento de caja: no salio plata del cajon porque nunca entro.
    expect(hecho.some((h) => h.sql.startsWith('INSERT INTO cash_movements'))).toBe(false);
    // Y si se anulo de verdad: sale de `cuentasAbiertas`, que filtra las anuladas.
    expect(hecho.some((h) => h.sql.startsWith('UPDATE orders SET status'))).toBe(true);
  });

  /**
   * EL RASTRO SE FIRMA CON QUIEN LA MOVIO, NO CON LA SESION.
   *
   * Es la excepcion declarada a la regla del README 5.8, y la razon es un hecho
   * del mostrador: hay UNA sesion abierta y VARIAS manos. Con el autor sacado
   * de la sesion, las cinco columnas del tablero producirian un historial con
   * el mismo nombre en todos los renglones — que no prueba nada.
   *
   * Se comprueba con dos ids DISTINTOS a proposito: con uno solo, este test
   * pasaria igual con el codigo viejo.
   */
  it('el rastro se firma con quien la movio, no con la sesion', async () => {
    const { db, hecho } = conEstado('pending');

    await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'preparing', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    const rastro = hecho.find((h) => h.sql.startsWith('INSERT INTO order_status_history'));
    expect(rastro?.params).toContain(OTRO_EMPLEADO);
    expect(rastro?.params).not.toContain(CONTEXTO.employeeId);
  });

  /**
   * PERO `cancelled_by` SIGUE SIENDO LA SESION, y no es una inconsistencia.
   *
   * Son dos preguntas distintas: quien lo hizo, y desde donde se autorizo.
   * Anular mueve plata —sale un payout del cajon—, asi que la segunda es la que
   * hace falta cuando alguien pregunta por la devolucion, y esa no la puede
   * elegir la pantalla.
   */
  it('anular firma el rastro con quien la movio y la orden con la sesion', async () => {
    const { db, hecho } = conEstado('pending', { "method = 'cash'": [{ suma: 0 }] });

    await aplicar(
      db,
      {
        nombre: 'cambiarEstado',
        id: ORDEN,
        estado: 'cancelled',
        porQuien: OTRO_EMPLEADO,
        motivo: 'se equivocaron'
      },
      undefined,
      CONTEXTO
    );

    const parche = hecho.find((h) => h.sql.startsWith('UPDATE orders SET status = ?, cancelled_by'));
    expect(parche?.params).toContain(CONTEXTO.employeeId);
    const rastro = hecho.find((h) => h.sql.startsWith('INSERT INTO order_status_history'));
    expect(rastro?.params).toContain(OTRO_EMPLEADO);
  });

  /**
   * UN AUTOR QUE YA NO TRABAJA ACA NO SE ESCRIBE.
   *
   * Se comprueba contra la replica y no solo del lado del servidor: el rechazo
   * del RPC tumba TODA la transaccion de sync —incluido el cambio de estado— y
   * aparece en el buzon horas despues. Un empleado dado de baja se elige por
   * accidente exactamente una vez: el dia que alguien renuncia.
   */
  it('un autor que ya no esta activo no mueve nada', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT status, total FROM orders': [{ status: 'pending', total: 9900 }]
      // Y NADA para 'FROM employees WHERE id': la consulta filtra por activo.
    });

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'preparing', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Esa persona ya no está trabajando acá.' });
    expect(hecho.some((h) => h.sql.startsWith('UPDATE'))).toBe(false);
    expect(hecho.some((h) => h.sql.startsWith('INSERT'))).toBe(false);
  });

  /** El quinto estado llega hasta la replica, no solo hasta la tabla de core. */
  it('de lista se pasa a entregada', async () => {
    const { db, hecho } = conEstado('ready');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'delivered', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: ORDEN });
    const parche = hecho.find((h) => h.sql === 'UPDATE orders SET status = ? WHERE id = ?');
    expect(parche?.params).toContain('delivered');
  });

  /** Tocar dos veces el mismo destino no escribe un rastro de algo que no paso. */
  it('pasar al estado en que ya esta no hace nada', async () => {
    const { db, hecho } = conEstado('delivered');

    const r = await aplicar(
      db,
      { nombre: 'cambiarEstado', id: ORDEN, estado: 'delivered', porQuien: OTRO_EMPLEADO },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Esa orden ya está así.' });
    expect(hecho.some((h) => h.sql.startsWith('UPDATE'))).toBe(false);
  });
});

/**
 * EL TICKET VUELVE CON EL RESULTADO, y es lo que el proceso principal manda a
 * la cola de impresion. Armarlo aca —y no en quien imprime— es lo que hace que
 * el papel diga lo que se vendio HOY aunque se reimprima en un mes (README 5.7).
 */
describe('el ticket de la orden', () => {
  it('sale armado junto con la venta, con su numero y sus pagos', async () => {
    const { db } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'crearOrden', orden: ordenSimple },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ticket?.number).toBe('1');
    expect(r.ticket?.employeeName).toBe(CONTEXTO.employeeName);
    expect(r.ticket?.paperWidth).toBe(CONTEXTO.paperWidth);
    expect(r.ticket?.payments).toHaveLength(ordenSimple.payments.length);
  });
});

/* ==========================================================================
   LA CAJA (README 5.6).

   Lo que se prueba no es que SQLite acepte el INSERT: es QUE numero se
   escribe. Un arqueo que sale con la cuenta equivocada no se ve como un error
   —se ve como plata que falta—, y quien cierra la caja a las once de la noche
   no tiene con que discutirlo.
   ========================================================================== */

const TURNO = '01930000-6666-7000-8000-000000000001';
const MOV = '01930000-6666-7000-8000-000000000002';

/** 50 000 contados de verdad: 4 de 10 000 y 2 de 5 000. */
const CINCUENTA_MIL = [
  { valor: 10000, cantidad: 4 },
  { valor: 5000, cantidad: 2 }
];

const HAY_TURNO = { 'FROM cash_shifts WHERE closed_at IS NULL': [{ id: TURNO }] };

describe('abrir la caja', () => {
  it('escribe el turno con el monto sumado del desglose', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'abrirTurno', id: TURNO, monto: 50000, desglose: CINCUENTA_MIL },
      '2026-09-01T12:00:00.000Z',
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: TURNO });
    const abrir = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_shifts'));
    expect(abrir?.params[0]).toBe(TURNO);
    expect(abrir?.params[1]).toBe('2026-09-01T12:00:00.000Z');
    expect(abrir?.params[3]).toBe(50000);
    expect(abrir?.params[4]).toBe(JSON.stringify(CINCUENTA_MIL));
  });

  /**
   * La hora la pone el proceso principal, con el reloj CORREGIDO (README 5.5).
   * Con la hora de la PC, un turno abierto a las 4:50 am de una maquina
   * atrasada cae en el dia de negocio de ayer, y adopta las huerfanas de ayer.
   */
  it('la apertura lleva la hora que le pasan, no la del reloj de la PC', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'abrirTurno', id: TURNO, monto: 0, desglose: [] },
      '2026-01-01T00:00:00.000Z',
      CONTEXTO
    );

    const abrir = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_shifts'));
    expect(abrir?.params[1]).toBe('2026-01-01T00:00:00.000Z');
  });

  /**
   * UN SOLO TURNO ABIERTO (README 5.6). El indice unico parcial lo garantiza
   * del lado del servidor, pero ese rechazo llega al buzon horas despues; y
   * peor: la fila de mas ya estaria en la replica.
   */
  it('con una caja abierta no abre otra ni escribe nada', async () => {
    const { db, hecho } = baseFalsa(HAY_TURNO);

    const r = await aplicar(
      db,
      { nombre: 'abrirTurno', id: MOV, monto: 50000, desglose: CINCUENTA_MIL },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Ya hay una caja abierta.' });
    expect(inserts(hecho)).toEqual([]);
  });

  /*
   * EL MONTO ESCRITO, SIN DESGLOSE. Es la segunda pestaña de la pantalla, y
   * existe porque sin ella la salida se inventa: se teclean billetes cualquiera
   * hasta que el total de, y eso es un desglose FALSO.
   */
  it('abre con el monto escrito y el desglose vacio', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'abrirTurno', id: TURNO, monto: 27050, desglose: [] },
      '2026-09-01T12:00:00.000Z',
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: TURNO });
    const abrir = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_shifts'));
    expect(abrir?.params[3]).toBe(27050);
    expect(abrir?.params[4]).toBe('[]');
  });

  /**
   * UN DESGLOSE QUE EXISTE Y NO CUADRA SIGUE SIENDO UN ERROR DE TECLEO, y se
   * frena aca — con la persona delante y la plata en la mano. La regla cambio
   * de "suma" a "o no esta, o suma"; no desaparecio.
   */
  it('un monto que no cuadra con el desglose no se escribe', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'abrirTurno', id: TURNO, monto: 48000, desglose: CINCUENTA_MIL },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(false);
    expect(inserts(hecho)).toEqual([]);
  });

  /**
   * QUIEN LA ABRIO LO ELIGE LA PANTALLA. Una sesion abierta y varias manos: la
   * caja queda logueada desde la mañana y quien la abre no siempre es quien
   * puso el PIN.
   */
  it('el turno lo firma quien se eligio en la pantalla', async () => {
    const { db, hecho } = baseFalsa();
    const otro = '01930000-7777-7000-8000-000000000002';

    await aplicar(
      db,
      { nombre: 'abrirTurno', id: TURNO, monto: 0, desglose: [], quien: otro },
      undefined,
      CONTEXTO
    );

    const abrir = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_shifts'));
    expect(abrir?.params[2]).toBe(otro);
  });

  /** Sin firma elegida, la sesion: es lo que se escribia antes. */
  it('sin firma elegida queda la sesion', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'abrirTurno', id: TURNO, monto: 0, desglose: [] },
      undefined,
      CONTEXTO
    );

    const abrir = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_shifts'));
    expect(abrir?.params[2]).toBe(CONTEXTO.employeeId);
  });

  it('sin saber quien abre no se escribe: el turno lleva firma', async () => {
    const { db, hecho } = baseFalsa();
    const r = await aplicar(db, { nombre: 'abrirTurno', id: TURNO, monto: 0, desglose: [] });

    expect(r).toEqual({ ok: false, motivo: 'No se pudo saber quién abre la caja.' });
    expect(inserts(hecho)).toEqual([]);
  });
});

/* ==========================================================================
   LOS RECORDATORIOS.
   ========================================================================== */

describe('los recordatorios', () => {
  const REC = '01930000-cccc-7000-8000-000000000001';
  const MEDIODIA = '2026-09-22T18:00:00.000Z';

  /*
   * POR LA FRONTERA, COMO EN LA APP. El puente valida con `escrituraSchema`
   * ANTES de llamar a `aplicar`, y `aplicar` confia en lo que recibe: es ahi
   * donde el texto se recorta y donde un texto vacio se frena. Probar `aplicar`
   * con la carga cruda seria probar un camino que la app no toma.
   */
  it('anotar uno escribe la fila con quien lo anoto y sin avisos', async () => {
    const { db, hecho } = baseFalsa();

    const leida = escrituraSchema.parse({
      nombre: 'guardarRecordatorio',
      recordatorio: { id: REC, texto: '  Pagar el alquiler ', cuando: MEDIODIA, avisado: 0 }
    });
    const r = await aplicar(db, leida, '2026-09-12T15:00:00.000Z', CONTEXTO);

    expect(r).toEqual({ ok: true, id: REC });
    const alta = hecho.find((h) => h.sql.startsWith('INSERT INTO reminders'));
    expect(alta?.params).toContain('Pagar el alquiler');
    expect(alta?.params).toContain(MEDIODIA);
    expect(alta?.params).toContain(CONTEXTO.employeeId);
  });

  /** Una nota sin autor es una nota que nadie puede explicar. */
  it('sin saber quien lo anota no se escribe', async () => {
    const { db, hecho } = baseFalsa();
    const r = await aplicar(db, {
      nombre: 'guardarRecordatorio',
      recordatorio: { id: REC, texto: 'Pagar el agua', cuando: MEDIODIA, avisado: 0 }
    });
    expect(r.ok).toBe(false);
    expect(inserts(hecho)).toEqual([]);
  });

  it('sin texto no pasa la frontera', () => {
    const leida = escrituraSchema.safeParse({
      nombre: 'guardarRecordatorio',
      recordatorio: { id: REC, texto: '   ', cuando: MEDIODIA, avisado: 0 }
    });
    expect(leida.success).toBe(false);
  });

  /**
   * AVISAR SOLO SUBE EL CONTADOR, y con `max` y no con una asignacion: dos PC
   * que avisan a destiempo pueden llegar en cualquier orden, y la que llegue
   * segunda con un numero menor volveria a habilitar un aviso ya dado.
   */
  it('avisar sube el contador y nunca lo baja', async () => {
    const { db, hecho } = baseFalsa();

    await aplicar(db, { nombre: 'avisarRecordatorio', id: REC, avisado: 3 });

    const cambio = hecho.find((h) => h.sql.startsWith('UPDATE reminders'));
    expect(cambio?.sql).toContain('max(');
    expect(cambio?.sql).not.toContain('title');
    expect(cambio?.params).toEqual([3, REC]);
  });

  it('un contador fuera de rango no pasa la frontera', () => {
    for (const avisado of [-1, 5]) {
      expect(
        escrituraSchema.safeParse({ nombre: 'avisarRecordatorio', id: REC, avisado }).success
      ).toBe(false);
    }
  });

  it('darlo por hecho guarda la hora, y deshacerlo la borra', async () => {
    const hecho1 = baseFalsa();
    await aplicar(
      hecho1.db,
      { nombre: 'recordatorioHecho', id: REC, hecho: true },
      '2026-09-22T19:00:00.000Z'
    );
    expect(hecho1.hecho[0]?.params).toEqual(['2026-09-22T19:00:00.000Z', REC]);

    const deshecho = baseFalsa();
    await aplicar(deshecho.db, { nombre: 'recordatorioHecho', id: REC, hecho: false });
    expect(deshecho.hecho[0]?.params).toEqual([null, REC]);
  });

  /** Borrado suave, como todo: ninguna tabla de `public` tiene policy de DELETE. */
  it('eliminarlo lo marca, no lo borra', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'eliminarRecordatorio', id: REC },
      '2026-09-12T15:00:00.000Z'
    );
    expect(hecho[0]?.sql).toContain('UPDATE reminders SET deleted_at');
    expect(hecho.some((h) => h.sql.startsWith('DELETE'))).toBe(false);
  });
});

describe('mover plata', () => {
  it('una entrada se anota en positivo', async () => {
    const { db, hecho } = baseFalsa(HAY_TURNO);

    const r = await aplicar(
      db,
      { nombre: 'movimientoDeCaja', id: MOV, tipo: 'add', monto: 20000, motivo: 'Vuelto' },
      '2026-09-01T15:00:00.000Z'
    );

    expect(r).toEqual({ ok: true, id: MOV });
    const mov = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_movements'));
    expect(mov?.params).toEqual([
      MOV,
      TURNO,
      'add',
      20000,
      'Vuelto',
      '2026-09-01T15:00:00.000Z'
    ]);
  });

  /**
   * EL SIGNO LO PONE EL TIPO, no la persona. El CHECK de la base y el `refine`
   * del payload exigen que 'drop' sea negativo; pedirle el menos a quien anota
   * un retiro es pedirle que traduzca una regla de la base de datos.
   */
  it('una salida se anota en negativo aunque el monto venga positivo', async () => {
    const { db, hecho } = baseFalsa(HAY_TURNO);

    await aplicar(
      db,
      { nombre: 'movimientoDeCaja', id: MOV, tipo: 'drop', monto: 100000, motivo: 'A la bóveda' },
      '2026-09-01T15:00:00.000Z'
    );

    const mov = hecho.find((h) => h.sql.startsWith('INSERT INTO cash_movements'));
    expect(mov?.params[3]).toBe(-100000);
  });

  it('sin caja abierta no hay donde anotarlo', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(db, {
      nombre: 'movimientoDeCaja',
      id: MOV,
      tipo: 'add',
      monto: 1000,
      motivo: 'x'
    });

    expect(r).toEqual({ ok: false, motivo: 'No hay caja abierta donde anotarlo.' });
    expect(inserts(hecho)).toEqual([]);
  });

  it('un movimiento de cero no movio nada y no se acepta', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'movimientoDeCaja',
      id: MOV,
      tipo: 'add',
      monto: 0,
      motivo: 'x'
    });
    expect(leido.success).toBe(false);
  });

  it('sin motivo no hay auditoria posible, y no se acepta', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'movimientoDeCaja',
      id: MOV,
      tipo: 'add',
      monto: 1000,
      motivo: '   '
    });
    expect(leido.success).toBe(false);
  });

  /** `payout` lo escribe la anulacion, con su orden atada (README 5.12). */
  it('payout no se puede elegir a mano', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'movimientoDeCaja',
      id: MOV,
      tipo: 'payout',
      monto: 1000,
      motivo: 'x'
    });
    expect(leido.success).toBe(false);
  });
});

describe('cerrar la caja', () => {
  const ABIERTO = {
    'SELECT opening_amount, closed_at': [{ opening_amount: 50000, closed_at: null }]
  };

  it('lo esperado es apertura mas efectivo mas movimientos', async () => {
    const { db, hecho } = baseFalsa({
      ...ABIERTO,
      'FROM order_payments p': [{ total: 137400 }],
      'FROM cash_movements WHERE shift_id': [{ total: -100000 }]
    });

    await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 50000, desglose: CINCUENTA_MIL },
      '2026-09-01T23:00:00.000Z',
      CONTEXTO
    );

    const cierre = hecho.find((h) => h.sql.startsWith('UPDATE cash_shifts'));
    // contado, esperado, ventas, movimientos, diferencia
    expect(cierre?.params[2]).toBe(50000);
    expect(cierre?.params[4]).toBe(87400);
    expect(cierre?.params[5]).toBe(137400);
    expect(cierre?.params[6]).toBe(-100000);
    expect(cierre?.params[7]).toBe(50000 - 87400);
  });

  /**
   * EL `OR` QUE PARECE DE MAS. `open_shift` adopta las huerfanas del dia del
   * lado del SERVIDOR, y esa asignacion puede no haber bajado. Sin el, cerrar
   * la caja sin internet dejaria afuera toda venta cobrada antes de abrirla, y
   * la diferencia saldria negativa por el monto de esas ventas.
   */
  it('el efectivo del turno incluye las huerfanas del mismo dia de negocio', async () => {
    const { db, hecho } = baseFalsa(ABIERTO);
    await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 0, desglose: [] },
      undefined,
      CONTEXTO
    );

    const consulta = hecho.find((h) => h.sql.includes('FROM order_payments p'));
    expect(consulta?.sql).toContain('o.shift_id IS NULL AND o.business_day = ?');
    expect(consulta?.params).toEqual([TURNO, CONTEXTO.businessDay]);
  });

  /** Las anuladas cuentan: lo que saca su plata es el payout (README 5.12). */
  it('el efectivo del turno no filtra por estado', async () => {
    const { db, hecho } = baseFalsa(ABIERTO);
    await aplicar(db, { nombre: 'cerrarTurno', id: TURNO, monto: 0, desglose: [] }, undefined, CONTEXTO);

    const consulta = hecho.find((h) => h.sql.includes('FROM order_payments p'));
    expect(consulta?.sql).not.toContain('status');
  });

  /** Lista corta n.o 15: un turno cerrado no cambia de numero nunca mas. */
  it('un turno ya cerrado no se vuelve a cerrar', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT opening_amount, closed_at': [
        { opening_amount: 50000, closed_at: '2026-09-01T23:00:00.000Z' }
      ]
    });

    const r = await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 50000, desglose: CINCUENTA_MIL },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Esa caja ya estaba cerrada.' });
    expect(hecho.filter((h) => h.sql.startsWith('UPDATE'))).toEqual([]);
  });

  /** Lo mismo que en la apertura, del otro lado del turno. */
  it('el cierre lo firma quien se eligio en la pantalla', async () => {
    const { db, hecho } = baseFalsa(ABIERTO);
    const otro = '01930000-7777-7000-8000-000000000002';

    await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 0, desglose: [], quien: otro },
      undefined,
      CONTEXTO
    );

    const cierre = hecho.find((h) => h.sql.startsWith('UPDATE cash_shifts'));
    expect(cierre?.params[1]).toBe(otro);
  });

  it('sin firma elegida el cierre queda a nombre de la sesion', async () => {
    const { db, hecho } = baseFalsa(ABIERTO);
    await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 0, desglose: [] },
      undefined,
      CONTEXTO
    );

    const cierre = hecho.find((h) => h.sql.startsWith('UPDATE cash_shifts'));
    expect(cierre?.params[1]).toBe(CONTEXTO.employeeId);
  });

  /** Cerrar escribiendo el monto: el arqueo se calcula igual. */
  it('cierra con el monto escrito y sin desglose', async () => {
    const { db, hecho } = baseFalsa({
      ...ABIERTO,
      'FROM order_payments p': [{ total: 137400 }],
      'FROM cash_movements WHERE shift_id': [{ total: -100000 }]
    });

    await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 87400, desglose: [] },
      undefined,
      CONTEXTO
    );

    const cierre = hecho.find((h) => h.sql.startsWith('UPDATE cash_shifts'));
    expect(cierre?.params[2]).toBe(87400);
    expect(cierre?.params[3]).toBe('[]');
    expect(cierre?.params[7]).toBe(0);
  });

  it('un turno que no existe no se cierra', async () => {
    const { db } = baseFalsa();
    const r = await aplicar(
      db,
      { nombre: 'cerrarTurno', id: TURNO, monto: 0, desglose: [] },
      undefined,
      CONTEXTO
    );
    expect(r).toEqual({ ok: false, motivo: 'Esa caja no existe.' });
  });
});

/* ==========================================================================
   LOS EMPLEADOS (README 5.8).

   La unica celda de la matriz de permisos que separa a los dos roles, y la
   unica pantalla que puede cerrar una puerta por dentro: un negocio sin dueño
   activo no puede dar de alta a nadie, ni cambiar un PIN, ni reactivar a nadie.
   ========================================================================== */

const OTRO = '01930000-7777-7000-8000-000000000002';
const EMPLEADO = { ...CONTEXTO, employeeRole: 'employee' };

/** El hash de verdad no importa acá: lo que se prueba es a quién se compara. */
const CON_UN_DUENO_MAS = {
  'SELECT id, pin_hash FROM employees': [
    { id: CONTEXTO.employeeId, pin_hash: 'pbkdf2-sha256$1$c2Fs$Y2xhdmU=' }
  ],
  "SELECT id FROM employees WHERE role = 'owner'": [{ id: CONTEXTO.employeeId }],
  'SELECT id FROM employees WHERE id': [{ id: OTRO }]
};

describe('dar de alta', () => {
  it('escribe el empleado con su hash y activo', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'crearEmpleado', id: OTRO, comoSeLlama: '  Marcela  ', rol: 'employee', pin: '123456' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: OTRO });
    const alta = hecho.find((h) => h.sql.startsWith('INSERT INTO employees'));
    expect(alta?.params[0]).toBe(OTRO);
    // El nombre se recorta al guardar, como el del cliente en la orden.
    expect(alta?.params[1]).toBe('Marcela');
    expect(alta?.params[2]).toBe('employee');
    expect(alta?.params[4]).toBe(1);
  });

  /**
   * EL PIN NO SE GUARDA: SE GUARDA SU HASH.
   *
   * Y el hash lleva sus propios parametros adentro (`algoritmo$iteraciones$sal$
   * clave`), para que subir las iteraciones mañana no invalide los PIN de ayer.
   */
  it('lo que se escribe es un hash, nunca el PIN', async () => {
    const { db, hecho } = baseFalsa();
    await aplicar(
      db,
      { nombre: 'crearEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'employee', pin: '123456' },
      undefined,
      CONTEXTO
    );

    const alta = hecho.find((h) => h.sql.startsWith('INSERT INTO employees'));
    const guardado = String(alta?.params[3]);
    expect(guardado).not.toContain('123456');
    expect(guardado.startsWith('pbkdf2-sha256$')).toBe(true);
  });

  /**
   * LOS PIN SON UNICOS ENTRE EMPLEADOS (README 5.8), y la base NO puede
   * imponerlo: con sal por empleado el mismo PIN da hashes distintos, asi que
   * un indice unico sobre `pin_hash` no detecta nada. Si dos personas comparten
   * PIN, `applied_by` apunta a la equivocada — y ese rastro es todo el control
   * que tiene el negocio.
   */
  it('un PIN que ya usa alguien no se acepta', async () => {
    const hash = await hashDePin('123456');
    const { db, hecho } = baseFalsa({
      'SELECT id, pin_hash FROM employees': [{ id: CONTEXTO.employeeId, pin_hash: hash }]
    });

    const r = await aplicar(
      db,
      { nombre: 'crearEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'employee', pin: '123456' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Ese PIN ya lo usa alguien. Elegí otro.' });
    expect(inserts(hecho)).toEqual([]);
  });

  /* No se dice QUIEN lo tiene: la pantalla de login existe justamente para no
     publicar quien trabaja en el local. */
  it('el motivo no dice de quien es el PIN', async () => {
    const hash = await hashDePin('123456');
    const { db } = baseFalsa({
      'SELECT id, pin_hash FROM employees': [{ id: CONTEXTO.employeeId, pin_hash: hash }]
    });
    const r = await aplicar(
      db,
      { nombre: 'crearEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'employee', pin: '123456' },
      undefined,
      CONTEXTO
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivo).not.toContain(CONTEXTO.employeeName);
  });

  it('un PIN que no son seis digitos no cruza', () => {
    for (const pin of ['12345', '1234567', 'abcdef', '']) {
      const leido = escrituraSchema.safeParse({
        nombre: 'crearEmpleado',
        id: OTRO,
        comoSeLlama: 'Marcela',
        rol: 'employee',
        pin
      });
      expect(leido.success).toBe(false);
    }
  });

  it('un rol que no existe no cruza', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'crearEmpleado',
      id: OTRO,
      comoSeLlama: 'Marcela',
      rol: 'gerente',
      pin: '123456'
    });
    expect(leido.success).toBe(false);
  });

  /** La unica celda de la matriz que separa a los dos roles (README 5.8). */
  it('un empleado no puede dar de alta a nadie', async () => {
    const { db, hecho } = baseFalsa();
    const r = await aplicar(
      db,
      { nombre: 'crearEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'employee', pin: '123456' },
      undefined,
      EMPLEADO
    );

    expect(r).toEqual({ ok: false, motivo: 'Solo el dueño puede gestionar empleados.' });
    expect(inserts(hecho)).toEqual([]);
  });
});

describe('editar y cambiar el PIN', () => {
  it('editar toca el nombre y el rol, y NUNCA el hash', async () => {
    const { db, hecho } = baseFalsa({
      ...CON_UN_DUENO_MAS,
      'SELECT name, role FROM employees': [{ name: 'Marce', role: 'employee' }]
    });

    await aplicar(
      db,
      { nombre: 'guardarEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'employee' },
      undefined,
      CONTEXTO
    );

    const update = hecho.find((h) => h.sql.startsWith('UPDATE employees'));
    expect(update?.sql).toContain('name = ?');
    expect(update?.sql).not.toContain('pin_hash');
  });

  it('cambiar el PIN toca una sola columna', async () => {
    const { db, hecho } = baseFalsa(CON_UN_DUENO_MAS);

    const r = await aplicar(
      db,
      { nombre: 'cambiarPin', id: OTRO, pin: '654321' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: OTRO });
    const update = hecho.find((h) => h.sql.startsWith('UPDATE employees SET pin_hash'));
    expect(update?.sql).toBe('UPDATE employees SET pin_hash = ? WHERE id = ?');
    expect(String(update?.params[0]).startsWith('pbkdf2-sha256$')).toBe(true);
  });

  /* Su propio PIN anterior no cuenta como ocupado: ponerse el mismo no es un
     choque con nadie. */
  it('repetir su propio PIN no es un choque', async () => {
    const hash = await hashDePin('654321');
    const { db } = baseFalsa({
      'SELECT id, pin_hash FROM employees': [{ id: OTRO, pin_hash: hash }],
      'SELECT id FROM employees WHERE id': [{ id: OTRO }]
    });

    const r = await aplicar(
      db,
      { nombre: 'cambiarPin', id: OTRO, pin: '654321' },
      undefined,
      CONTEXTO
    );
    expect(r).toEqual({ ok: true, id: OTRO });
  });

  it('un empleado no puede cambiarle el PIN a nadie', async () => {
    const { db, hecho } = baseFalsa(CON_UN_DUENO_MAS);
    const r = await aplicar(
      db,
      { nombre: 'cambiarPin', id: OTRO, pin: '654321' },
      undefined,
      EMPLEADO
    );

    expect(r).toEqual({ ok: false, motivo: 'Solo el dueño puede gestionar empleados.' });
    expect(hecho.filter((h) => h.sql.startsWith('UPDATE'))).toEqual([]);
  });
});

describe('desactivar', () => {
  /** Nadie se borra: borrarlo deja meses de historial sin autor (README 7). */
  it('no existe ninguna operacion de borrar un empleado', () => {
    expect(escrituraSchema.safeParse({ nombre: 'eliminarEmpleado', id: OTRO }).success).toBe(
      false
    );
  });

  it('desactivar apaga is_active', async () => {
    const { db, hecho } = baseFalsa(CON_UN_DUENO_MAS);

    await aplicar(
      db,
      { nombre: 'empleadoActivo', id: OTRO, activo: false },
      undefined,
      CONTEXTO
    );

    const update = hecho.find((h) => h.sql.startsWith('UPDATE employees SET is_active'));
    expect(update?.params).toEqual([0, OTRO]);
  });

  /**
   * NADIE SE DESACTIVA A SI MISMO. Hacerlo deja a esa persona adentro de una
   * sesion que ya no vale, y la unica forma de volver seria que otro dueño la
   * reactive — que en un negocio de dos personas puede no estar.
   */
  it('no te podes desactivar a vos mismo', async () => {
    const { db, hecho } = baseFalsa(CON_UN_DUENO_MAS);

    const r = await aplicar(
      db,
      { nombre: 'empleadoActivo', id: CONTEXTO.employeeId, activo: false },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'No te podés desactivar a vos mismo.' });
    expect(hecho.filter((h) => h.sql.startsWith('UPDATE'))).toEqual([]);
  });

  /**
   * Y QUE NO QUEDE EL NEGOCIO SIN NINGUN DUEÑO ACTIVO.
   *
   * Es la unica puerta que se puede cerrar por dentro: sin dueño activo nadie
   * puede dar de alta, cambiar un PIN ni reactivar a nadie, y arreglarlo pide
   * entrar a la base de datos. El servidor no lo impide —las policies miran el
   * JWT de quien escribe, no el estado que queda—, asi que lo impide esto.
   */
  it('no se puede desactivar al ultimo dueño activo', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT id, pin_hash FROM employees': [],
      "SELECT id FROM employees WHERE role = 'owner'": []
    });

    const r = await aplicar(
      db,
      { nombre: 'empleadoActivo', id: OTRO, activo: false },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Tiene que quedar al menos un dueño activo.' });
    expect(hecho.filter((h) => h.sql.startsWith('UPDATE'))).toEqual([]);
  });

  it('tampoco se puede bajar de rol al ultimo dueño', async () => {
    const { db, hecho } = baseFalsa({
      'SELECT id, pin_hash FROM employees': [],
      "SELECT id FROM employees WHERE role = 'owner'": []
    });

    const r = await aplicar(
      db,
      { nombre: 'guardarEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'employee' },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: false, motivo: 'Tiene que quedar al menos un dueño activo.' });
    expect(hecho.filter((h) => h.sql.startsWith('UPDATE'))).toEqual([]);
  });

  /* Dejarlo COMO dueño no puede fallar por esta regla, aunque sea el unico. */
  it('dejar dueño al unico dueño se puede', async () => {
    const { db } = baseFalsa({
      'SELECT id, pin_hash FROM employees': [],
      "SELECT id FROM employees WHERE role = 'owner'": [],
      'SELECT name, role FROM employees': [{ name: 'Marcela', role: 'owner' }]
    });

    const r = await aplicar(
      db,
      { nombre: 'guardarEmpleado', id: OTRO, comoSeLlama: 'Marcela', rol: 'owner' },
      undefined,
      CONTEXTO
    );
    expect(r).toEqual({ ok: true, id: OTRO });
  });

  it('reactivar no pide nada de eso', async () => {
    const { db, hecho } = baseFalsa();
    const r = await aplicar(
      db,
      { nombre: 'empleadoActivo', id: OTRO, activo: true },
      undefined,
      CONTEXTO
    );

    expect(r).toEqual({ ok: true, id: OTRO });
    const update = hecho.find((h) => h.sql.startsWith('UPDATE employees SET is_active'));
    expect(update?.params).toEqual([1, OTRO]);
  });
});

/* ==========================================================================
   LAS CUENTAS ABIERTAS.

   Abrir una cuenta y cobrarla despues. Lo que se prueba aca son las negativas
   de `cobrarCuenta`, y son las que importan: cada una es plata que se
   escribiria mal si faltara, y ninguna se ve mirando la pantalla.
   ========================================================================== */

const CUENTA = '01930000-9999-7000-8000-000000000001';
const PAGO_2 = '01930000-9999-7000-8000-000000000002';
const TURNO_CUENTA = '01930000-9999-7000-8000-000000000003';
/** La segunda ronda de la misma cuenta. */
const OTRA_RONDA = '01930000-9999-7000-8000-000000000004';

/** La respuesta de `SELECT total, status, shift_id FROM orders WHERE id = ?`. */
const laOrden = (
  cambios: Partial<{ total: number; status: string; shift_id: string | null }> = {}
): Record<string, unknown[]> => ({
  'SELECT total, status, shift_id': [
    { total: 9900, status: 'pending', shift_id: null, ...cambios }
  ]
});

const cobro = {
  nombre: 'cobrarCuenta' as const,
  rondas: [{ id: CUENTA, pagos: [{ id: PAGO_2, method: 'cash' as const, amount: 9900 }] }]
};

describe('abrir una cuenta', () => {
  it('escribe la orden sin ninguna fila de pago', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'crearOrden', orden: { ...ordenSimple, abierta: true, payments: [] } },
      undefined,
      CONTEXTO
    );

    expect(r).toMatchObject({ ok: true, id: ORDEN });
    // La orden y sus lineas, si. Los pagos no: es lo que la hace una cuenta.
    expect(inserts(hecho)).toEqual(['orders', 'order_items']);
  });

  it('la cuenta se lleva su ticket y su numero, como cualquier orden', async () => {
    // Es la mitad de la decision que se tomo: la cocina la ve. Una cuenta sin
    // numero ni ticket seria una comanda invisible.
    const { db } = baseFalsa();

    const r = await aplicar(
      db,
      { nombre: 'crearOrden', orden: { ...ordenSimple, abierta: true, payments: [] } },
      undefined,
      CONTEXTO
    );

    expect(r).toMatchObject({ ok: true, numero: '1' });
    expect(r.ok && r.ticket !== undefined).toBe(true);
  });

  it('sin la bandera, una orden sin pagos no se escribe', () => {
    // La bandera se PIDE. El contrato la exige antes de que nada llegue a la
    // base: es lo unico que separa una cuenta de un cobro que se perdio.
    const leido = escrituraSchema.safeParse({
      nombre: 'crearOrden',
      orden: { ...ordenSimple, payments: [] }
    });

    expect(leido.success).toBe(false);
  });

  it('con la bandera Y con pagos tampoco: eso es una venta', () => {
    const leido = escrituraSchema.safeParse({
      nombre: 'crearOrden',
      orden: { ...ordenSimple, abierta: true }
    });

    expect(leido.success).toBe(false);
  });
});

describe('cobrar una cuenta abierta', () => {
  it('escribe los pagos cuando cuadran exactos', async () => {
    const { db, hecho } = baseFalsa(laOrden());

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: true, id: CUENTA });
    expect(inserts(hecho)).toEqual(['order_payments']);
  });

  it('NO toca la orden: ni su total, ni su estado, ni su ticket', async () => {
    // Que quede saldada es la consecuencia de que sus pagos sumen el total, no
    // una columna que alguien prenda. Un UPDATE aca seria una venta cobrada
    // reescrita, que es lo que las tablas de dinero por RPC existen para
    // impedir (README 5.11).
    const { db, hecho } = baseFalsa(laOrden());

    await aplicar(db, cobro, undefined, CONTEXTO);

    expect(hecho.some((h) => h.sql.startsWith('UPDATE'))).toBe(false);
  });

  it('rechaza un cobro que no llega al total', async () => {
    const { db, hecho } = baseFalsa(laOrden());

    const r = await aplicar(
      db,
      { ...cobro, rondas: [{ id: CUENTA, pagos: [{ id: PAGO_2, method: 'cash' as const, amount: 5000 }] }] },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(false);
    expect(inserts(hecho)).toEqual([]);
  });

  it('rechaza un cobro que se pasa del total', async () => {
    // El vuelto NO es un pago: lo que entra a order_payments es lo APLICADO
    // (README 5.15). Un cobro de 10000 sobre una cuenta de 9900 seria cien
    // colones que el arqueo va a buscar y no estan.
    const { db, hecho } = baseFalsa(laOrden());

    const r = await aplicar(
      db,
      { ...cobro, rondas: [{ id: CUENTA, pagos: [{ id: PAGO_2, method: 'cash' as const, amount: 10000 }] }] },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(false);
    expect(inserts(hecho)).toEqual([]);
  });

  it('rechaza cobrar una orden anulada', async () => {
    const { db, hecho } = baseFalsa(laOrden({ status: 'cancelled' }));

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: false });
    expect(inserts(hecho)).toEqual([]);
  });

  it('rechaza cobrar una cuenta de un turno YA CERRADO', async () => {
    // El arqueo que el dueno ya leyo no cambia de numero (README 5.6). La
    // consecuencia es una regla de mostrador: las cuentas se cierran antes que
    // la caja.
    const { db, hecho } = baseFalsa({
      ...laOrden({ shift_id: TURNO_CUENTA }),
      'FROM cash_shifts': [{ closed_at: '2026-09-01T23:00:00.000Z' }]
    });

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: false });
    expect(String((r as { motivo: string }).motivo)).toMatch(/turno ya cerrado/);
    expect(inserts(hecho)).toEqual([]);
  });

  it('deja cobrar si el turno sigue abierto', async () => {
    const { db, hecho } = baseFalsa({
      ...laOrden({ shift_id: TURNO_CUENTA }),
      'FROM cash_shifts': [{ closed_at: null }]
    });

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: true });
    expect(inserts(hecho)).toEqual(['order_payments']);
  });

  it('deja cobrar una cuenta SIN turno', async () => {
    // Se vende sin caja abierta (README 5.6) y `open_shift` adopta despues las
    // huerfanas. No hay ningun arqueo al que le cambie el numero.
    const { db, hecho } = baseFalsa(laOrden({ shift_id: null }));

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: true });
    expect(inserts(hecho)).toEqual(['order_payments']);
  });

  it('cobrar dos veces la misma cuenta no escribe la segunda', async () => {
    // Idempotencia (README 5.17): la pantalla se recargo, o se toco dos veces.
    // La cuenta ya esta saldada, asi que se responde que si SIN escribir.
    const { db, hecho } = baseFalsa({
      ...laOrden(),
      'sum(amount)': [{ suma: 9900 }]
    });

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: true, id: CUENTA });
    expect(inserts(hecho)).toEqual([]);
  });

  it('rechaza cobrar una orden que no existe', async () => {
    const { db, hecho } = baseFalsa();

    const r = await aplicar(db, cobro, undefined, CONTEXTO);

    expect(r).toMatchObject({ ok: false });
    expect(inserts(hecho)).toEqual([]);
  });

  it('rechaza un cobro sin pagos antes de tocar la base', () => {
    expect(
      escrituraSchema.safeParse({
        nombre: 'cobrarCuenta',
        rondas: [{ id: CUENTA, pagos: [] }]
      }).success
    ).toBe(false);
    // Y sin ninguna ronda tampoco: no hay cuenta que cobrar.
    expect(escrituraSchema.safeParse({ nombre: 'cobrarCuenta', rondas: [] }).success).toBe(
      false
    );
  });

  it('un cobro mixto escribe las dos filas', async () => {
    const { db, hecho } = baseFalsa(laOrden());

    const r = await aplicar(
      db,
      {
        nombre: 'cobrarCuenta',
        rondas: [
          {
            id: CUENTA,
            pagos: [
              { id: PAGO_2, method: 'cash' as const, amount: 4000 },
              { id: PAGO, method: 'card' as const, amount: 5900 }
            ]
          }
        ]
      },
      undefined,
      CONTEXTO
    );

    expect(r).toMatchObject({ ok: true });
    expect(inserts(hecho)).toEqual(['order_payments', 'order_payments']);
  });

  /**
   * UNA CUENTA CON DOS RONDAS SE COBRA DE UNA VEZ.
   *
   * Cada ronda es una orden con su total, y `settle_order` cobra UNA exacta.
   * El cliente paga una sola vez, asi que lo que llega aca ya viene repartido
   * entre las rondas (`repartirEntreLasOrdenes`) y las dos se escriben juntas.
   */
  it('cobra las dos rondas de una cuenta', async () => {
    const { db, hecho } = baseFalsa(laOrden());

    const r = await aplicar(
      db,
      {
        nombre: 'cobrarCuenta',
        rondas: [
          { id: CUENTA, pagos: [{ id: PAGO_2, method: 'cash' as const, amount: 9900 }] },
          { id: OTRA_RONDA, pagos: [{ id: PAGO, method: 'cash' as const, amount: 9900 }] }
        ]
      },
      undefined,
      CONTEXTO
    );

    expect(r).toMatchObject({ ok: true });
    expect(inserts(hecho)).toEqual(['order_payments', 'order_payments']);
  });

  /**
   * Y SI UNA RONDA NO CUADRA, NO SE COBRA NINGUNA.
   *
   * Media cuenta cobrada es una mesa que ya se fue con plata sin registrar y
   * una fila que nadie sabe cobrar. La transaccion es de la base; lo que este
   * test fija es que la decision se tome —que el cobro entero se rechace— y
   * no que la segunda ronda entre igual.
   */
  it('si una ronda no cuadra, el cobro entero se rechaza', async () => {
    const { db } = baseFalsa(laOrden());

    const r = await aplicar(
      db,
      {
        nombre: 'cobrarCuenta',
        rondas: [
          { id: CUENTA, pagos: [{ id: PAGO_2, method: 'cash' as const, amount: 9900 }] },
          { id: OTRA_RONDA, pagos: [{ id: PAGO, method: 'cash' as const, amount: 5000 }] }
        ]
      },
      undefined,
      CONTEXTO
    );

    expect(r.ok).toBe(false);
  });
});
