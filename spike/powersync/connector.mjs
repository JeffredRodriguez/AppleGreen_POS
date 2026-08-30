import { createClient } from '@supabase/supabase-js';
import { env } from './env.mjs';

const CORREO = 'spike@applegreen.local';
const CLAVE  = 'spike-desechable-dev';

export const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false }
});

export class Connector {
  constructor(log = console.log) { this.log = log; }

  async fetchCredentials() {
    let { data } = await supabase.auth.getSession();
    if (!data.session) {
      const r = await supabase.auth.signInWithPassword({ email: CORREO, password: CLAVE });
      if (r.error) throw r.error;
      data = { session: r.data.session };
    }
    return { endpoint: env.POWERSYNC_URL, token: data.session.access_token };
  }

  /**
   * ACA vive el trabajo que ningun motor de sync hace por vos.
   *
   * PowerSync entrega la cola como operaciones sueltas: un PUT por fila. Una
   * orden con dos lineas y dos pagos llegan como CINCO operaciones sobre tres
   * tablas. Subirlas asi, una por una, es exactamente el patron que README 5.1
   * prohibe: un corte de red a la mitad deja una orden sin lineas.
   *
   * Hay que rearmar el agregado y mandarlo en UNA llamada al RPC.
   */
  async uploadData(db) {
    const tx = await db.getNextCrudTransaction();
    if (!tx) return;

    const ordenes = new Map();   // id de orden -> payload
    const suelto  = [];

    for (const op of tx.crud) {
      if (op.op !== 'PUT') { suelto.push(op); continue; }
      const d = op.opData;
      if (op.table === 'spike_orders') {
        const o = ordenes.get(op.id) ?? { items: [], payments: [] };
        ordenes.set(op.id, { ...o, id: op.id, device_id: d.device_id, seq: d.seq,
          business_day: d.business_day, status: d.status, subtotal: d.subtotal,
          discount_total: d.discount_total, total: d.total, created_at: d.created_at });
      } else if (op.table === 'spike_order_items') {
        const o = ordenes.get(d.order_id) ?? { items: [], payments: [] };
        o.items.push({ id: op.id, product_id: d.product_id, qty: d.qty,
                       unit_price: d.unit_price, line_total: d.line_total });
        ordenes.set(d.order_id, o);
      } else if (op.table === 'spike_order_payments') {
        const o = ordenes.get(d.order_id) ?? { items: [], payments: [] };
        o.payments.push({ id: op.id, method: d.method, amount: d.amount });
        ordenes.set(d.order_id, o);
      } else {
        suelto.push(op);
      }
    }

    if (suelto.length) {
      throw new Error(`operaciones no contempladas: ${suelto.map(o => o.op + ' ' + o.table).join(', ')}`);
    }

    for (const [id, payload] of ordenes) {
      const { data, error } = await supabase.rpc('spike_create_order', { payload });
      if (error) {
        this.log(`   RPC rechazo ${id}: ${error.code ?? ''} ${error.message}`);
        throw error;   // se reintenta; si es permanente iria al buzon (5.11)
      }
      this.log(`   subida ${payload.device_id}-${payload.seq}  ->  alreadyExisted=${data.alreadyExisted}`);
    }

    // Solo despues de que TODO subio se marca la transaccion como enviada.
    await tx.complete();
  }
}
