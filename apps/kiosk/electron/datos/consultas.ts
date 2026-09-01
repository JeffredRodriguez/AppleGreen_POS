/**
 * LO QUE EL RENDERER PUEDE PREGUNTARLE A LA REPLICA.
 *
 * Esta es la capa que el README 5.2 dejo escrita en F0 y que nadie habia
 * necesitado hasta ahora:
 *
 * > hay que escribir una capa reactiva sobre IPC —consulta + suscripcion a
 * > cambios— en vez de recibirla hecha. Dos o tres dias de trabajo, una sola
 * > vez, en F0.
 *
 * Llego en F3 porque F3 es la primera pantalla con DATOS. Hasta aca el puente
 * llevaba una version, un reloj y un informe; el catalogo es lo primero que
 * tiene que verse, cambiar solo cuando el motor de sync baja algo, y seguir
 * ahi sin internet.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL RENDERER NO MANDA SQL. MANDA UN NOMBRE.
 *
 * Es la decision central de este archivo y no es comodidad: en la replica
 * tambien viven los `pin_hash` de los empleados (appSchema.ts lo dice con
 * todas las letras), y el renderer es el UNICO proceso que carga codigo de la
 * red. Un puente que aceptara SQL le daria a ese proceso un `SELECT pin_hash
 * FROM employees` — y a cualquier cosa que algun dia se ejecute adentro de el.
 *
 * Con una lista cerrada, lo que se puede leer es exactamente lo que esta
 * escrito aca abajo. La superficie crece cuando alguien la agranda a
 * proposito, no por lo que se le ocurra pedir a una pantalla.
 *
 * Es la misma regla del preload —"superficie minima a proposito"— aplicada a
 * los datos en vez de a las funciones.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Y LAS CONSULTAS NO FILTRAN LO BORRADO. `deleted_at` baja hasta la replica
 * para que el borrado se propague, y la pantalla de administracion necesita
 * verlo para poder restaurarlo. El filtro del menu vive en `estaEnElMenu`, en
 * `@agk/core` — un solo lugar, con nombre, probado.
 */
import { filaDeCategoriaSchema, filaDeProductoSchema } from '@agk/core';
import type { ZodType } from 'zod';

export interface Consulta {
  /** El SQL, escrito aca y en ningun otro lado. */
  sql: string;
  /** Con que se valida CADA fila que sale de SQLite (README 11). */
  fila: ZodType<unknown>;
}

/**
 * Las columnas se nombran una por una en vez de `select *`.
 *
 * No es estilo: `select *` sobre la replica traeria cualquier columna que
 * alguien agregue despues, incluida una que no deberia cruzar el IPC. La lista
 * explicita es la que hace que agregar una columna sensible sea una decision y
 * no un descuido.
 */
export const CONSULTAS = {
  categorias: {
    sql:
      'SELECT id, name, sort_order, is_active, deleted_at FROM categories ' +
      'ORDER BY sort_order, name',
    fila: filaDeCategoriaSchema
  },

  productos: {
    sql:
      'SELECT id, category_id, name, price, image_url, is_available, is_active, deleted_at ' +
      'FROM products ORDER BY name',
    fila: filaDeProductoSchema
  }
} as const satisfies Record<string, Consulta>;

export type NombreDeConsulta = keyof typeof CONSULTAS;

export function esConsultaConocida(nombre: unknown): nombre is NombreDeConsulta {
  return typeof nombre === 'string' && Object.hasOwn(CONSULTAS, nombre);
}

/**
 * Valida las filas que salieron de SQLite y devuelve el dominio.
 *
 * UNA FILA ROTA NO TUMBA LA LISTA. Se descarta con su motivo en el log y las
 * demas siguen. Un producto con una columna rara no puede dejar la pantalla de
 * catalogo en blanco: sin catalogo no se vende, y el negocio no puede parar
 * porque una fila vino mal.
 *
 * Es la misma decision que `filaDeProductoSchema` toma con una ruta de foto
 * con forma extraña —tratarla como "sin foto"— llevada una capa mas arriba.
 */
export function leerFilas(
  consulta: Consulta,
  filas: readonly unknown[],
  avisar: (motivo: string) => void = () => undefined
): unknown[] {
  const buenas: unknown[] = [];
  for (const cruda of filas) {
    const leida = consulta.fila.safeParse(cruda);
    if (leida.success) buenas.push(leida.data);
    else avisar(leida.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }
  return buenas;
}
