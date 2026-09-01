/**
 * EL APAGON, en un proceso aparte que se mata a si mismo.
 *
 * No se puede simular un corte de luz dentro del proceso que corre los tests:
 * lo que hay que probar es que el ARCHIVO sobrevive a que el proceso muera con
 * una transaccion abierta, y para eso el proceso tiene que morir de verdad.
 *
 * Se abre con better-sqlite3 y no con el SDK de PowerSync porque el SDK no
 * expone una forma de suicidarse a media transaccion — y porque asi queda claro
 * que lo que se prueba es SQLite, que es de quien depende la durabilidad.
 *
 * Se escribe en `ps_data__orders`, que es la tabla FISICA donde PowerSync
 * guarda las ordenes. No se usa la vista `orders`: sus triggers llaman a
 * `powersync_strip_subtype`, una funcion de la extension del SDK que
 * better-sqlite3 no tiene cargada. La tabla fisica es igual de real y no
 * depende de la extension.
 *
 *   node apagon.mjs <archivo.db> <id>
 *
 * Muere de golpe, nunca por su cuenta. Si terminara normal, el test falla — y
 * tiene que fallar: querria decir que no hubo apagon.
 *
 * COMO SE VE ESO SEGUN EL SISTEMA. En POSIX, el padre recibe `signal:
 * 'SIGKILL'`. En Windows no existen las señales: Node traduce SIGKILL a
 * `TerminateProcess`, que mata igual de duro —sin cerrar archivos, sin
 * handlers— pero el padre recibe `status: 1` y `signal: null`. Por eso el test
 * no mira la señal sino DOS COSAS que valen en los dos lados: que no salio con
 * cero, y que la ultima linea de este archivo nunca se imprimio.
 */
import Sqlite from 'better-sqlite3';

const [archivo, id] = process.argv.slice(2);

const db = new Sqlite(archivo);

// Los MISMOS pragmas que usa la app (README 5.18). Con `synchronous = NORMAL`
// este test podria pasar igual la mayoria de las veces, que es exactamente lo
// que hace peligroso a NORMAL.
db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL');

db.exec('BEGIN');
db.prepare('INSERT INTO ps_data__orders (id, data) VALUES (?, ?)').run(
  id,
  JSON.stringify({ total: 9900, device_id: 'APAGON' })
);

// Dentro de la transaccion la fila SI se ve. Se avisa por stdout para que el
// test sepa que llego hasta aca: si se muriera antes de escribir, el "no quedo
// nada" de despues no probaria nada.
const dentro = db.prepare('SELECT count(*) AS n FROM ps_data__orders WHERE id = ?').get(id);
process.stdout.write(`escrita-dentro-de-la-transaccion:${dentro.n}\n`);

// Y ahora se corta la luz. SIGKILL y no process.exit(): exit cierra la base
// ordenadamente, que es justo lo contrario de un apagon.
process.kill(process.pid, 'SIGKILL');

// Esta linea NO se tiene que imprimir nunca. Es la prueba de que el proceso
// murio aca y no siguio de largo: sin ella, un SIGKILL que no matara nada
// dejaria pasar el test sin haber simulado ningun apagon.
process.stdout.write('siguio-vivo-no-hubo-apagon\n');
