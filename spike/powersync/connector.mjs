import { createClient } from '@supabase/supabase-js';
import { env } from './env.mjs';

const CORREO = 'spike@applegreen.local';
const CLAVE  = 'spike-desechable-dev';

export const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false }
});

export class Connector {
  /** PowerSync la llama al conectar y cada vez que necesita renovar. */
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
   * La subida es NUESTRA (README 5.3). El SDK administra la cola; que hacer
   * con cada operacion lo decidimos aca. Las tablas de dinero NO se suben por
   * CRUD: se mapean al RPC transaccional (5.11).
   */
  async uploadData(db) {
    const tx = await db.getNextCrudTransaction();
    if (!tx) return;
    try {
      for (const op of tx.crud) {
        if (op.table !== 'spike_orders' || op.op !== 'PUT') {
          throw new Error(`operacion no contemplada: ${op.op} sobre ${op.table}`);
        }
        const payload = JSON.parse(op.opData.payload_json);
        const { data, error } = await supabase.rpc('spike_create_order', { payload });
        if (error) throw error;
        console.log(`   subida ${payload.device_id}-${payload.seq}: alreadyExisted=${data.alreadyExisted}`);
      }
      await tx.complete();
    } catch (e) {
      // Un error de red se reintenta. Uno permanente iria al buzon (5.11).
      console.error('   fallo la subida:', e.message);
      throw e;
    }
  }
}
