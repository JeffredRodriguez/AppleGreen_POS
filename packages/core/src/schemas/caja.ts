/**
 * LOS CONTRATOS DE LA CAJA.
 *
 * Tres operaciones —abrir, mover plata, cerrar— y las tres pasan por una
 * funcion `SECURITY DEFINER` en el servidor, porque `cash_shifts` y
 * `cash_movements` son tablas de dinero y no tienen policy de INSERT
 * (README 5.11). Estos schemas son lo que viaja.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LO QUE EL CLIENTE **NO** MANDA AL CERRAR: `expectedAmount`.
 *
 * Lo calcula el servidor con las ordenes que EXISTEN en el servidor. Si el
 * cliente mandara su propio numero, calculado con lo que tiene en la replica,
 * una venta que se quedo en el buzon produciria un arqueo que cuadra en la PC
 * y no cuadra en los reportes — el clasico "la caja no cuadra con el reporte"
 * del README 5.6.
 *
 * Esa decision es la que obliga al cliente a esperar: el cierre no se sube
 * hasta que todas las ventas del turno hayan llegado. Es la dependencia que
 * ningun motor de sync conoce.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import {
  cashMovementKindSchema,
  colonesPositivosSchema,
  colonesSchema,
  idSchema,
  instanteSchema
} from './vocabulary.js';

/**
 * UNA DENOMINACION CONTADA.
 *
 * El desglose no es adorno: contar "tres de mil y dos de cinco mil" es como se
 * cuenta un cajon de verdad, y guardarlo permite revisar despues DONDE estuvo
 * el error cuando el arqueo no da. Un total suelto no se puede auditar.
 */
export const denominacionSchema = z.object({
  /** El billete o la moneda: 500, 1000, 2000, 5000, 10000, 20000. */
  valor: colonesPositivosSchema.positive(),
  cantidad: z.int().nonnegative()
});

/**
 * EL DESGLOSE TIENE QUE SUMAR EL MONTO.
 *
 * Se comprueba aca y no en el servidor a proposito. Un desglose que no cuadra
 * con su total es un error de tecleo de quien esta contando el cajon, y el
 * lugar donde se arregla es la pantalla —con la persona ahi, con la plata en
 * la mano—. Rechazarlo desde el servidor lo convertiria en un elemento del
 * buzon a las once de la noche, cuando ya nadie puede recontar.
 */
const desgloseSchema = z.array(denominacionSchema);

const sumaDelDesglose = (d: readonly { valor: number; cantidad: number }[]): number =>
  d.reduce((total, x) => total + x.valor * x.cantidad, 0);

export const openShiftPayloadSchema = z
  .object({
    id: idSchema,
    openedAt: instanteSchema,
    openingAmount: colonesPositivosSchema,
    openingBreakdown: desgloseSchema
  })
  .refine((t) => sumaDelDesglose(t.openingBreakdown) === t.openingAmount, {
    message: 'el desglose de apertura no suma el monto de apertura',
    path: ['openingBreakdown']
  });

export const closeShiftPayloadSchema = z
  .object({
    id: idSchema,
    closedAt: instanteSchema,
    /** Lo que se CONTO. Lo esperado lo calcula el servidor; ver la cabecera. */
    countedAmount: colonesPositivosSchema,
    closingBreakdown: desgloseSchema
  })
  .refine((t) => sumaDelDesglose(t.closingBreakdown) === t.countedAmount, {
    message: 'el desglose de cierre no suma el monto contado',
    path: ['closingBreakdown']
  });

/**
 * El signo lo lleva el monto, igual que en la base: 'add' entra plata, 'drop' y
 * 'payout' la sacan. Aca se comprueba lo mismo que el CHECK
 * `cash_movements_signo_segun_kind`, para que un movimiento con el signo al
 * reves falle en el mostrador y no como un rechazo del servidor.
 *
 * Cero no vale para ninguno de los dos: un movimiento de cero colones no movio
 * nada y lo unico que hace es ensuciar el arqueo.
 */
export const cashMovementPayloadSchema = z
  .object({
    id: idSchema,
    shiftId: idSchema,
    kind: cashMovementKindSchema,
    amount: colonesSchema,
    /** Por que salio o entro la plata. Sin motivo no hay auditoria posible. */
    reason: z.string().min(1),
    /** La anulacion de una orden cobrada deja su rastro aca (README 5.12). */
    orderId: idSchema.optional(),
    createdAt: instanteSchema
  })
  .refine((m) => (m.kind === 'add' ? m.amount > 0 : m.amount < 0), {
    message: "'add' es positivo; 'drop' y 'payout' son negativos",
    path: ['amount']
  });

export type OpenShiftPayload = z.infer<typeof openShiftPayloadSchema>;
export type CloseShiftPayload = z.infer<typeof closeShiftPayloadSchema>;
export type CashMovementPayload = z.infer<typeof cashMovementPayloadSchema>;
export type Denominacion = z.infer<typeof denominacionSchema>;
