import { fork } from 'node:child_process';
import { rmSync, existsSync } from 'node:fs';
import { abrir } from './db.mjs';

const ARCHIVO = 'apagon.db';
const RONDAS  = 8;

console.log('CRITERIO 5 — muerte violenta del proceso a media escritura\n');
console.log('Que prueba: que el archivo abre sin corromperse y que NINGUNA orden');
console.log('queda a medias. Una orden esta entera o no esta (README 5.1).\n');

for (const f of [ARCHIVO, ARCHIVO + '-wal', ARCHIVO + '-shm']) rmSync(f, { force: true });

let fallos = 0;

for (let ronda = 1; ronda <= RONDAS; ronda++) {
  const espera = 300 + Math.floor(Math.random() * 900);   // ms al azar
  const hijo = fork('hijo-escritor.mjs', [ARCHIVO, String(ronda * 1000)], { stdio: 'ignore' });
  await new Promise(r => hijo.once('message', r));
  await new Promise(r => setTimeout(r, espera));
  hijo.kill('SIGKILL');                                    // sin gracia, sin cierre
  await new Promise(r => hijo.once('exit', r));

  // Reabrir y auditar.
  const { db } = abrir(ARCHIVO);
  await db.init();

  const integridad = Object.values((await db.getAll('PRAGMA integrity_check'))[0])[0];
  const ordenes = (await db.getAll('SELECT count(*) n FROM spike_orders'))[0].n;
  const cola    = (await db.getAll('SELECT count(*) n FROM ps_crud'))[0].n;

  // Lo que de verdad importa: agregados partidos.
  const partidas = await db.getAll(`
    SELECT o.id,
           (SELECT count(*) FROM spike_order_items    i WHERE i.order_id = o.id) items,
           (SELECT count(*) FROM spike_order_payments p WHERE p.order_id = o.id) pagos
    FROM spike_orders o
    WHERE items <> 2 OR pagos <> 1`);

  // Y huerfanos: lineas o pagos sin su orden.
  const huerfanos = (await db.getAll(`
    SELECT (SELECT count(*) FROM spike_order_items i
             WHERE NOT EXISTS (SELECT 1 FROM spike_orders o WHERE o.id = i.order_id)) i,
           (SELECT count(*) FROM spike_order_payments p
             WHERE NOT EXISTS (SELECT 1 FROM spike_orders o WHERE o.id = p.order_id)) p`))[0];

  const bien = integridad === 'ok' && partidas.length === 0 && huerfanos.i === 0 && huerfanos.p === 0;
  if (!bien) fallos++;

  console.log(`ronda ${ronda}  muerto a los ${String(espera).padStart(4)} ms  ` +
              `integrity=${integridad}  ordenes=${String(ordenes).padStart(4)}  cola=${String(cola).padStart(4)}  ` +
              `partidas=${partidas.length}  huerfanas=${huerfanos.i + huerfanos.p}  ` +
              `${bien ? 'OK' : '<-- FALLO'}`);

  if (partidas.length) console.log('   ', JSON.stringify(partidas.slice(0, 3)));
  await db.close();
}

console.log(`\nCRITERIO 5: ${fallos === 0 ? 'CUMPLIDO' : 'NO CUMPLIDO'}  (${RONDAS - fallos}/${RONDAS} rondas limpias)`);
console.log('\nLimite honesto de esta prueba: SIGKILL mata el proceso, no la maquina.');
console.log('El cache del sistema operativo igual se vacia. Con synchronous = FULL cada');
console.log('commit ya paso por fsync antes de confirmarse, asi que deberia sobrevivir');
console.log('tambien a un corte fisico — pero eso SOLO lo prueba desenchufar la PC.');
console.log('Queda como prueba manual de pre-release (TESTING.md 10).');
process.exit(fallos === 0 ? 0 : 1);
