/**
 * LO QUE EL RENDERER PUEDE ESCRIBIR EN LA REPLICA.
 *
 * La otra mitad de `consultas.ts`, con la misma regla: el renderer manda un
 * NOMBRE y una carga validada, nunca SQL. El SQL se arma aca.
 *
 * Escribir en la replica es lo unico que hace falta para que algo suba: el
 * motor de sync anota el cambio en su cola, `agrupar` lo clasifica y
 * `conector` lo manda. El catalogo va por CRUD normal —tiene policies de
 * insert y de update—, asi que estas escrituras terminan en un POST o un PATCH
 * de PostgREST sin pasar por ningun RPC.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NADA SE BORRA. TRES ESTADOS, DOS COLUMNAS Y UNA REGLA.
 *
 *   `is_available`  se acabo hoy. Se apaga y se prende varias veces por semana.
 *   `is_active`     el dueño lo retiro del menu.
 *   `deleted_at`    se borro.
 *
 * Las dos ultimas SIEMPRE se escriben juntas. Podrian moverse por separado
 * —Postgres las deja— y entonces existirian filas activas pero borradas, o
 * inactivas sin fecha, y cada pantalla resolveria a mano cual gana. Una sola
 * decision, dos columnas, escritas en el mismo UPDATE.
 *
 * Y no hay DELETE en ninguna parte: ninguna tabla tiene policy de borrado, y
 * PostgREST responde 204 a un DELETE que RLS filtro sin borrar nada — un exito
 * que no hizo nada (ver `agrupar.ts`).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { categoriaSchema, columnasDeCategoria, columnasDeProducto, productoSchema } from '@agk/core';
import type { Categoria, Producto } from '@agk/core';
import { idSchema } from '@agk/core';

/**
 * Lo minimo que hace falta de la base, escrito como interfaz propia.
 *
 * `AbstractPowerSyncDatabase` entra por forma, y los tests entran con un objeto
 * de tres funciones. Es lo mismo que hace `cierreDiferido.ts`: la capa que
 * decide no necesita el SDK entero para poder probarse.
 */
export interface Transaccion {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>;
  getAll: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
}

export interface BaseEscribible {
  writeTransaction: <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;
}

/* ==========================================================================
   EL CONTRATO DE LO QUE CRUZA.
   ========================================================================== */

export const escrituraSchema = z.discriminatedUnion('nombre', [
  z.object({ nombre: z.literal('guardarCategoria'), categoria: categoriaSchema }),
  z.object({ nombre: z.literal('guardarProducto'), producto: productoSchema }),
  z.object({
    nombre: z.literal('disponibilidad'),
    id: idSchema,
    disponible: z.boolean()
  }),
  z.object({ nombre: z.literal('eliminarProducto'), id: idSchema }),
  z.object({ nombre: z.literal('restaurarProducto'), id: idSchema }),
  z.object({ nombre: z.literal('eliminarCategoria'), id: idSchema }),
  z.object({ nombre: z.literal('restaurarCategoria'), id: idSchema })
]);

export type Escritura = z.infer<typeof escrituraSchema>;

export type ResultadoEscritura = { ok: true } | { ok: false; motivo: string };

/* ==========================================================================
   GUARDAR: NI INSERT NI UPDATE, LOS DOS.

   `INSERT ... ON CONFLICT` no sirve: las tablas locales de PowerSync son
   VISTAS con triggers INSTEAD OF, y un upsert de SQLite no pasa por ahi.

   Y `rowsAffected` tampoco sirve para decidir. El propio SDK lo avisa en su
   tipo: "may be 0 for successful UPDATE and DELETE statements". Una escritura
   que decidiera insertar porque el update dijo cero terminaria con dos filas
   —o con una excepcion de clave duplicada— segun el dia.

   Asi que se pregunta. Adentro de la transaccion, que es lo que hace que
   preguntar y escribir no puedan separarse.
   ========================================================================== */

/**
 * La fila que ya esta, o `null` si es nueva.
 *
 * Se traen las MISMAS columnas que se van a escribir, para poder comparar
 * cual cambio de verdad.
 */
