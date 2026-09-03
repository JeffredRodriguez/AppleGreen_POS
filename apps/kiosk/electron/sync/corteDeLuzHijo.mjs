import { readFileSync } from 'node:fs';
import { Schema, Table, column } from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/node';

/**
 * EL PROCESO QUE SE MUERE DE GOLPE (README 5.18, criterio 5 del spike).
 *
 * Escribe ordenes completas contra una replica de verdad y avisa al padre
 * despues de cada commit. El padre lo mata con SIGKILL a mitad del trabajo:
 * sin handler, sin cierre limpio, sin darle a nadie la chance de vaciar un
 * buffer. Es lo mas parecido a un corte de luz que se puede provocar desde
 * software.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ES UN .mjs Y NO UN .ts, y no es pereza.
 *
 * Node no resuelve un `./algo.js` a `./algo.ts`, asi que un hijo en TypeScript
 * no puede importar `@agk/db` — que es codigo fuente del workspace, sin dist—.
 * La salida no es declarar un schema de mentira aca: el padre serializa el
 * `COLUMNAS` DE VERDAD a un archivo y este lo reconstruye tabla por tabla, con
 * la misma funcion que usa la app. Lo que se prueba es la replica real.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * argv[2] = el archivo con COLUMNAS en JSON
 * argv[3] = donde va la base
 */

const [, , rutaDeColumnas, rutaDeLaBase] = process.argv;

const COLUMNAS = JSON.parse(readFileSync(rutaDeColumnas, 'utf8'));

const AppSchema = new Schema(
  Object.fromEntries(
    Object.entries(COLUMNAS).map(([tabla, columnas]) => [
      tabla,
      new Table(
        Object.fromEntries(
          Object.entries(columnas).map(([nombre, tipo]) => [nombre, column[tipo]])
        )
      )
    ])
  )
);

/** Los mismos dos pragmas del README 5.18, en cada conexion del pool. */
async function pragmas(conexion) {
  await conexion.execute('PRAGMA synchronous = FULL');
  await conexion.execute('PRAGMA foreign_keys = ON');
}

const db = new PowerSyncDatabase({
  schema: AppSchema,
  database: { dbFilename: rutaDeLaBase, initializeConnection: pragmas }
});

const dia = '2026-09-03';

/**
 * UNA ORDEN ENTERA POR TRANSACCION (README 5.18).
 *
 * Cabecera, dos lineas y un pago. Es el agregado completo: si el corte parte
 * esto por la mitad, lo que queda en disco es una venta con lineas y sin pago
 * —o al reves—, y ninguna restriccion del schema local lo impediria. Por eso
 * va en `writeTransaction` y por eso el padre lo verifica al reabrir.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LA PAUSA DE ADENTRO ES LO QUE HACE UTIL AL TEST.
 *
 * Una transaccion de estas tarda microsegundos. Sin la pausa, el SIGKILL del
 * padre cae —siempre— en el hueco ENTRE dos transacciones, que es el caso
 * facil: ahi la base queda entera aunque las escrituras fueran sueltas. Se
 * comprobo sacando el `writeTransaction` a proposito: el test seguia en verde.
 *
 * Con la pausa, el corte cae GARANTIZADO con la cabecera escrita y sin sus
 * lineas. No inventa un escenario: en la vida real ese microsegundo existe y
 * el apagon puede caer justo ahi. Lo unico que hace la pausa es volverlo
 * reproducible en vez de dejarlo librado a una carrera.
 * ────────────────────────────────────────────────────────────────────────────
 */
async function unaOrden(n) {
  const id = `01930000-0000-7000-8000-${String(n).padStart(12, '0')}`;
  await db.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO orders (id, device_id, seq, order_source, order_type, status, customer_name,
         subtotal, discount_total, tax_total, total, business_day, employee_id, shift_id,
         created_at, clock_offset_ms, ticket_document, cancelled_by, cancel_reason)
       VALUES (?, 'K1', ?, 'kiosk', 'takeout', 'pending', ?, 5000, 0, 0, 5000, ?, NULL, NULL,
         ?, 0, NULL, NULL, NULL)`,
      [id, n, `Cliente ${n}`, dia, new Date().toISOString()]
    );

    // Aca adentro: la cabecera ya esta escrita y las lineas no. El padre mata
    // en cuanto lee esto.
    process.send?.({ aMitadDe: n });
    await new Promise((seguir) => setTimeout(seguir, 400));

    for (const linea of [1, 2]) {
      await tx.execute(
        `INSERT INTO order_items (id, order_id, product_id, qty, unit_price, variant_selection,
           notes, line_total)
         VALUES (?, ?, NULL, 1, 2500, NULL, NULL, 2500)`,
        [`${id}-l${String(linea)}`, id]
      );
    }
    await tx.execute(
      `INSERT INTO order_payments (id, order_id, method, amount, reference_number)
       VALUES (?, ?, 'cash', 5000, NULL)`,
      [`${id}-p`, id]
    );
  });
}

let n = 0;
try {
  // Sin tope: el padre corta cuando ya vio suficientes commits. Un `for` con
  // final dejaria al hijo terminando solo, que es justo lo que NO se prueba.
  for (;;) {
    n += 1;
    await unaOrden(n);
    // El aviso va DESPUES del commit: el padre solo cuenta como confirmada una
    // orden que SQLite ya dijo que estaba escrita, y despues exige encontrarla.
    process.send?.({ confirmada: n });
  }
} catch (causa) {
  process.send?.({ murio: String(causa) });
  process.exit(1);
}
