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
  filaDeCuentaSchema,
  filaDeDescuentoSchema,
  filaDeDiaSchema,
  filaDelHistorialSchema,
  filaDeEmpleadoSchema,
  filaDeRecordatorioSchema,
  filaDeEmpleadoVendedorSchema,
  filaDeGrupoSchema,
  filaDeMovimientoSchema,
  filaDeOrdenSchema,
  filaDePagoSchema,
  filaDeProductoSchema,
  filaDeProductoVendidoSchema,
  filaDePromocionSchema,
  filaDeRondaSchema,
  filaDeSumaSchema,
  filaDeTicketSchema,
  filaDeTurnoSchema,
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
/**
 * LAS TRECE COLUMNAS DE UN TURNO, escritas una vez.
 *
 * Se repiten en dos consultas y la lista tiene que ser la MISMA: `filaDeTurnoSchema`
 * las exige todas, y una que falte en una de las dos deja esa pantalla sin turno
 * con un error de validacion en la consola y nada en la pantalla.
 */
const COLUMNAS_DEL_TURNO =
  'id, opened_at, opened_by, opening_amount, opening_breakdown, closed_at, closed_by, ' +
  'counted_amount, expected_amount, closing_breakdown, cash_sales, movements_total, ' +
  'difference ';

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
  /*
   * EL TABLERO DEL DIA.
   *
   * Trae dos cosas que no son de la orden sino de su CUENTA, y las dos existen
   * por el mismo agujero: una cuenta son varias ordenes (README 5.24), caen
   * repartidas entre las columnas, y al cobrarla quedan rondas ya pagadas
   * esperando en Pendiente sin nada que las distinga de las que no se cobraron.
   * Es la fila que se olvida — el cliente pago, se fue, y su comida sigue ahi.
   *
   *   `cuenta_id`  `coalesce(tab_id, id)`, o sea su propio id cuando no cuelga
   *                de ninguna. Nunca nulo: con nulos habria que preguntarse en
   *                cada comparacion si dos nulos son la misma cuenta.
   *
   *   `pagado`     la suma de sus pagos. Una orden normal nace pagada entera;
   *                una ronda de cuenta abierta nace en cero.
   *
   * El `LEFT JOIN` + `GROUP BY` es el mismo de `cuentasAbiertas`, y por lo
   * mismo: sin el `left`, una orden sin pagos —toda ronda de cuenta— se caeria
   * de la lista y el tablero no la mostraria nunca.
   */
  ordenesDelDia: {
    sql:
      'SELECT o.id, o.device_id, o.seq, o.order_type, o.status, o.customer_name, o.total, ' +
      'o.created_at, o.cancel_reason, coalesce(o.tab_id, o.id) AS cuenta_id, ' +
      'coalesce(sum(p.amount), 0) AS pagado ' +
      'FROM orders o LEFT JOIN order_payments p ON p.order_id = o.id ' +
      'WHERE o.business_day = ? GROUP BY o.id ORDER BY o.created_at DESC',
    fila: filaDeOrdenSchema,
    parametros: conForma(businessDaySchema)
  },

  /*
   * LAS CUENTAS ABIERTAS: las ordenes a las que todavia les falta plata.
   *
   * SIN FILTRO DE DIA, y es la unica consulta de ordenes que no lo lleva. El
   * tablero mira el dia de negocio porque una orden de ayer ya no se prepara;
   * una cuenta de ayer SI se cobra —el cliente vuelve— y esconderla al cambiar
   * el dia seria perder la plata de vista justo cuando hay que ir a buscarla.
   *
   * Las anuladas quedan fuera: una orden anulada no se cobra (README 5.12), y
   * como nunca tuvo pagos entraria en esta lista para siempre.
   *
   * `having` y no `where`: la condicion es sobre la SUMA, que no existe hasta
   * despues de agrupar.
   *
   * Lo mas VIEJO primero, al reves que el tablero: acá lo que urge es la
   * cuenta que lleva mas rato sin cobrarse.
   *
   * ------------------------------------------------------------------------
   * SALE UNA FILA POR RONDA, NO POR CUENTA.
   *
   * Una cuenta son varias ordenes: agregarle algo a una cuenta abierta es una
   * orden NUEVA que apunta a la primera, porque una orden escrita no se retoca
   * (README 5.1 y 5.24). `coalesce(o.tab_id, o.id)` es la identidad de la
   * cuenta — nula en la primera, que ES la cuenta.
   *
   * Y se juntan AFUERA, en `agruparLasCuentas`. Agrupando en el SQL se perderia
   * el detalle de cada ronda, que hace falta para dos cosas concretas: anular
   * una ronda sola, y repartir el cobro entre ellas —`settle_order` cobra UNA
   * orden, exacta—. Con la agrupacion en una funcion pura estan las dos, y se
   * prueba con un `expect`.
   * ------------------------------------------------------------------------
   */
  cuentasAbiertas: {
    sql:
      'SELECT o.id, coalesce(o.tab_id, o.id) AS cuenta_id, o.device_id, o.seq, ' +
      'o.order_type, o.customer_name, o.total, ' +
      'o.created_at, coalesce(sum(p.amount), 0) AS pagado ' +
      'FROM orders o LEFT JOIN order_payments p ON p.order_id = o.id ' +
      "WHERE o.status <> 'cancelled' " +
      'GROUP BY o.id HAVING coalesce(sum(p.amount), 0) < o.total ' +
      'ORDER BY o.created_at',
    fila: filaDeRondaSchema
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
  },

  /*
   * POR DONDE PASO UNA ORDEN. El historial de auditoria, una orden por vez.
   *
   * DE A UNA Y NO TODAS: es informacion que sirve cuando algo salio mal, no
   * mientras todo va bien. Traer el recorrido de las treinta ordenes del dia
   * para pintar cinco columnas serian cientos de filas por el IPC cada vez que
   * alguien mueve una tarjeta, para mostrar algo que casi nadie abre.
   *
   * Y SALE EL ID, NO EL NOMBRE. Un `join` con `employees` habria sido mas
   * corto y es justo lo que no se hace: esa tabla tiene `pin_hash`, y hay un
   * test que exige que la unica consulta que la toque sea la de empleados —
   * para que el `join` comodo no sea el camino por el que un dia entra un
   * `select *`. El nombre lo pone la pantalla, con la lista que ya tiene.
   *
   * En orden de cuando paso, no al reves: un recorrido se lee del principio.
   */
  historialDeLaOrden: {
    sql:
      'SELECT id, status, changed_at, changed_by FROM order_status_history ' +
      'WHERE order_id = ? ORDER BY changed_at',
    fila: filaDelHistorialSchema,
    parametros: conForma(idSchema)
  },

  /* ------------------------------------------------------------------------
     LOS REPORTES.

     Cinco agregaciones, y las cinco las hace SQLite. Traer las ordenes del mes
     para sumarlas en JavaScript serian miles de filas por el IPC cada vez que
     alguien mueve el rango — y la suma la haria el proceso que ademas tiene que
     dibujar.

     TODAS RECORTAN POR `business_day`, nunca por `created_at`. Es la regla del
     README 5.5 llevada a su consecuencia: una venta de las 00:30 del miercoles
     pertenece al martes, y un reporte que la ponga en el miercoles no cuadra
     con el arqueo del turno que la cobro.

     `BETWEEN` sobre texto funciona porque 'YYYY-MM-DD' ordena igual como texto
     que como fecha. Es la misma propiedad por la que el dia de negocio se
     guarda asi.
     ------------------------------------------------------------------------ */

  /*
   * LAS ANULADAS SE CUENTAN APARTE, NO SE FILTRAN.
   *
   * Una orden anulada no es una venta (README 5.12), asi que no entra en
   * `total` ni en `ordenes`. Pero saber CUANTAS hubo es justo lo que el dueño
   * necesita para preguntarse por que: un dia con seis anulaciones no se ve en
   * ningun otro numero de la pantalla.
   *
   * Y LO MISMO CON LAS CUENTAS SIN COBRAR, por una razon todavia mas fea.
   *
   * `total` suma lo VENDIDO y `pagosPorMetodo` suma lo COBRADO. Mientras toda
   * orden nacia pagada los dos daban igual; con las cuentas abiertas dejan de
   * dar igual, y la diferencia se lee exactamente igual que plata faltante. La
   * columna `cuentas` es lo que hace que el reporte explique su propia resta
   * en vez de dejarsela a alguien que se acuerde.
   */
  ventasPorDia: {
    sql:
      'SELECT business_day AS dia, ' +
      "sum(CASE WHEN status = 'cancelled' THEN 0 ELSE 1 END) AS ordenes, " +
      "sum(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS anuladas, " +
      "coalesce(sum(CASE WHEN status = 'cancelled' THEN 0 ELSE total END), 0) AS total, " +
      "coalesce(sum(CASE WHEN status = 'cancelled' THEN 0 ELSE discount_total END), 0) " +
      'AS descuentos, ' +
      // Lo que le falta a cada orden para estar saldada. Es `esta_saldada()`
      // del servidor dicho en SQLite: los pagos contra el total, sin columna
      // que se pueda quedar vieja.
      "coalesce(sum(CASE WHEN status = 'cancelled' THEN 0 ELSE " +
      'total - coalesce((SELECT sum(amount) FROM order_payments ' +
      'WHERE order_id = orders.id), 0) END), 0) AS cuentas ' +
      'FROM orders WHERE business_day BETWEEN ? AND ? ' +
      'GROUP BY business_day ORDER BY business_day',
    fila: filaDeDiaSchema,
    parametros: conForma(businessDaySchema, businessDaySchema)
  },

  /*
   * COMO PAGARON. Y acá las anuladas SI entran en el total, a proposito.
   *
   * Lo que se VENDIO no las cuenta; lo que se COBRO si, porque la plata entro
   * de verdad al cajon — y lo que la saca es el movimiento `payout` de la
   * anulacion, que vive en la caja (README 5.12).
   *
   * Por eso viaja tambien cuanto de ese total es de ordenes anuladas: es el
   * unico par de numeros con el que el reporte y el arqueo del mismo dia se
   * pueden comparar sin que nadie tenga que explicar la diferencia. Ese es,
   * textual, el criterio de salida de F5.
   */
  pagosPorMetodo: {
    sql:
      'SELECT p.method AS metodo, coalesce(sum(p.amount), 0) AS total, ' +
      "coalesce(sum(CASE WHEN o.status = 'cancelled' THEN p.amount ELSE 0 END), 0) AS anulado, " +
      'count(*) AS cuantos ' +
      'FROM order_payments p JOIN orders o ON o.id = p.order_id ' +
      'WHERE o.business_day BETWEEN ? AND ? GROUP BY p.method ORDER BY sum(p.amount) DESC',
    fila: filaDePagoSchema,
    parametros: conForma(businessDaySchema, businessDaySchema)
  },

  /*
   * LO QUE MAS SE VENDIO, con el nombre de HOY y no el congelado.
   *
   * Es al reves que el ticket (README 5.7) y las dos son correctas porque
   * contestan preguntas distintas: el ticket dice QUE SE VENDIO ese dia, el
   * reporte agrupa por PRODUCTO. Con el nombre congelado, "Café con leche" y
   * "Cafe con leche" serian dos renglones del top que nadie puede sumar.
   *
   * El `LEFT JOIN` y no un `JOIN`: un producto borrado del catalogo sigue
   * habiendose vendido, y perder su renglon haria que la suma del top no
   * llegue nunca al total de arriba.
   */
  productosVendidos: {
    sql:
      "SELECT i.product_id AS id, coalesce(pr.name, 'Un producto que ya no está') AS nombre, " +
      'sum(i.qty) AS cantidad, coalesce(sum(i.line_total), 0) AS total ' +
      'FROM order_items i JOIN orders o ON o.id = i.order_id ' +
      'LEFT JOIN products pr ON pr.id = i.product_id ' +
      "WHERE o.business_day BETWEEN ? AND ? AND o.status != 'cancelled' " +
      'GROUP BY i.product_id, pr.name ORDER BY sum(i.line_total) DESC LIMIT 20',
    fila: filaDeProductoVendidoSchema,
    parametros: conForma(businessDaySchema, businessDaySchema)
  },

  /*
   * QUIEN COBRO. Solo el id: el nombre lo resuelve la pantalla con la consulta
   * de empleados, que es la unica que toca esa tabla — al lado de `name` vive
   * `pin_hash`, y una consulta mas que la lea es una superficie mas.
   */
  ventasPorEmpleado: {
    sql:
      'SELECT employee_id AS id, count(*) AS ordenes, coalesce(sum(total), 0) AS total ' +
      "FROM orders WHERE business_day BETWEEN ? AND ? AND status != 'cancelled' " +
      'GROUP BY employee_id ORDER BY sum(total) DESC',
    fila: filaDeEmpleadoVendedorSchema,
    parametros: conForma(businessDaySchema, businessDaySchema)
  },

  /*
   * LO QUE SE REGALO, por motivo.
   *
   * Es la pregunta que el motivo tipificado existe para contestar (README
   * 5.16): "¿cuanto regale en 2x1 este mes?". Con texto libre en `reason`, "se
   * equivoco" y "error" serian dos renglones distintos y no habria respuesta.
   */
  descuentosPorMotivo: {
    sql:
      'SELECT d.reason AS motivo, coalesce(sum(d.amount), 0) AS total, count(*) AS cuantos ' +
      'FROM order_discounts d JOIN orders o ON o.id = d.order_id ' +
      "WHERE o.business_day BETWEEN ? AND ? AND o.status != 'cancelled' " +
      'GROUP BY d.reason ORDER BY sum(d.amount) DESC',
    fila: filaDeDescuentoSchema,
    parametros: conForma(businessDaySchema, businessDaySchema)
  },

  /*
   * LAS PROMOCIONES, ENTERAS Y SIN FILTRAR POR VIGENCIA.
   *
   * El `where` tendria que ser "activa Y dentro de fechas Y del dia correcto Y
   * en la franja", y eso es la funcion `estaVigente` de `@agk/core` escrita otra
   * vez en SQL — con la zona horaria del negocio, que SQLite no conoce. Dos
   * definiciones de lo mismo, y la de acá se desincronizaria en silencio.
   *
   * Son unas pocas filas para todo el negocio. Bajan todas y decide el
   * evaluador, que es donde esa regla ya vive y esta probada.
   */
  promociones: {
    sql:
      'SELECT id, name, active, starts_at, ends_at, days_of_week, start_time, end_time, ' +
      'priority, stackable, rule FROM promotions ORDER BY priority, id',
    fila: filaDePromocionSchema
  },

  /* ------------------------------------------------------------------------
     LA CAJA (README 5.6).
     ------------------------------------------------------------------------ */

  /*
   * EL TURNO ABIERTO, QUE ES UNO O NINGUNO.
   *
   * No hace falta `LIMIT 1` para que sea correcto —el indice unico parcial
   * `cash_shifts_un_solo_turno_abierto` lo garantiza del lado del servidor—
   * pero se pone igual: la replica local no tiene ese indice, y si alguna vez
   * bajaran dos filas abiertas, la pantalla tiene que mostrar UNA caja y no
   * dos. Que las dos existan es un problema del buzon, no de esta pantalla.
   */
  turnoAbierto: {
    sql:
      'SELECT ' +
      COLUMNAS_DEL_TURNO +
      'FROM cash_shifts WHERE closed_at IS NULL ORDER BY opened_at DESC LIMIT 1',
    fila: filaDeTurnoSchema
  },

  /** Los ultimos cierres, para poder mirar el de ayer sin abrir Reportes. */
  turnosCerrados: {
    sql:
      'SELECT ' +
      COLUMNAS_DEL_TURNO +
      'FROM cash_shifts WHERE closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 30',
    fila: filaDeTurnoSchema
  },

  /*
   * Lo mas nuevo primero, igual que el tablero: lo que se revisa es lo ultimo
   * que se anoto, no lo primero de la mañana.
   */
  movimientosDelTurno: {
    sql:
      'SELECT id, shift_id, kind, amount, reason, order_id, created_at FROM cash_movements ' +
      'WHERE shift_id = ? ORDER BY created_at DESC',
    fila: filaDeMovimientoSchema,
    parametros: conForma(idSchema)
  },

  /*
   * LAS VENTAS EN EFECTIVO DEL TURNO, Y EL `OR` QUE PARECE DE MAS.
   *
   * El servidor las cuenta con `o.shift_id = v_id`, a secas. Aca hace falta
   * ademas las HUERFANAS del dia, y la razon es que la adopcion pasa del otro
   * lado: `open_shift` adjudica las ordenes sin turno del mismo dia de negocio
   * (README 5.6), y esa asignacion tarda en volver a bajar a la replica —o no
   * baja nunca, si la PC esta sin internet—.
   *
   * Sin el `OR`, una venta cobrada antes de abrir la caja no aparece en el
   * numero que la pantalla muestra, la persona cuenta el cajon, le sobra plata
   * que no puede explicar, y termina anotando una diferencia falsa.
   *
   * Con el `OR`, este numero es exactamente el que va a calcular `close_shift`:
   * las huerfanas del dia son las mismas que el servidor adopto al abrir.
   *
   * NO SE FILTRA POR ESTADO: las anuladas cuentan. Su plata entro al cajon y lo
   * que la saca es el movimiento `payout` de la anulacion (README 5.12).
   */
  efectivoDelTurno: {
    sql:
      "SELECT coalesce(sum(p.amount), 0) AS total FROM order_payments p " +
      'JOIN orders o ON o.id = p.order_id ' +
      "WHERE p.method = 'cash' " +
      'AND (o.shift_id = ? OR (o.shift_id IS NULL AND o.business_day = ?))',
    fila: filaDeSumaSchema,
    parametros: conForma(idSchema, businessDaySchema)
  },

  /*
   * CUANTAS ORDENES DEL DIA NO TIENEN TURNO.
   *
   * Es el aviso persistente del README 5.6: se puede cobrar con la caja
   * cerrada —bloquear la venta por un tramite interno es como un POS pierde
   * una venta con la fila esperando— y la app lo dice hasta que alguien abra.
   */
  /*
   * LOS EMPLEADOS, SIN SUS HASHES.
   *
   * Es la unica consulta que toca esta tabla y nombra sus columnas una por una
   * porque al lado de `name` vive `pin_hash` (appSchema.ts lo dice: baja a la
   * PC a proposito, para que haya login sin red). Un `select *` acá pondria los
   * hashes en el proceso que carga codigo de la red.
   *
   * Existe desde F5 y por una razon del README 5.8: **el control no es el
   * permiso, es el rastro** —`opened_by`, `closed_by`, `cancelled_by`—. Un
   * rastro que ninguna pantalla puede leer no es un rastro, es una columna.
   */
  empleados: {
    sql: 'SELECT id, name, role, is_active, deleted_at FROM employees ORDER BY name',
    fila: filaDeEmpleadoSchema
  },

  huerfanasDelDia: {
    sql:
      'SELECT count(*) AS cuantas FROM orders WHERE shift_id IS NULL AND business_day = ?',
    fila: filaDeCuentaSchema,
    parametros: conForma(businessDaySchema)
  },

  /*
   * LOS RECORDATORIOS, SIN FILTRAR POR FECHA.
   *
   * Un `WHERE due_at > ...` tendria que compararse contra "ahora", y ahora
   * cambia sin que ninguna fila cambie: la suscripcion no volveria a emitir y
   * un recordatorio se caeria de la lista solo, sin ningun evento que lo
   * explique. Es el mismo motivo por el que las promociones bajan enteras y
   * decide `estaVigente`.
   *
   * Los marcados como hechos SI bajan: la pantalla los muestra aparte, y es lo
   * que hace que "ya lo pagué" se pueda comprobar en vez de recordar.
   *
   * Y LOS ELIMINADOS TAMBIEN, como en todo el proyecto: el filtro vive en
   * `armarLaLista` y no acá (lo cuida el test "ninguna consulta esconde lo
   * borrado"). La primera version tenia un `WHERE deleted_at IS NULL` y el
   * guardia la freno — con razon: una fila escondida en el SQL no la puede
   * traer de vuelta ninguna pantalla.
   *
   * Del mas proximo al mas lejano, que es el orden en que se atienden.
   */
  recordatorios: {
    sql:
      'SELECT id, title, due_at, notified, done_at, created_by, deleted_at FROM reminders ' +
      'ORDER BY due_at',
    fila: filaDeRecordatorioSchema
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
