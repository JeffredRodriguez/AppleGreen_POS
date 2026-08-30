// Se lo mata a la fuerza mientras escribe. No limpia nada a proposito.
import { abrir } from './db.mjs';
import { randomUUID } from 'node:crypto';

const archivo = process.argv[2];
const { db } = abrir(archivo);
await db.init();

let seq = Number(process.argv[3] ?? 1000);
process.send?.('listo');

// Escribe ordenes lo mas rapido que puede hasta que lo maten.
for (;;) {
  const id = randomUUID();
  const total = 1000 + (seq % 7) * 100;
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO spike_orders (id, device_id, seq, business_day, status,
                                 subtotal, discount_total, total, created_at)
       VALUES (?, 'KILL', ?, '2026-08-30', 'pending', ?, 0, ?, ?)`,
      [id, seq, total, total, new Date().toISOString()]
    );
    // Dos lineas y un pago: si el corte parte la transaccion, se nota.
    await tx.execute(
      `INSERT INTO spike_order_items (id, order_id, product_id, qty, unit_price, line_total)
       VALUES (?, ?, '22222222-0000-0000-0000-000000000001', 1, ?, ?)`,
      [randomUUID(), id, total - 500, total - 500]);
    await tx.execute(
      `INSERT INTO spike_order_items (id, order_id, product_id, qty, unit_price, line_total)
       VALUES (?, ?, '22222222-0000-0000-0000-000000000003', 1, 500, 500)`,
      [randomUUID(), id]);
    await tx.execute(
      `INSERT INTO spike_order_payments (id, order_id, method, amount) VALUES (?, ?, 'cash', ?)`,
      [randomUUID(), id, total]);
  });
  seq++;
}
