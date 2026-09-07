/**
 * EL TABLERO DE ÓRDENES: lo que se lee, y lo que se cambia.
 *
 * Dos cosas distintas viven aca porque son las dos mitades de la misma
 * pantalla:
 *
 *   `filaDeOrdenSchema`         de la replica al dominio: lo que se mira
 *   `cambioDeEstadoPayloadSchema`  lo que viaja al RPC `change_order_status`
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL TABLERO NO LEE LAS LINEAS DE LA ORDEN.
 *
 * Lo que necesita es el numero, la hora, el estado y el total — lo que se
 * grita en el mostrador y lo que decide a quien atender primero. Traer las
 * lineas de cada orden del dia seria una consulta que crece con el dia entero
 * para pintar una lista que cabe en una pantalla.
 *
 * Cuando hace falta ver QUE lleva una orden, lo que se abre es su
 * `ticket_document`: ya esta resuelto, ya tiene los nombres y los montos como
 * se vendieron, y es una sola fila (README 5.7).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { numeroVisible } from '../ids.js';
import {
  idSchema,
  instanteSchema,
  orderStatusSchema,
  orderTypeSchema
} from './vocabulary.js';
import type { OrderType } from './vocabulary.js';
import type { OrderStatus } from '../transitions.js';

export interface OrdenDelTablero {
  id: string;
  /** `K1-042`, ya armado: no hay columna `number` (README 7). */
  numero: string;
  tipo: OrderType;
  estado: OrderStatus;
  cliente: string | null;
  total: number;
  /** ISO-8601 con Z. La edad se calcula contra el reloj de quien mira. */
  creadaEn: string;
  /** Por que se anulo, si se anulo. */
  motivoDeAnulacion: string | null;
  /**
   * LA CUENTA A LA QUE PERTENECE: `coalesce(tab_id, id)`, o sea su propio id
   * cuando no cuelga de ninguna (README 5.24).
   *
   * Nunca es nulo, y eso es a proposito: con nulos habria que preguntarse en
   * cada comparacion si dos nulos son la misma cuenta o dos cuentas distintas.
   * Con el propio id, una orden suelta es una cuenta de una sola ronda y la
   * comparacion es siempre la misma.
   */
  cuenta: string;
  /**
   * CUANTO SE COBRO YA. Una orden normal nace pagada entera; una ronda de
   * cuenta abierta nace en cero. Es lo que deja ver en el tablero la fila que
   * mas se olvida: la que ya se cobro y todavia no se entrego.
   */
  pagado: number;
}

export const filaDeOrdenSchema = z
  .object({
    id: idSchema,
    device_id: z.string(),
    seq: z.number().int(),
    order_type: orderTypeSchema,
    status: orderStatusSchema,
    customer_name: z.string().nullable(),
    total: z.number().int(),
    created_at: z.string(),
    cancel_reason: z.string().nullable(),
    cuenta_id: idSchema,
    pagado: z.number().int()
  })
  .transform(
    (f): OrdenDelTablero => ({
      id: f.id,
      numero: numeroVisible(f.device_id, f.seq),
      tipo: f.order_type,
      estado: f.status,
      cliente: f.customer_name,
      total: f.total,
      creadaEn: f.created_at,
      motivoDeAnulacion: f.cancel_reason,
      cuenta: f.cuenta_id,
      pagado: f.pagado
    })
  );

/**
 * LA MISMA ORDEN, PERO YA EN DOMINIO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE HAY DOS SCHEMAS PARA LA MISMA FILA, y no es duplicacion.
 *
 * El puente valida DOS VECES la misma fila, en dos procesos distintos:
 *
 *   main      lee de SQLite y valida con `filaDeOrdenSchema`, que ademas
 *             TRANSFORMA la fila cruda en el dominio.
 *   renderer  recibe eso ya transformado y lo vuelve a validar, porque lo que
 *             cruza un IPC se valida (README 11).
 *
 * O sea que el segundo NO puede usar el mismo schema que el primero: el
 * primero espera `{ device_id, seq }` y lo que llega es `{ numero }`. Usar el
 * de la fila del otro lado hace que TODAS las filas se descarten en silencio y
 * la pantalla quede vacia — con un error en la consola que nadie mira.
 *
 * Paso de verdad: el tablero de ordenes estuvo vacio desde F4 por esto.
 * Ahora `useConsulta` exige un schema cuya entrada sea igual a su salida, asi
 * que pasarle uno con `transform` no compila.
 * ────────────────────────────────────────────────────────────────────────────
 */
export const ordenDelTableroSchema: z.ZodType<OrdenDelTablero, OrdenDelTablero> = z.object({
  id: idSchema,
  numero: z.string(),
  tipo: orderTypeSchema,
  estado: orderStatusSchema,
  cliente: z.string().nullable(),
  total: z.number().int(),
  creadaEn: z.string(),
  motivoDeAnulacion: z.string().nullable(),
  cuenta: idSchema,
  pagado: z.number().int()
});

