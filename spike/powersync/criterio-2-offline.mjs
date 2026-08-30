import { abrir, crearOrdenLocal, pendientes, ARCHIVO } from './db.mjs';
import { Connector, supabase } from './connector.mjs';
import { rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

for (const f of [ARCHIVO, ARCHIVO + '-wal', ARCHIVO + '-shm']) rmSync(f, { force: true });

console.log('CRITERIO 2 — orden creada SIN RED, sube por el RPC al reconectar\n');

const { db } = abrir();
await db.init();

console.log('1. conectado, sincronizando catalogo...');
const conn = new Connector(m => console.log(m));
await db.connect(conn);
await db.waitForFirstSync();
const prods = await db.getAll('SELECT id, name, price FROM spike_products ORDER BY price');
console.log(`   catalogo: ${prods.length} productos\n`);

console.log('2. CORTANDO la red (db.disconnect)...');
await db.disconnect();
console.log('   desconectado\n');

const p = prods.find(x => x.name.includes('Colibr')) ?? prods[0];
const orden = {
  id: randomUUID(), device_id: 'K1', seq: 100,
  business_day: '2026-08-30',
  subtotal: p.price, discount_total: 0, total: p.price,
  created_at: new Date().toISOString(),
  items: [{ id: randomUUID(), product_id: p.id, qty: 1, unit_price: p.price, line_total: p.price }],
  payments: [{ id: randomUUID(), method: 'cash', amount: p.price }]
};

console.log('3. tomando una orden SIN RED...');
await crearOrdenLocal(db, orden);
console.log(`   orden ${orden.device_id}-${orden.seq}  ${p.name}  total ${orden.total}`);
console.log(`   guardada en el archivo local, ${await pendientes(db)} operaciones en cola`);

const local = await db.getAll('SELECT device_id, seq, total FROM spike_orders WHERE id = ?', [orden.id]);
console.log(`   se puede LEER offline: ${local.length === 1 ? 'si' : 'NO'}`);

const { data: antes } = await supabase.from('spike_orders').select('id').eq('id', orden.id);
console.log(`   en el servidor todavia: ${antes?.length ?? 0} (debe ser 0)\n`);

console.log('4. RESTAURANDO la red...');
await db.connect(conn);

const t0 = Date.now();
while (await pendientes(db) > 0 && Date.now() - t0 < 60000) {
  await new Promise(r => setTimeout(r, 300));
}
const quedan = await pendientes(db);
console.log(`   cola vacia en ${Date.now() - t0} ms  (quedan ${quedan})\n`);

const { data: despues } = await supabase
  .from('spike_orders').select('id, device_id, seq, total').eq('id', orden.id);
console.log('5. en el servidor:');
for (const o of despues ?? []) console.log(`   ${o.device_id}-${o.seq}  total ${o.total}`);

const ok = quedan === 0 && despues?.length === 1 && despues[0].total === orden.total;
console.log(`\nCRITERIO 2: ${ok ? 'CUMPLIDO' : 'NO CUMPLIDO'}`);

await db.close();
process.exit(ok ? 0 : 1);
