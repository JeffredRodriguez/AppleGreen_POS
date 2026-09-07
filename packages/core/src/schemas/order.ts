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

  /**
   * LA NOTA DE TODA LA ORDEN. Opcional, y ausente cuando no hay nada que
   * anotar — que es casi siempre.
   *
   * `items[].notes` es de la LINEA y no se toca: "sin azucar" pertenece a ese
   * cafe. Esta es la del pedido entero.
   *
   * Sin `.max()`: el limite vive en la pantalla, que corta al escribir. Un
   * maximo aca convertiria un texto largo en una venta que el RPC rechaza y
   * que termina en el buzon — perder una venta cobrada por un texto largo es
   * el peor cambio posible de un problema que no existe (README 5.11).
   */
  notes: z.string().optional(),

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

  /**
   * UNA CUENTA ABIERTA: la orden se escribe, la cocina la ve, y la plata entra
   * despues (`settle_order`).
   *
   * Es OPCIONAL y por omision no esta, porque la excepcion se PIDE y no se
   * deduce. El fallo que hay que impedir no es "alguien abre una cuenta": es
   * "un error escribe una venta cobrada de menos y nadie se entera hasta el
   * arqueo". Con la bandera esas dos cosas se distinguen; sin ella serian la
   * misma. Lo mismo hace el RPC, con el mismo argumento.
   */
  abierta: z.boolean().optional(),

  /**
   * LA CUENTA A LA QUE SE SUMA ESTA RONDA. El id de la PRIMERA orden.
   *
   * ──────────────────────────────────────────────────────────────────────────
   * AGREGARLE ALGO A UNA CUENTA ES UNA ORDEN NUEVA, NO EDITAR LA VIEJA.
   *
   * Una orden se escribe completa y no se retoca (README 5.1): sus lineas
   * viajan con ella, en una transaccion, y una linea suelta va al buzon. Eso no
   * es una limitacion que haya que rodear — es lo que hace que una venta
   * escrita sea un documento y no un carrito. La orden ya salio a la cocina,
   * ya tiene su ticket impreso y ya esta en los reportes del dia.
   *
   * Asi que "don Beto pidio otra cerveza" no reescribe nada: es una orden mas,
   * con su numero y su ticket, apuntando a la cuenta. Es como funciona una
   * comanda de restaurante — la mesa acumula rondas, no se tacha la primera.
   *
   * LA PRIMERA RONDA NO LO TRAE. La cuenta ES esa orden, asi que su id alcanza
   * como identidad y no hay que volver a escribirla para "ligarla" — un UPDATE
   * sobre una orden ya escrita es exactamente lo que no se hace. La segunda
   * ronda apunta a la primera, la tercera tambien, y la lista agrupa por
   * `coalesce(tab_id, id)`.
   *
   * SOLO EN CUENTAS. Una venta cobrada no pertenece a ninguna cuenta: si
   * pudiera traer `tabId`, una venta normal quedaria colgada de una cuenta
   * ajena y su plata contada dos veces. Lo comprueban este schema y el RPC.
   * ──────────────────────────────────────────────────────────────────────────
   */
  tabId: idSchema.optional(),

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
      //
      // UNA CUENTA NACE SIN PAGOS. No "con menos de lo que debe": SIN NINGUNO.
      // Y es la mitad que sostiene todo lo demas, porque deja intacta la unica
      // comprobacion que importa — una orden que trae pagos y no cuadran se
      // rechaza igual que siempre, venga o no la bandera. Si una cuenta
      // pudiera nacer a medias, un cobro mal calculado se disfrazaria de
      // cuenta y no habria forma de distinguirlo de uno legitimo.
      o.abierta === true
        ? o.payments.length === 0
        : paymentsBalance(
            o.payments.map((p) => p.amount),
            o.total
          ),
    {
      message:
        'la suma de los pagos no da el total, o una cuenta abierta trae pagos y nace sin ninguno',
      path: ['payments']
    }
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
  )
  .refine((o) => o.tabId === undefined || o.abierta === true, {
    // Una venta cobrada no pertenece a ninguna cuenta. Colgada de una, su
    // plata se contaria dos veces: una en la venta y otra en el total de la
    // cuenta. El RPC lo vuelve a comprobar por su cuenta.
    message: 'solo una cuenta abierta puede ser la ronda de otra',
    path: ['tabId']
  })
  .refine((o) => o.tabId !== o.id, {
    // Una cuenta no es ronda de si misma: eso haria que `coalesce(tab_id, id)`
    // apuntara a la orden y a la vez la marcara como continuacion de algo.
    message: 'una cuenta no puede ser una ronda de si misma',
    path: ['tabId']
  });

/**
 * COBRAR UNA CUENTA QUE YA ESTABA ABIERTA.
 *
 * Lo que viaja es el ID de la orden y los pagos, y nada mas: ni el total, ni
 * las lineas, ni el cliente. Todo eso ya esta escrito y NO se retoca — mandarlo
 * de nuevo seria darle a esta puerta la posibilidad de reescribir una venta,
 * que es justo lo que las tablas de dinero por RPC existen para impedir
 * (README 5.11).
 *
 * El total NO viaja a proposito, aunque haria falta para comprobar la suma
 * aca. Si viajara, el cliente estaria diciendo cuanto vale la orden, y una
 * cuenta se podria cobrar por menos con solo mandar otro numero. El total lo
 * lee el servidor de la fila, y el cliente lo comprueba contra SU replica
 * antes de encolar — dos lecturas de la misma fila, ninguna de ellas un dato
 * de entrada.
 *
 * `min(1)` porque un cobro sin pagos no es un cobro. Y sin abonos: se paga lo
 * que falta, entero, de una vez (ver la migracion `las_cuentas_abiertas`).
 */
export const settleOrderPayloadSchema = z.object({
  id: idSchema,
  payments: z.array(orderPaymentSchema).min(1, 'un cobro sin pagos no cobra nada')
});

export type SettleOrderPayload = z.infer<typeof settleOrderPayloadSchema>;

export type CreateOrderPayload = z.infer<typeof createOrderPayloadSchema>;
export type OrderItemPayload = z.infer<typeof orderItemSchema>;
export type OrderPaymentPayload = z.infer<typeof orderPaymentSchema>;
export type OrderDiscountPayload = z.infer<typeof orderDiscountSchema>;
