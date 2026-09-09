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
import type { CashMovementKind } from './vocabulary.js';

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
 * EL DESGLOSE, SI EXISTE, TIENE QUE SUMAR EL MONTO.
 *
 * Se comprueba aca y no en el servidor a proposito. Un desglose que no cuadra
 * con su total es un error de tecleo de quien esta contando el cajon, y el
 * lugar donde se arregla es la pantalla —con la persona ahi, con la plata en
 * la mano—. Rechazarlo desde el servidor lo convertiria en un elemento del
 * buzon a las once de la noche, cuando ya nadie puede recontar.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * VACIO SI VALE, y es lo unico que cambio de esta regla.
 *
 * La pantalla tiene dos formas de decir cuanta plata hay: contar denominacion
 * por denominacion, o escribir el monto. La segunda existe porque hay noches en
 * que el cajon ya se conto en la mano y volver a teclear nueve renglones es
 * trabajo repetido — y porque sin ella la unica salida era inventar un conteo
 * que cuadrara, que es peor que no tener ninguno.
 *
 * Asi que la regla dejo de ser "suma" y paso a ser "o no esta, o suma". Un
 * arreglo vacio significa "no se desgloso" y es una respuesta legitima; uno con
 * renglones que no dan el total sigue siendo un error de tecleo, y sigue
 * frenandose aca.
 *
 * LO QUE SE PIERDE, dicho: sin desglose no se puede revisar DONDE estuvo la
 * diferencia — "anote seis de mil y habia cinco" es una conversacion que
 * necesita los renglones. Por eso contar sigue siendo lo primero que ofrece la
 * pantalla, y el monto es la segunda pestaña.
 * ────────────────────────────────────────────────────────────────────────────
 */
const desgloseSchema = z.array(denominacionSchema);

const sumaDelDesglose = (d: readonly { valor: number; cantidad: number }[]): number =>
  d.reduce((total, x) => total + x.valor * x.cantidad, 0);

/** O no hay desglose, o el desglose es el monto. No hay tercera. */
const cuadraElDesglose = (
  desglose: readonly { valor: number; cantidad: number }[],
  monto: number
): boolean => desglose.length === 0 || sumaDelDesglose(desglose) === monto;

/**
 * QUIEN ABRIO Y QUIEN CERRO, elegidos en la pantalla.
 *
 * Es la misma excepcion declarada que `changed_by` en el rastro de una orden, y
 * por el mismo hecho del mostrador: hay UNA sesion abierta y VARIAS manos. La
 * caja queda logueada desde la mañana, y quien cuenta el cajon a las once de la
 * noche casi nunca es quien puso el PIN. Sacado de la sesion, "lo cerro" dice
 * siempre el mismo nombre — y un dato que no distingue a nadie no prueba nada
 * mientras ocupa lugar fingiendo que si.
 *
 * ES OPCIONAL a proposito: en el buzon puede haber aperturas y cierres viejos
 * que no lo traen, y exigirlo los convertiria en rechazos permanentes. Sin el,
 * el servidor cae a la sesion, que es lo que decian antes.
 *
 * EL COSTO, escrito: pasa a ser una DECLARACION y no una prueba. Quien esta
 * frente a la pantalla puede abrir la caja a nombre de otro. Se acepta porque
 * el dato que reemplaza —el mismo nombre todos los dias— no probaba nada
 * tampoco, y porque el servidor igual comprueba que sea un empleado que existe,
 * este activo y no este borrado.
 */
export const openShiftPayloadSchema = z
  .object({
    id: idSchema,
    openedAt: instanteSchema,
    openingAmount: colonesPositivosSchema,
    openingBreakdown: desgloseSchema,
    openedBy: idSchema.optional()
  })
  .refine((t) => cuadraElDesglose(t.openingBreakdown, t.openingAmount), {
    message: 'el desglose de apertura no suma el monto de apertura',
    path: ['openingBreakdown']
  });