/** Lo que devuelve `ticketDeLaOrden` una vez transformado. */
export interface TicketGuardado {
  id: string;
  ticket: string | null;
}

export const ticketGuardadoSchema: z.ZodType<TicketGuardado, TicketGuardado> = z.object({
  id: idSchema,
  ticket: z.string().nullable()
});

/**
 * El ticket guardado, como texto.
 *
 * En la replica `ticket_document` es una columna de texto: el schema local de
 * PowerSync solo tiene `text`, `integer` y `real`, asi que el jsonb de
 * Postgres baja serializado. Se devuelve tal cual y lo interpreta quien lo
 * necesite — un ticket roto no puede tumbar la lista de ordenes.
 */
export const filaDeTicketSchema = z
  .object({ id: idSchema, ticket_document: z.string().nullable() })
  .transform((f): TicketGuardado => ({ id: f.id, ticket: f.ticket_document }));

/* ==========================================================================
   EL HISTORIAL DE UNA ORDEN.

   Por que estados paso, cuando y quien la tomo. Es informacion de AUDITORIA:
   sirve cuando algo salio mal, no mientras todo va bien, asi que se pide por
   orden y no viene con el tablero — traer el recorrido de las treinta ordenes
   del dia para pintar cinco columnas serian cientos de filas por el IPC cada
   vez que alguien mueve una tarjeta.

   VIAJA EL ID, NO EL NOMBRE, y eso vale la pena explicarlo porque la primera
   version hacia lo contrario.

   Resolver el nombre en el SQL era un `join` con `employees`, y esa tabla tiene
   `pin_hash` adentro. Hay un test que dice que la UNICA consulta que la toca es
   la de empleados, justamente para que agregar un `join` comodo no sea el
   camino por el que un dia entra un `select *`. El nombre lo pone la pantalla
   con `nombreDelEmpleado`, que ya existe y ya tiene la lista.

   PUEDE VENIR NULO: `changed_by` no lo es en la base, pero una fila que llego
   a medias no puede tumbar el recorrido — el paso ocurrio igual, y decirlo sin
   autor es mas honesto que no decirlo.
   ========================================================================== */

export interface PasoDelHistorial {
  /** El id de la fila del rastro, que ademas es la clave de idempotencia. */
  id: string;
  estado: OrderStatus;
  cuando: string;
  /** Quien lo hizo. El nombre lo resuelve la pantalla. */
  porQuien: string | null;
}

export const filaDelHistorialSchema = z
  .object({
    id: idSchema,
    status: orderStatusSchema,
    changed_at: z.string(),
    changed_by: z.string().nullable()
  })
  .transform(
    (f): PasoDelHistorial => ({
      id: f.id,
      estado: f.status,
      cuando: f.changed_at,
      porQuien: f.changed_by
    })
  );

/** El mismo paso del otro lado del IPC. Ver el comentario de arriba sobre por qué hay dos. */
export const pasoDelHistorialSchema: z.ZodType<PasoDelHistorial, PasoDelHistorial> = z.object({
  id: idSchema,
  estado: orderStatusSchema,
  cuando: z.string(),
  porQuien: z.string().nullable()
});

/* ==========================================================================
   CAMBIAR DE ESTADO.
   ========================================================================== */

/**
 * LO QUE VIAJA AL RPC.
 *
 * `id` NO es el de la orden: es el de la fila de `order_status_history` que
 * este cambio va a crear, y ES la clave de idempotencia (README 5.17). En un
 * UPDATE no nace ningun id nuevo, asi que sin esto un reintento de la cola
 * anularia dos veces —y devolveria la plata dos veces—.
 *
 * `payoutId` es OPCIONAL, y exigirlo siempre costo doce rechazos en el buzon.
 *
 * Va cuando la orden se pago en efectivo: el servidor escribe con el un
 * `cash_movement` de tipo `payout`, y generarlo del lado del cliente es lo que
 * hace que el reintento de esa devolucion sea idempotente. Una orden que no
 * cobro un colon —una cuenta abierta, una pagada con tarjeta— no devuelve
 * nada, y por eso no trae id: `escrituras.ts` escribe la fila del payout solo
 * `if (efectivo > 0)`, y el RPC lo pide solo cuando `v_efectivo > 0`.
 *
 * Pedirlo SIEMPRE dejaba a las dos puntas de acuerdo y a este schema en el
 * medio rechazando anulaciones legitimas: la orden quedaba anulada en la
 * replica, el cambio no subia nunca, y el rechazo caia en el buzon sin una
 * palabra en pantalla. Quien cobra volvia a tocar Anular, y volvia a pasar lo
 * mismo — doce veces sobre dos ordenes sin un colon cobrado.
 *
 * ACA NO SE PUEDE COMPROBAR. Este objeto no sabe cuanto se pago en efectivo:
 * eso lo dicen las filas de `order_payments`, que estan en la base. La regla la
 * sostiene el RPC, que si las puede mirar, y de que el id viaje cuando SI hay
 * devolucion se encarga `agrupar`, que lo saca de la devolucion misma.
 */
