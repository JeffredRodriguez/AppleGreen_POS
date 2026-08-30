import { PowerSyncDatabase } from '@powersync/node';
import { AppSchema } from './schema.mjs';
import { Connector } from './connector.mjs';
import { rmSync, existsSync, statSync } from 'node:fs';

const ARCHIVO = 'local.db';

// Empezar de cero: es lo que hace una instalacion nueva (README 5.13).
for (const f of [ARCHIVO, ARCHIVO + '-wal', ARCHIVO + '-shm']) rmSync(f, { force: true });

// Los pragmas son POR CONEXION, y el SDK abre un pool: una conexion de
// escritura y varias de lectura. Un 'PRAGMA synchronous = FULL' suelto se va a
// una de lectura y NO hace nada — pedis FULL y te quedas en NORMAL, sin aviso.
// El unico lugar donde toma es este hook, que corre al abrir cada conexion.
const pragmasAplicados = [];

const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: {
    dbFilename: ARCHIVO,
    async initializeConnection(conn, isWriter) {
      // README 5.18: cada commit llega al disco antes de confirmarse.
      // Solo importa en la de escritura, pero no cuesta nada en las demas.
      await conn.execute('PRAGMA synchronous = FULL');
      await conn.execute('PRAGMA foreign_keys = ON');
      const r = await conn.getAll('PRAGMA synchronous');
      pragmasAplicados.push({ escritura: isWriter, synchronous: Object.values(r[0])[0] });
    }
  }
});

console.log('CRITERIO 1 — catalogo sincronizando sobre archivo con synchronous = FULL\n');

await db.init();

console.log('pragmas, por conexion del pool:');
for (const p of pragmasAplicados) {
  const rol = p.escritura ? 'ESCRITURA' : 'lectura  ';
  console.log(`   ${rol}  synchronous = ${p.synchronous}   (2 = FULL, 1 = NORMAL)`);
}
const escritora = pragmasAplicados.find(p => p.escritura);
const jm = Object.values((await db.getAll('PRAGMA journal_mode'))[0])[0];
console.log(`   journal_mode = ${jm}`);

console.log('\nconectando...');
await db.connect(new Connector());

const t0 = Date.now();
await db.waitForFirstSync();
console.log(`primera sincronizacion completa en ${Date.now() - t0} ms\n`);

const cats  = await db.getAll('SELECT name FROM spike_categories ORDER BY display_order');
const prods = await db.getAll('SELECT name, price FROM spike_products ORDER BY price');
const ords  = await db.getAll('SELECT device_id, seq, total FROM spike_orders ORDER BY seq');

console.log(`categorias: ${cats.length}  ->  ${cats.map(c => c.name).join(', ')}`);
console.log('productos:');
for (const p of prods) console.log(`   ${p.name.padEnd(20)} ${String(p.price).padStart(6)}`);
console.log(`ordenes ya en el servidor: ${ords.length}`);
for (const o of ords) console.log(`   ${o.device_id}-${o.seq}  total ${o.total}`);

const tam = existsSync(ARCHIVO) ? statSync(ARCHIVO).size : 0;
console.log(`\narchivo en disco: ${ARCHIVO}  (${tam} bytes)`);

const ok = cats.length === 4 && prods.length === 5 && escritora?.synchronous === 2;
console.log(`\nCRITERIO 1: ${ok ? 'CUMPLIDO' : 'NO CUMPLIDO'}`);

await db.disconnectAndClear().catch(() => {});
await db.close();
process.exit(ok ? 0 : 1);
