import { PowerSyncDatabase } from '@powersync/node';
import { AppSchema } from './schema.mjs';

export const ARCHIVO = 'local.db';

export function abrir(archivo = ARCHIVO) {
  const pragmas = [];
  const db = new PowerSyncDatabase({
    schema: AppSchema,
    database: {
      dbFilename: archivo,
      async initializeConnection(conn, isWriter) {
        // Por conexion. Ver SPIKE.md: el camino obvio falla en silencio.
        await conn.execute('PRAGMA synchronous = FULL');
        await conn.execute('PRAGMA foreign_keys = ON');
        const r = await conn.getAll('PRAGMA synchronous');
        pragmas.push({ escritura: isWriter, synchronous: Object.values(r[0])[0] });
      }
    }
  });
  return { db, pragmas };
}

/** Escribe la orden COMPLETA en una sola transaccion local (README 5.18). */
export async function crearOrdenLocal(db, o) {
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO spike_orders (id, device_id, seq, business_day, status,
                                 subtotal, discount_total, total, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [o.id, o.device_id, o.seq, o.business_day, 'pending',
       o.subtotal, o.discount_total ?? 0, o.total, o.created_at]
    );
    for (const i of o.items) {
      await tx.execute(
        `INSERT INTO spike_order_items (id, order_id, product_id, qty, unit_price, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [i.id, o.id, i.product_id, i.qty, i.unit_price, i.line_total]
      );
    }
    for (const p of o.payments) {
      await tx.execute(
        `INSERT INTO spike_order_payments (id, order_id, method, amount) VALUES (?, ?, ?, ?)`,
        [p.id, o.id, p.method, p.amount]
      );
    }
  });
}

/** Cuantas operaciones quedan sin subir. */
export async function pendientes(db) {
  const r = await db.getAll('SELECT count(*) AS n FROM ps_crud');
  return r[0].n;
}
