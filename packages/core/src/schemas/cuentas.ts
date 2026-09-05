/**
 * LAS CUENTAS ABIERTAS: lo que se le debe al negocio ahora mismo.
 *
 * Un cliente se sienta, pide, la cocina prepara, come, y paga al irse. Entre
 * que pide y que paga hay una orden REAL —con numero, con ticket y en el
 * tablero— que todavia no tiene la plata.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO HAY COLUMNA `abierta`, Y ESO ES LO QUE HACE QUE ESTA LISTA NO MIENTA.
 *
 * Una cuenta abierta es una orden cuyos pagos no llegan a su total. Se
 * pregunta, no se marca. Con una columna, cobrar por otro camino —el servidor,
 * otra caja, un reintento que llego dos veces— dejaria la bandera diciendo
 * "abierta" sobre una orden ya pagada, y nadie se enteraria hasta que alguien
 * cobrara dos veces.
 *
 * Es la misma definicion que `esta_saldada()` del lado del servidor, dicha en
 * SQLite. Una sola idea, escrita en los dos idiomas que hacen falta.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { numeroVisible } from '../ids.js';
import { idSchema, orderTypeSchema } from './vocabulary.js';
import type { OrderType } from './vocabulary.js';

export interface CuentaAbierta {
  id: string;
  /** `K1-042`, ya armado: no hay columna `number` (README 7). */
  numero: string;
  tipo: OrderType;
  /** Sin nombre no hay cuenta que valga: es como se sabe de quien es. */
  cliente: string | null;
  total: number;
  /** Lo que YA entro. Hoy siempre cero —no hay abonos—, pero se lee de la suma. */
  pagado: number;
  /** Lo que falta para saldarla. Es lo que se va a cobrar. */
  falta: number;
  /** ISO-8601 con Z. La edad se calcula contra el reloj de quien mira. */
  creadaEn: string;
}

/*
 * `filaDeCuentaAbiertaSchema` y no `filaDeCuentaSchema` porque ese nombre ya
 * existe en `caja.ts` y ahi "cuenta" es del verbo CONTAR: cuantas ordenes del
 * dia no tienen turno. Dos cosas sin nada que ver con el mismo nombre corto,
 * que en español se prestan a confusion. El apellido lo lleva la que llego
 * despues.
 */
export const filaDeCuentaAbiertaSchema = z
  .object({
    id: idSchema,
    device_id: z.string(),
    seq: z.number().int(),
    order_type: orderTypeSchema,
    customer_name: z.string().nullable(),
    total: z.number().int(),
    pagado: z.number().int(),
    created_at: z.string()
  })
  .transform(
    (f): CuentaAbierta => ({
      id: f.id,
      numero: numeroVisible(f.device_id, f.seq),
      tipo: f.order_type,
      cliente: f.customer_name,
      total: f.total,
      pagado: f.pagado,
      falta: f.total - f.pagado,
      creadaEn: f.created_at
    })
  );

/**
 * LA MISMA CUENTA, YA EN DOMINIO.
 *
 * El puente valida dos veces la misma fila, una en cada proceso, y el segundo
 * no puede usar un schema con `transform`: espera `{ device_id, seq }` y le
 * llega `{ numero }`. Ver la nota larga de `ordenDelTableroSchema` — el
 * tablero de ordenes estuvo vacio desde F4 por exactamente esto.
 */
export const cuentaAbiertaSchema: z.ZodType<CuentaAbierta, CuentaAbierta> = z.object({
  id: idSchema,
  numero: z.string(),
  tipo: orderTypeSchema,
  cliente: z.string().nullable(),
  total: z.number().int(),
  pagado: z.number().int(),
  falta: z.number().int(),
  creadaEn: z.string()
});
