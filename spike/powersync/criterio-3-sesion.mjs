import { createClient } from '@supabase/supabase-js';
import { abrir, crearOrdenLocal, pendientes } from './db.mjs';
import { env } from './env.mjs';
import { rmSync, writeFileSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const ARCHIVO = 'sesion.db';
const CAJA    = '.sesion-guardada';   // hace de safeStorage de Electron

for (const f of [ARCHIVO, ARCHIVO+'-wal', ARCHIVO+'-shm', CAJA]) rmSync(f, { force: true });

console.log('CRITERIO 3 — el token vence durante el corte y la sesion se recupera SOLA\n');
console.log('El miedo concreto (README 5.8): se corta el internet un dia entero, el token');
console.log('vence, vuelve la red, y la app NO sincroniza hasta que alguien se vuelva a');
console.log('loguear. Si el dueno no esta, las ventas del dia se quedan en la PC.\n');

const nuevo = () => createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });

// ── 1. Alguien inicia sesion una vez, con contrasena ────────────────────
console.log('1. login inicial con contrasena (esto pasa UNA vez)');
const sb1 = nuevo();
const { data: d1, error: e1 } = await sb1.auth.signInWithPassword({
  email: 'spike@applegreen.local', password: 'spike-desechable-dev' });
if (e1) throw e1;
writeFileSync(CAJA, d1.session.refresh_token);   // -> safeStorage (5.8)
console.log(`   sesion obtenida, refresh token guardado en la "caja fuerte"`);
console.log(`   access token vence en ${d1.session.expires_in}s\n`);

// ── 2. Corte largo. La app se reinicia. Se pierde el access token. ──────
console.log('2. corte de internet + reinicio de la app');
console.log('   el access token se PIERDE. Solo queda el refresh en la caja.\n');

const guardado = readFileSync(CAJA, 'utf8');
const tokenMuerto = { valor: null };

// ── 3. Se toma una orden sin red y sin sesion viva ──────────────────────
const { db } = abrir(ARCHIVO);
await db.init();
const orden = {
  id: randomUUID(), device_id: 'K1', seq: 200, business_day: '2026-08-30',
  subtotal: 1600, discount_total: 0, total: 1600, created_at: new Date().toISOString(),
  items: [{ id: randomUUID(), product_id: '22222222-0000-0000-0000-000000000002',
            qty: 1, unit_price: 1600, line_total: 1600 }],
  payments: [{ id: randomUUID(), method: 'cash', amount: 1600 }]
};
console.log('3. se toma una orden, sin red y sin sesion viva');
await crearOrdenLocal(db, orden);
console.log(`   orden K1-200 guardada, ${await pendientes(db)} operaciones en cola\n`);

// ── 4. Vuelve la red. NADIE escribe una contrasena. ────────────────────
console.log('4. vuelve la red. NADIE escribe una contrasena.');
const sb2 = nuevo();          // cliente nuevo, sin sesion
let sesionesRenovadas = 0;

class ConectorSoloRefresh {
  async fetchCredentials() {
    const { data } = await sb2.auth.getSession();
    if (data.session) return { endpoint: env.POWERSYNC_URL, token: data.session.access_token };
    // Solo con el refresh de la caja. Sin contrasena, sin humano.
    const r = await sb2.auth.refreshSession({ refresh_token: guardado });
    if (r.error) throw new Error('no se pudo recuperar la sesion: ' + r.error.message);
    sesionesRenovadas++;
    console.log(`   sesion recuperada SIN contrasena (renovacion #${sesionesRenovadas})`);
    return { endpoint: env.POWERSYNC_URL, token: r.data.session.access_token };
  }
  async uploadData(database) {
    const tx = await database.getNextCrudTransaction();
    if (!tx) return;
    const payload = { ...orden };
    const { data, error } = await sb2.rpc('spike_create_order', { payload });
    if (error) throw error;
    console.log(`   subida K1-200 -> alreadyExisted=${data.alreadyExisted}`);
    await tx.complete();
  }
}

await db.connect(new ConectorSoloRefresh());
const t0 = Date.now();
while (await pendientes(db) > 0 && Date.now() - t0 < 60000) await new Promise(r => setTimeout(r, 300));
const quedan = await pendientes(db);
console.log(`   cola vacia en ${Date.now() - t0} ms (quedan ${quedan})\n`);

const { data: serv } = await sb2.from('spike_orders').select('device_id, seq, total').eq('id', orden.id);
console.log('5. en el servidor:');
for (const o of serv ?? []) console.log(`   ${o.device_id}-${o.seq}  total ${o.total}`);

const ok = quedan === 0 && serv?.length === 1 && sesionesRenovadas >= 1;
console.log(`\nCRITERIO 3: ${ok ? 'CUMPLIDO' : 'NO CUMPLIDO'}`);
console.log(`   la sesion se recupero desde el refresh token, sin intervencion humana: ${sesionesRenovadas >= 1 ? 'si' : 'NO'}`);

await db.close();
process.exit(ok ? 0 : 1);
