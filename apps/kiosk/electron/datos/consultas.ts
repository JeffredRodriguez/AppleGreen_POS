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
import {
  businessDaySchema,
  filaDeCategoriaSchema,
  filaDeGrupoSchema,
  filaDeOrdenSchema,
  filaDeProductoSchema,
  filaDeTicketSchema,
  filaDeVarianteSchema,
  idSchema
} from '@agk/core';
import type { ZodType } from 'zod';

export interface Consulta {
  /** El SQL, escrito aca y en ningun otro lado. */
  sql: string;
  /** Con que se valida CADA fila que sale de SQLite (README 11). */
  fila: ZodType<unknown>;
  /**
   * Con que se valida lo que la pantalla manda para los `?` del SQL.
   *
   * Sin esto la consulta no lleva ninguno, y mandar parametros a una que no los
   * espera es un rechazo. Una funcion y no un schema de arreglo: lo que hace
   * falta es "estos N valores, cada uno de este tipo", y un `z.tuple` en la
   * posicion de un `ZodType<unknown[]>` pelea con la varianza de TypeScript por
   * nada.
   */
  parametros?: (crudos: unknown) => unknown[] | null;
}

/**
 * PARAMETROS: LA MISMA REGLA QUE LOS NOMBRES.
 *
 * El renderer no manda SQL, pero SI manda valores que terminan adentro de uno.
 * Van por `?` —nunca interpolados— y ademas validados de a uno: un `business_day`
 * es `YYYY-MM-DD` y un id es un uuid, y lo que no lo sea no llega a la base.
 *
 * `null` y no una excepcion: quien llama tiene que poder contestar
 * "parametros-invalidos" por el mismo camino que "consulta-desconocida".
 */
const conForma =
  (...esquemas: ZodType<unknown>[]) =>
  (crudos: unknown): unknown[] | null => {
    if (!Array.isArray(crudos) || crudos.length !== esquemas.length) return null;
    const buenos: unknown[] = [];
    for (const [i, esquema] of esquemas.entries()) {
      const leido = esquema.safeParse(crudos[i]);
      if (!leido.success) return null;
      buenos.push(leido.data);
    }
    return buenos;
  };

/**
 * Los parametros de una consulta, o `null` si no sirven. Una consulta sin
 * `parametros` solo acepta la lista vacia.
 */
export function leerParametros(consulta: Consulta, crudos: unknown): unknown[] | null {
  if (consulta.parametros === undefined) {
    return crudos === undefined || (Array.isArray(crudos) && crudos.length === 0) ? [] : null;
  }
  return consulta.parametros(crudos);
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
  },

  /*
   * LAS VARIANTES BAJAN ENTERAS, sin filtrar por producto.
   *
   * Son unas pocas decenas de filas para todo el negocio —un producto tiene
   * uno o dos grupos y tres o cuatro variantes cada uno—, y traerlas todas de
   * una vez evita una suscripcion por producto en el mostrador: ahi se toca un
   * producto distinto cada pocos segundos, y abrir y cerrar una suscripcion en
   * cada toque es mucho mas caro que tener la lista completa en memoria.
   *
   * `min` y `max` van entre comillas dobles: en SQLite tambien son nombres de
   * funcion de agregacion.
   */
  gruposDeVariantes: {
    sql:
      'SELECT id, product_id, name, "min", "max", deleted_at FROM variant_groups ' +
      'ORDER BY name',
    fila: filaDeGrupoSchema
  },

  variantes: {
    sql:
      'SELECT id, group_id, name, price_delta, deleted_at FROM variants ' +
      'ORDER BY price_delta, name',
    fila: filaDeVarianteSchema
  },

  /*
   * EL TABLERO DEL DIA, Y POR QUE LLEVA PARAMETRO.
   *
   * Sin el `where` habria que traer TODAS las ordenes que existen —tres años
   * son cien mil— para pintar las treinta de hoy. El dia de negocio no se puede
   * calcular en el SQL: sale del reloj CORREGIDO y del corte de las 5 am
   * (README 5.5), y eso lo sabe el proceso principal, no SQLite.
   *
   * Lo mas nuevo primero: en el mostrador se mira la ultima.
   */
  ordenesDelDia: {
    sql:
      'SELECT id, device_id, seq, order_type, status, customer_name, total, created_at, ' +
      'cancel_reason FROM orders WHERE business_day = ? ORDER BY created_at DESC',
    fila: filaDeOrdenSchema,
    parametros: conForma(businessDaySchema)
  },

  /*
   * QUE LLEVABA UNA ORDEN. El `ticket_document` ya trae los nombres y los
   * montos como se vendieron, asi que no hace falta ninguna union con el
   * catalogo — que ademas daria los nombres de HOY (README 5.7).
   */
  ticketDeLaOrden: {
    sql: 'SELECT id, ticket_document FROM orders WHERE id = ?',
    fila: filaDeTicketSchema,
    parametros: conForma(idSchema)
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
