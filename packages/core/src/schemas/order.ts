/**
 * LA ORDEN, COMO CONTRATO.
 *
 * Una orden es `Order + OrderItems + pagos + descuentos`, y se escribe COMPLETA
 * O NO SE ESCRIBE (README 5.1): una transaccion en SQLite, un solo RPC
 * `create_order(payload jsonb)` en el servidor. Nunca una cabecera insertada y
 * despues N lineas — un corte de red a la mitad deja una orden fantasma sin
 * lineas, y no hay forma limpia de detectarla ni de repararla despues.
 *
 * Este schema ES ese payload. El mismo archivo valida los dos lados.
 *
 * LOS INVARIANTES VIVEN ACA ABAJO, no solo en el RPC. Una orden que el servidor
 * va a rechazar se encola igual, se reintenta para siempre y nunca llega: es
 * una venta cobrada que solo existe en esa PC (README 5.11). Validando antes de
 * encolar, la orden invalida no se crea y el error aparece en el mostrador, en
 * el momento, cuando todavia se puede corregir.
 */
import { z } from 'zod';
import { paymentsBalance } from '../money.js';
import {
  businessDaySchema,
  colonesPositivosSchema,
  colonesSchema,
  discountKindSchema,
  discountReasonSchema,
  idSchema,
  instanteSchema,
  orderSourceSchema,
  orderTypeSchema,
  paymentMethodSchema
} from './vocabulary.js';

/** Lo que el cajero eligio en los grupos de variantes de un producto. */
export const variantSelectionSchema = z.array(
  z.object({
    groupId: idSchema,
    variantId: idSchema,
    /** El nombre tal como se vendio: el catalogo puede renombrarse despues. */
    name: z.string().min(1),
    priceDelta: colonesSchema
  })
);

export const orderItemSchema = z.object({
  id: idSchema,
  productId: idSchema,
  qty: z.int().positive(),
  unitPrice: colonesPositivosSchema,
  variantSelection: variantSelectionSchema,
  notes: z.string().optional(),
  lineTotal: colonesPositivosSchema
});

export const orderPaymentSchema = z.object({
  id: idSchema,
  method: paymentMethodSchema,
  amount: colonesPositivosSchema,
  referenceNumber: z.string().optional()
});

export const orderDiscountSchema = z.object({
  id: idSchema,
  /** Nulo si el descuento es de la orden entera y no de una linea. */
  orderItemId: idSchema.optional(),
  kind: discountKindSchema,
  /** El monto o el porcentaje tal como lo escribio el cajero, para explicarlo. */
  value: z.number(),
  reason: discountReasonSchema,
  /** El dato de verdad, ya redondeado a colones enteros (README 5.15). */
  amount: colonesPositivosSchema,
  /** El rastro. Es todo el control que tiene el negocio (README 5.8). */
  appliedBy: idSchema,
  promotionId: idSchema.optional()
});

