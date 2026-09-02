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

    expect(r).toEqual({ ok: true, id: ORDEN });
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
    const { db, hecho } = baseFalsa({ 'SELECT id FROM orders': [{ id: ORDEN }] });

    const r = await aplicar(db, { nombre: 'crearOrden', orden: ordenSimple }, undefined, CONTEXTO);

    expect(r).toEqual({ ok: true, id: ORDEN });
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

    expect(r).toEqual({ ok: true, id: ORDEN });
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

    expect(r).toEqual({ ok: true, id: ORDEN });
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

    expect(r).toEqual({ ok: true, id: ORDEN });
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
    expect(ticket['number']).toBe('K1-001');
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