export const cambioDeEstadoPayloadSchema = z
  .object({
    id: idSchema,
    orderId: idSchema,
    /**
     * `pending` SI ES UN DESTINO desde F6. Una orden nace ahi, pero tambien se
     * vuelve: quien toca "Empezar" en la tarjeta equivocada tiene que poder
     * devolverla, y la unica alternativa era anularla — contar una perdida y
     * devolver la plata por un toque de mas (README 5.20).
     */
    status: z.enum(['pending', 'preparing', 'ready', 'delivered', 'cancelled']),
    changedAt: instanteSchema,
    /**
     * QUIEN LO HIZO, y no quien tiene la sesion abierta.
     *
     * Es la excepcion declarada a la regla de `applied_by` y `cancelled_by`,
     * que salen del contexto justamente para que la pantalla no pueda
     * escribirlos a nombre de otro. Aca se invierte, y por un hecho del
     * mostrador: hay UNA sesion abierta y VARIAS manos. La caja queda logueada
     * todo el dia y la orden la prepara quien este libre, asi que un
     * `changed_by` sacado de la sesion diria siempre el mismo nombre — un
     * historial que no distingue a nadie no prueba nada, y ocupa lugar
     * fingiendo que si.
     *
     * EL COSTO, escrito para que nadie lo descubra despues: este campo es una
     * DECLARACION, no una prueba. Cualquiera que este frente a la pantalla
     * puede anotar un avance a nombre de otro. Lo que sigue siendo prueba es
     * `cancelled_by`, que es plata y sale de la sesion.
     */
    changedBy: idSchema,
    reason: z.string().trim().min(1).max(200).optional(),
    payoutId: idSchema.optional()
  })
  .refine((c) => c.status !== 'cancelled' || c.reason !== undefined, {
    message: 'una anulación sin motivo no deja rastro',
    path: ['reason']
  });

export type CambioDeEstadoPayload = z.infer<typeof cambioDeEstadoPayloadSchema>;

/**
 * LOS MOTIVOS DE ANULACION, cerrados.
 *
 * Por lo mismo que los motivos de descuento: con texto libre, "se equivocó" y
 * "error" son dos cosas distintas en el reporte de fin de mes, y el dueño que
 * quiere saber cuanto se pierde por errores de cocina no lo puede contar.
 *
 * Van como texto en `cancel_reason` —no hay enum en la base para esto— pero la
 * pantalla ofrece estos y nada mas.
 *
 * `Cuenta incobrable` es de las cuentas abiertas y es la razon por la que esta
 * lista tuvo que crecer: una cuenta que nadie va a pagar TIENE que poder
 * cerrarse, y sin un motivo propio se anularia como "el cliente se arrepintio"
 * —que es otra cosa: ahi no se cocino nada—. Cuanto se pierde por comida
 * servida y no cobrada es un numero que el dueño quiere ver solo, no mezclado
 * con los errores de cocina.
 *
 * UNA SOLA LISTA para el tablero y para las cuentas, a proposito. Una cuenta
 * del dia esta en los dos sitios, y dos listas distintas serian dos textos
 * distintos para la misma anulacion segun donde se toco el boton — que es
 * justo lo que un motivo cerrado existe para impedir.
 */
export const MOTIVOS_DE_ANULACION = [
  'Se equivocó el pedido',
  'El cliente se arrepintió',
  'Se cayó o se dañó',
  'Se cobró de más',
  'Cuenta incobrable',
  'Prueba del sistema'
] as const;

/** El total que de verdad vendio el negocio: lo anulado no cuenta (README 5.12). */
export const totalVendido = (ordenes: readonly OrdenDelTablero[]): number =>
  ordenes.filter((o) => o.estado !== 'cancelled').reduce((s, o) => s + o.total, 0);

export const esperaEnElMostrador = (o: OrdenDelTablero): boolean =>
  o.estado === 'pending' || o.estado === 'preparing';

/** Cuantos minutos lleva esperando. Negativo si el reloj de la PC va atrasado. */
export function minutosDeEspera(o: OrdenDelTablero, ahora: number): number {
  const nacio = Date.parse(o.creadaEn);
  if (Number.isNaN(nacio)) return 0;
  return Math.floor((ahora - nacio) / 60_000);
}
