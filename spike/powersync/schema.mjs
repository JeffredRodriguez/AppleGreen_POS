import { Schema, Table, column } from '@powersync/common';

// El schema local NO es nuestro: solo text, integer y real. Sin NOT NULL,
// sin claves foraneas. La integridad la garantiza Postgres (README 5.3).
// Por eso los schemas Zod de @agk/core dejan de ser opcionales.
export const AppSchema = new Schema({
  spike_categories: new Table({
    name: column.text,
    display_order: column.integer
  }),
  spike_products: new Table({
    category_id: column.text,
    name: column.text,
    price: column.integer,          // colones enteros, nunca real (5.15)
    is_available: column.integer    // no hay boolean
  }),
  spike_orders: new Table({
    device_id: column.text,
    seq: column.integer,
    business_day: column.text,      // no hay date
    status: column.text,
    subtotal: column.integer,
    discount_total: column.integer,
    total: column.integer,
    created_at: column.text
  }),
  spike_order_items: new Table({
    order_id: column.text,
    product_id: column.text,
    qty: column.integer,
    unit_price: column.integer,
    line_total: column.integer
  }),
  spike_order_payments: new Table({
    order_id: column.text,
    method: column.text,
    amount: column.integer
  })
});