export const closeShiftPayloadSchema = z
  .object({
    id: idSchema,
    closedAt: instanteSchema,
    /** Lo que se CONTO. Lo esperado lo calcula el servidor; ver la cabecera. */
    countedAmount: colonesPositivosSchema,
    closingBreakdown: desgloseSchema,
    closedBy: idSchema.optional()
  })
  .refine((t) => cuadraElDesglose(t.closingBreakdown, t.countedAmount), {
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

/* ==========================================================================
   Y LO QUE SE LEE DE LA REPLICA.

   La otra mitad: arriba viaja lo que se ESCRIBE por RPC, aca baja lo que la
   pantalla MIRA. Las dos formas son distintas y es a proposito — el turno que
   se lee trae siete columnas que el cliente nunca manda, porque las calcula el
   servidor al cerrar (ver la cabecera).
   ========================================================================== */

/**
 * UN DESGLOSE QUE NO SE PUEDE LEER NO TUMBA LA PANTALLA.
 *
 * En la replica `opening_breakdown` es texto: el schema local de PowerSync solo
 * tiene `text`, `integer` y `real`, asi que el jsonb baja serializado. Si viene
 * roto se devuelve vacio y el turno se sigue viendo con sus montos, que es lo
 * que hace falta para cerrar la caja. La misma indulgencia que `filaDeTicketSchema`.
 */
const desgloseGuardadoSchema = z
  .string()
  .nullable()
  .transform((crudo): Denominacion[] => {
    if (crudo === null || crudo === '') return [];
    try {
      const leido = z.array(denominacionSchema).safeParse(JSON.parse(crudo));
      return leido.success ? leido.data : [];
    } catch {
      return [];
    }
  });

export interface TurnoDeCaja {
  id: string;
  abiertoEn: string;
  abiertoPor: string;
  apertura: number;
  desgloseDeApertura: Denominacion[];
  /** Nulo mientras esta abierto. Las siete van juntas o no va ninguna: lo garantiza un CHECK. */
  cerradoEn: string | null;
  cerradoPor: string | null;
  contado: number | null;
  /** LO CALCULO EL SERVIDOR. El de la pantalla mientras el turno vive sale de `loQueDeberiaHaber`. */
  esperado: number | null;
  desgloseDeCierre: Denominacion[];
  ventasEnEfectivo: number | null;
  movimientos: number | null;
  /** Columna generada en Postgres: contado − esperado. Se lee, no se escribe. */
  diferencia: number | null;
}

/**
 * EL MISMO TURNO, YA EN DOMINIO — el que valida el renderer.
 *
 * Son dos schemas para la misma fila porque el puente la valida dos veces, en
 * dos procesos: el main con el de la fila (que ademas transforma) y el renderer
 * con este. Usar alla el de aca descarta todas las filas en silencio y la
 * pantalla dice "caja cerrada" con la caja abierta. Ver la nota larga en
 * `tablero.ts`.
 */
export const turnoDeCajaSchema: z.ZodType<TurnoDeCaja, TurnoDeCaja> = z.object({
  id: idSchema,
  abiertoEn: z.string(),
  abiertoPor: z.string(),
  apertura: z.number().int(),
  desgloseDeApertura: z.array(denominacionSchema),
  cerradoEn: z.string().nullable(),
  cerradoPor: z.string().nullable(),
  contado: z.number().int().nullable(),
  esperado: z.number().int().nullable(),
  desgloseDeCierre: z.array(denominacionSchema),
  ventasEnEfectivo: z.number().int().nullable(),
  movimientos: z.number().int().nullable(),
  diferencia: z.number().int().nullable()
});

export const filaDeTurnoSchema = z
  .object({
    id: idSchema,
    opened_at: z.string(),
    opened_by: z.string(),
    opening_amount: z.number().int(),
    opening_breakdown: desgloseGuardadoSchema,
    closed_at: z.string().nullable(),
    closed_by: z.string().nullable(),
    counted_amount: z.number().int().nullable(),
    expected_amount: z.number().int().nullable(),
    closing_breakdown: desgloseGuardadoSchema,
    cash_sales: z.number().int().nullable(),
    movements_total: z.number().int().nullable(),
    difference: z.number().int().nullable()
  })
  .transform(
    (f): TurnoDeCaja => ({
      id: f.id,
      abiertoEn: f.opened_at,
      abiertoPor: f.opened_by,
      apertura: f.opening_amount,
      desgloseDeApertura: f.opening_breakdown,
      cerradoEn: f.closed_at,
      cerradoPor: f.closed_by,
      contado: f.counted_amount,
      esperado: f.expected_amount,
      desgloseDeCierre: f.closing_breakdown,
      ventasEnEfectivo: f.cash_sales,
      movimientos: f.movements_total,
      diferencia: f.difference
    })
  );

export interface MovimientoDeCaja {
  id: string;
  turnoId: string;
  tipo: CashMovementKind;
  /** Con signo, como en la base: 'add' positivo, 'drop' y 'payout' negativos. */
  monto: number;
  motivo: string;
  /** La anulacion de una orden cobrada deja su rastro aca (README 5.12). */
  ordenId: string | null;
  creadoEn: string;
}

/** El mismo movimiento, ya en dominio. Ver la nota de `turnoDeCajaSchema`. */
export const movimientoDeCajaSchema: z.ZodType<MovimientoDeCaja, MovimientoDeCaja> = z.object({
  id: idSchema,
  turnoId: idSchema,
  tipo: cashMovementKindSchema,
  monto: z.number().int(),
  motivo: z.string(),
  ordenId: z.string().nullable(),
  creadoEn: z.string()
});

export const filaDeMovimientoSchema = z
  .object({
    id: idSchema,
    shift_id: idSchema,
    kind: cashMovementKindSchema,
    amount: z.number().int(),
    reason: z.string(),
    order_id: z.string().nullable(),
    created_at: z.string()
  })
  .transform(
    (f): MovimientoDeCaja => ({
      id: f.id,
      turnoId: f.shift_id,
      tipo: f.kind,
      monto: f.amount,
      motivo: f.reason,
      ordenId: f.order_id,
      creadoEn: f.created_at
    })
  );

/**
 * UNA SUMA, NO UNA LISTA.
 *
 * Las ventas en efectivo de un turno son un solo numero para la pantalla, y
 * traer los pagos de las trescientas ordenes del dia para sumarlos en
 * JavaScript seria mover trescientas filas por el IPC cada vez que alguien mira
 * la caja. La suma la hace SQLite.
 *
 * `coalesce` del lado del SQL y no aca: un turno sin ventas devuelve una fila
 * con cero, no cero filas — y una lista vacia obligaria a cada pantalla a
 * decidir que significa.
 */
export const filaDeSumaSchema = z
  .object({ total: z.number().int() })
  .transform((f) => f.total);

/** Cuantas ordenes del dia no tienen turno (README 5.6). */
export const filaDeCuentaSchema = z
  .object({ cuantas: z.number().int() })
  .transform((f) => f.cuantas);