async function filaActual(
  tx: Transaccion,
  tabla: string,
  id: string,
  nombres: readonly string[]
): Promise<Record<string, unknown> | null> {
  const filas = await tx.getAll<Record<string, unknown>>(
    `SELECT ${nombres.join(', ')} FROM ${tabla} WHERE id = ?`,
    [id]
  );
  return filas[0] ?? null;
}

/**
 * `object` y no `Record<string, unknown>`: las interfaces de columnas de
 * `@agk/core` no declaran indice, y TypeScript no las considera asignables a
 * un Record aunque cada campo encaje. Lo que hace falta de ellas son sus
 * claves y sus valores, y eso `Object.entries` lo saca de cualquier objeto.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL UPDATE ESCRIBE SOLO LO QUE CAMBIO. No es una optimizacion.
 *
 * El motor de sync manda en su PATCH las columnas que TOCO el UPDATE, no las
 * que traen un valor distinto. Escribirlas todas hacia que corregirle una
 * tilde al nombre subiera tambien el precio y la foto — y si otra PC acababa
 * de cambiar el precio, lo pisaba con el que esta tenia en memoria desde que
 * abrio el formulario.
 *
 * Con el diff, dos personas editando campos distintos del mismo producto no se
 * chocan. Es la misma razon por la que "se acabó" es su propia operacion de
 * una sola columna, aplicada al formulario entero.
 * ────────────────────────────────────────────────────────────────────────────
 */
async function guardar(
  tx: Transaccion,
  tabla: string,
  id: string,
  columnas: object
): Promise<void> {
  const nombres = Object.keys(columnas);
  const valores = Object.values(columnas);

  const antes = await filaActual(tx, tabla, id, nombres);

  if (antes === null) {
    const huecos = nombres.map(() => '?').join(', ');
    await tx.execute(
      `INSERT INTO ${tabla} (id, ${nombres.join(', ')}) VALUES (?, ${huecos})`,
      [id, ...valores]
    );
    return;
  }

  const cambiadas = nombres.filter((c, i) => !esLoMismo(antes[c], valores[i]));
  // Guardar sin haber cambiado nada no escribe: sin esto, abrir un producto y
  // cerrarlo con "Guardar" mandaria una operacion a la cola por las dudas.
  if (cambiadas.length === 0) return;

  const asignaciones = cambiadas.map((c) => `${c} = ?`).join(', ');
  await tx.execute(`UPDATE ${tabla} SET ${asignaciones} WHERE id = ?`, [
    ...cambiadas.map((c) => valores[nombres.indexOf(c)]),
    id
  ]);
}

/**
 * Si dos valores de una columna son el mismo.
 *
 * `==` con dos iguales y `null`/`undefined` tratados igual: la replica devuelve
 * `null` en una columna vacia y el dominio manda `null`, pero un booleano puede
 * volver como 1 y salir como 1 — comparados con `===` serian distintos si uno
 * llegara como texto. Sin esta indulgencia, cada guardado mandaria columnas que
 * no cambiaron.
 */
function esLoMismo(enLaBase: unknown, aEscribir: unknown): boolean {
  if (enLaBase == null && aEscribir == null) return true;
  if (enLaBase == null || aEscribir == null) return false;
  return String(enLaBase) === String(aEscribir);
}

/* ==========================================================================
   APLICAR.
   ========================================================================== */

/**
 * Escribe una operacion del catalogo.
 *
 * `ahora` se pasa desde afuera para que sea la hora CORREGIDA con el offset del
 * reloj (README 5.5): en una PC con la hora corrida, un `deleted_at` puesto con
 * su propio reloj puede quedar en el futuro o en el dia de negocio equivocado.
 */
export async function aplicar(
  db: BaseEscribible,
  escritura: Escritura,
  ahora: string = new Date().toISOString()
): Promise<ResultadoEscritura> {
  switch (escritura.nombre) {
    case 'guardarCategoria':
      return guardarCategoria(db, escritura.categoria);
    case 'guardarProducto':
      return guardarProducto(db, escritura.producto);
    case 'disponibilidad':
      return marcarDisponible(db, escritura.id, escritura.disponible);
    case 'eliminarProducto':
      return apagar(db, 'products', escritura.id, ahora);
    case 'restaurarProducto':
      return revivir(db, 'products', escritura.id);
    case 'eliminarCategoria':
      return eliminarCategoria(db, escritura.id, ahora);
    case 'restaurarCategoria':
      return revivir(db, 'categories', escritura.id);
  }
}

