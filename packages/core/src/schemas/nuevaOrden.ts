/**
 * LO QUE LA PANTALLA MANDA PARA CREAR UNA ORDEN.
 *
 * No es `createOrderPayloadSchema`. Ese es el agregado COMPLETO que viaja al
 * servidor; este es la mitad que la pantalla puede saber.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE **NO** MANDA LA PANTALLA, Y POR QUE.
 *
 *   `seq`            el consecutivo del dispositivo. Lo calcula el main dentro
 *                    de la misma transaccion en que escribe la orden: dos
 *                    cobros seguidos no pueden sacar el mismo numero.
 *   `businessDay`    depende del reloj corregido (5.5). Una pantalla con la
 *                    hora del sistema lo escribiria mal y para siempre.
 *   `createdAt`      lo mismo.
 *   `clockOffsetMs`  solo el main lo mide.
 *   `deviceId`       es de la maquina, no de la sesion.
 *   `shiftId`        el turno abierto lo sabe la replica.
 *   `ticketDocument` se arma en el main, con el numero ya asignado.
 *   `employeeId`     sale de la SESION guardada, no de lo que diga el
 *                    renderer. Es la unica forma de que el rastro sirva: si la
 *                    pantalla pudiera decir quien aplico un descuento, el
 *                    rastro se podria escribir a nombre de otro (5.8).
 *
 * Lo que queda es lo que se ve en el mostrador: que se lleva, cuanto se
 * descuenta y con que se paga.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import {
  colonesPositivosSchema,
  discountKindSchema,
  discountReasonSchema,
  idSchema,
  orderTypeSchema,
  paymentMethodSchema
} from './vocabulary.js';
import { variantSelectionSchema } from './order.js';

export const lineaNuevaSchema = z.object({
  id: idSchema,
  productId: idSchema,
  /** El nombre tal como se vendio: el catalogo puede renombrarse despues. */
  nombre: z.string().min(1),
  qty: z.int().positive(),
  unitPrice: colonesPositivosSchema,
  variantSelection: variantSelectionSchema,
  notes: z.string().optional()
});

export const descuentoNuevoSchema = z.object({
  id: idSchema,
  orderItemId: idSchema.optional(),
  kind: discountKindSchema,
  value: z.number(),
  reason: discountReasonSchema,
  /** Ya redondeado a colones enteros. El porcentaje no se recalcula (5.15). */
  amount: colonesPositivosSchema,
  promotionId: idSchema.optional()
});

export const pagoNuevoSchema = z.object({
  id: idSchema,
  method: paymentMethodSchema,
  amount: colonesPositivosSchema,
  referenceNumber: z.string().optional()
});

export const nuevaOrdenSchema = z
  .object({
    /** UUID v7 del cliente: ES la clave de idempotencia (README 5.17). */
    id: idSchema,
    orderType: orderTypeSchema,
    customerName: z.string().optional(),
    /**
     * LA NOTA DE TODA LA ORDEN: "para las 3pm", "sin cebolla en nada".
     *
     * Aparte de `items[].notes`, que es de la linea y sigue estando. Son dos
     * cosas distintas y la diferencia importa en la cocina: una nota de linea
     * se lee junto a su plato, esta se lee antes de todos.
     */
    notes: z.string().optional(),
    /**
     * SE ABRE UNA CUENTA: la orden entra al tablero y la plata llega despues.
     *
     * El mostrador la pide con un boton aparte, y por eso es una bandera y no
     * algo que se deduzca de que los pagos vengan vacios. Quien la manda esta
     * DICIENDO que el cliente se va a sentar a comer y a pagar al final; una
     * lista de pagos vacia por un bug esta diciendo otra cosa muy distinta, y
     * las dos tienen que poder distinguirse.
     */
    abierta: z.boolean().optional(),
    /**
     * ESTA ORDEN ES OTRA RONDA DE UNA CUENTA QUE YA ESTA ABIERTA.
     *
     * El id de la PRIMERA orden de esa cuenta. Lo manda la pantalla porque es
     * lo unico que el main no puede adivinar: quien cobra eligio a que mesa se
     * le suma esto. Todo lo demas de la orden se arma igual que siempre.
     */
    tabId: idSchema.optional(),
    items: z.array(lineaNuevaSchema).min(1, 'una orden sin líneas no es una orden'),
    discounts: z.array(descuentoNuevoSchema),
    payments: z.array(pagoNuevoSchema)
  })
  .refine((o) => (o.abierta === true ? o.payments.length === 0 : o.payments.length > 0), {
    message: 'una orden se cobra al crearse, y una cuenta abierta nace sin pagos',
    path: ['payments']
  })
  .refine((o) => o.tabId === undefined || o.abierta === true, {
    // Una ronda se suma a una cuenta, asi que nace abierta como la primera. Una
    // venta cobrada colgada de una cuenta contaria su plata dos veces.
    message: 'una ronda de una cuenta nace abierta, igual que la primera',
    path: ['tabId']
  })
  .refine((o) => o.tabId !== o.id, {
    message: 'una cuenta no puede ser una ronda de si misma',
    path: ['tabId']
  });

export type NuevaOrden = z.infer<typeof nuevaOrdenSchema>;
export type LineaNueva = z.infer<typeof lineaNuevaSchema>;
export type DescuentoNuevo = z.infer<typeof descuentoNuevoSchema>;
export type PagoNuevo = z.infer<typeof pagoNuevoSchema>;
