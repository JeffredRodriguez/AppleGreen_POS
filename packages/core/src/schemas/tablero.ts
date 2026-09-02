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
    cancel_reason: z.string().nullable()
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
      motivoDeAnulacion: f.cancel_reason
    })
  );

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
  .transform((f) => ({ id: f.id, ticket: f.ticket_document }));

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
 * `payoutId` viaja SIEMPRE en una anulacion aunque no siempre se use: si la
 * orden se pago en efectivo, el servidor escribe con el un `cash_movement` de
 * tipo `payout`. Generarlo del lado del cliente es lo que hace que el reintento
 * de esa devolucion tambien sea idempotente.
 */
export const cambioDeEstadoPayloadSchema = z
  .object({
    id: idSchema,
    orderId: idSchema,
    /** `pending` no es un destino: una orden nace ahi (README 5.20). */
    status: z.enum(['preparing', 'ready', 'cancelled']),
    changedAt: instanteSchema,
    reason: z.string().trim().min(1).max(200).optional(),
    payoutId: idSchema.optional()
  })
  .refine((c) => c.status !== 'cancelled' || c.reason !== undefined, {
    message: 'una anulación sin motivo no deja rastro',
    path: ['reason']
  })
  .refine((c) => c.status !== 'cancelled' || c.payoutId !== undefined, {
    message: 'falta el id del movimiento de caja de la devolución',
    path: ['payoutId']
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
 */
export const MOTIVOS_DE_ANULACION = [
  'Se equivocó el pedido',
  'El cliente se arrepintió',
  'Se cayó o se dañó',
  'Se cobró de más',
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