async function guardarCategoria(db: BaseEscribible, c: Categoria): Promise<ResultadoEscritura> {
  // `deleted_at` NO esta en las columnas que se escriben, y es a proposito:
  // guardar una categoria no la borra ni la restaura. El borrado tiene su
  // propia operacion, con su propio boton y su propia confirmacion.
  await db.writeTransaction(async (tx) => {
    await guardar(tx, 'categories', c.id, columnasDeCategoria(c));
  });
  return { ok: true };
}

async function guardarProducto(db: BaseEscribible, p: Producto): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    // La categoria tiene que existir y no estar borrada. Postgres lo frena con
    // la clave foranea, pero recien al SUBIR —o sea, en el buzon, horas
    // despues—. Aca se puede decir que paso mientras la persona mira la
    // pantalla.
    const categoria = await tx.getAll<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM categories WHERE id = ?',
      [p.categoriaId]
    );
    if (categoria.length === 0) {
      return { ok: false as const, motivo: 'Esa categoría ya no existe.' };
    }
    if (categoria[0]?.deleted_at != null) {
      return { ok: false as const, motivo: 'Esa categoría está borrada.' };
    }

    await guardar(tx, 'products', p.id, columnasDeProducto(p));
    return { ok: true as const };
  });
}

/**
 * El interruptor de "se acabo".
 *
 * Es su propia operacion y no un `guardarProducto` con un campo cambiado
 * porque es lo que mas se usa —varias veces por dia, desde la lista, sin abrir
 * ningun formulario— y porque asi no puede pisar un precio que otra PC acaba
 * de cambiar: el UPDATE toca una sola columna.
 */
async function marcarDisponible(
  db: BaseEscribible,
  id: string,
  disponible: boolean
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute('UPDATE products SET is_available = ? WHERE id = ?', [
      disponible ? 1 : 0,
      id
    ]);
  });
  return { ok: true };
}

/** Borrado suave: las dos columnas en el mismo UPDATE. */
async function apagar(
  db: BaseEscribible,
  tabla: string,
  id: string,
  ahora: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE ${tabla} SET is_active = 0, deleted_at = ? WHERE id = ?`, [ahora, id]);
  });
  return { ok: true };
}

async function revivir(
  db: BaseEscribible,
  tabla: string,
  id: string
): Promise<ResultadoEscritura> {
  await db.writeTransaction(async (tx) => {
    await tx.execute(`UPDATE ${tabla} SET is_active = 1, deleted_at = NULL WHERE id = ?`, [id]);
  });
  return { ok: true };
}

/**
 * Borrar una categoria con productos vivos adentro NO se permite.
 *
 * No es una regla de cortesia. La clave foranea de Postgres es `ON DELETE
 * RESTRICT`, pero esto es un borrado SUAVE y a Postgres le da igual: la
 * categoria quedaria marcada y sus productos apuntando a algo que ninguna
 * pantalla muestra. Al tomar orden desaparecerian sin que nadie los haya
 * tocado, y el dueño buscaria los productos, no la categoria.
 *
 * Lo que se ofrece en su lugar es borrar los productos primero, que es una
 * decision que la persona toma viendo cuantos son.
 */
async function eliminarCategoria(
  db: BaseEscribible,
  id: string,
  ahora: string
): Promise<ResultadoEscritura> {
  return db.writeTransaction(async (tx) => {
    const vivos = await tx.getAll<{ id: string }>(
      'SELECT id FROM products WHERE category_id = ? AND deleted_at IS NULL',
      [id]
    );
    if (vivos.length > 0) {
      return {
        ok: false as const,
        motivo:
          vivos.length === 1
            ? 'Esa categoría todavía tiene 1 producto. Borralo primero.'
            : `Esa categoría todavía tiene ${String(vivos.length)} productos. Borralos primero.`
      };
    }

    await tx.execute('UPDATE categories SET is_active = 0, deleted_at = ? WHERE id = ?', [
      ahora,
      id
    ]);
    return { ok: true as const };
  });
}