const ordenBase = z.object({
  /** UUID v7 generado por el cliente: ES la clave de idempotencia (README 5.17). */
  id: idSchema,
  /**
   * El numero visible se arma con device_id + seq; no existe una columna
   * `number` (README 7). El consecutivo lo asigna el cliente en local, porque
   * un numero que llega cuando responde el servidor no sirve para llamar a
   * alguien que espera en el mostrador.
   */
  deviceId: z.string().min(1),
  seq: z.int().positive(),

  orderSource: orderSourceSchema,
  orderType: orderTypeSchema,
  /**
   * UNA ORDEN SE CREA EN 'pending'. No es un valor por defecto: es el unico
   * aceptado, y el RPC rechaza cualquier otro.
   *
   * Los estados no se asignan, se transicionan (README 5.20). Una orden que
   * naciera en 'ready' dejaria un order_status_history de una sola fila
   * diciendo 'ready', como si nunca hubiera estado pendiente — y el rastro no
   * se equivoca a medias. Una orden creada y avanzada sin red se sube como un
   * create y N cambios de estado, cada uno con su clave en sync_operations.
   */
  status: z.literal('pending'),
  customerName: z.string().optional(),

  subtotal: colonesPositivosSchema,
  discountTotal: colonesPositivosSchema,
  taxTotal: z.literal(0),
  total: colonesPositivosSchema,

  businessDay: businessDaySchema,
  employeeId: idSchema,
  shiftId: idSchema.optional(),
  createdAt: instanteSchema,
  /**
   * El offset conocido del reloj, sellado en la orden. Nulo si la PC nunca se
   * conecto. Cuesta una columna y resuelve el caso que duele: una PC con la
   * pila del CMOS muerta arranca con el reloj horas corrido y `business_day`
   * queda mal escrito para siempre. Con el offset sellado, esas ordenes se
   * identifican y se recalculan; sin el, no hay forma de saber cuales estaban
   * mal (README 5.5).
   */
  clockOffsetMs: z.int().nullable().optional(),

  /**
   * EL TICKET YA SERIALIZADO. Obligatorio, porque la columna es NOT NULL — y lo
   * es a proposito: reimprimir una orden de hace un mes no puede recalcular
   * precios con el catalogo de hoy (README 5.7).
   *
   * Se valida como "un objeto y no vacio", no como un TicketDocument completo.
   * Es deliberado: si el schema del ticket cambiara en F4, una validacion
   * estricta aca dejaria sin poder sincronizar a las ordenes viejas que estan
   * esperando en la cola. La forma del ticket la comprueba quien lo arma; esta
   * frontera solo exige que ESTE.
   */
  ticketDocument: z.record(z.string(), z.unknown()),

  items: z.array(orderItemSchema).min(1),
  payments: z.array(orderPaymentSchema),
  discounts: z.array(orderDiscountSchema)
});

/**
 * Los invariantes que se comprueban de los dos lados.
 *
 * Son los numeros 1 y 2 de la lista corta de TESTING: lo que no se recorta ni
 * aunque haya que recortar.
 */
export const createOrderPayloadSchema = ordenBase
  .refine((o) => o.items.reduce((s, i) => s + i.lineTotal, 0) === o.subtotal, {
    message: 'subtotal no es la suma de los line_total',
    path: ['subtotal']
  })
  .refine((o) => o.discounts.reduce((s, d) => s + d.amount, 0) === o.discountTotal, {
    message: 'discount_total no es la suma de los OrderDiscount.amount',
    path: ['discountTotal']
  })
  .refine((o) => o.subtotal - o.discountTotal === o.total, {
    message: 'total no es subtotal menos discount_total',
    path: ['total']
  })
  .refine(
    (o) =>
      // EXACTO, que es todo el punto de guardar el dinero como entero. Sin
      // excepcion por orden anulada: una orden nace pendiente y cobrada, y
      // anularla es otra operacion.
      paymentsBalance(
        o.payments.map((p) => p.amount),
        o.total
      ),
    { message: 'la suma de los pagos no da el total', path: ['payments'] }
  )
  .refine(
    (o) =>
      // El espejo de la comprobacion que hace el RPC por linea. Sin esto el
      // cliente puede armar una linea que dice 9900 cuando 2 x 4950 da otra
      // cosa, y el rechazo llega recien del servidor — cuando la venta ya paso.
      o.items.every(
        (i) =>
          i.lineTotal ===
          i.qty *
            Math.max(
              0,
              i.unitPrice + i.variantSelection.reduce((s, v) => s + v.priceDelta, 0)
            )
      ),
    { message: 'un line_total no es qty x (precio + variantes)', path: ['items'] }
  );

export type CreateOrderPayload = z.infer<typeof createOrderPayloadSchema>;
export type OrderItemPayload = z.infer<typeof orderItemSchema>;
export type OrderPaymentPayload = z.infer<typeof orderPaymentSchema>;
export type OrderDiscountPayload = z.infer<typeof orderDiscountSchema>;
