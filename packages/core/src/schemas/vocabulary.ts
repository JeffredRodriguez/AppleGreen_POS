/**
 * EL VOCABULARIO CERRADO.
 *
 * Las listas del README 7, tal como las define el demo. Son cerradas a
 * proposito: un `order_source` que llega con un valor nuevo no es un dato
 * curioso, es un bug de otra version escribiendo en la misma base.
 *
 * Zod en toda frontera —IPC, respuestas de red, datos leidos de SQLite— y los
 * tipos alcanzan dentro del proceso (README 11). Estos schemas son esa
 * frontera, y los mismos corren en el cliente y en el servidor.
 *
 * `ORDER_STATUSES` no se repite aca: se importa de transitions.ts, que es donde
 * vive la tabla que dice a donde puede ir cada estado. Dos listas de estados
 * serian dos verdades sobre lo mismo.
 */
import { z } from 'zod';
import { ORDER_STATUSES } from '../transitions.js';
import { ROLES } from '../roles.js';

/** De donde entro la orden. Hoy solo 'admin' y 'kiosk'; los otros dos ya existen. */
export const ORDER_SOURCES = ['kiosk', 'admin', 'web', 'app'] as const;
export const ORDER_TYPES = ['dine_in', 'pickup', 'delivery'] as const;
export const PAYMENT_METHODS = ['cash', 'sinpe', 'card'] as const;

/**
 * El signo lo lleva el monto, garantizado por un CHECK en la base: 'add' es
 * positivo, 'drop' y 'payout' son negativos. Asi el total del turno es
 * `sum(amount)` y no un `case` por tipo repetido en cada consulta (README 7).
 */
export const CASH_MOVEMENT_KINDS = ['add', 'drop', 'payout'] as const;

export const DISCOUNT_KINDS = ['amount', 'percent'] as const;
/** Motivo tipificado, no texto libre: es lo que hace contable un descuento. */
export const DISCOUNT_REASONS = ['2x1', 'promo', 'cortesia', 'ajuste'] as const;

export const orderSourceSchema = z.enum(ORDER_SOURCES);
export const orderTypeSchema = z.enum(ORDER_TYPES);
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const cashMovementKindSchema = z.enum(CASH_MOVEMENT_KINDS);
export const discountKindSchema = z.enum(DISCOUNT_KINDS);
export const discountReasonSchema = z.enum(DISCOUNT_REASONS);
export const roleSchema = z.enum(ROLES);

/**
 * UN MONTO DE DINERO.
 *
 * Entero de colones, siempre (README 5.15). Este schema es la razon por la que
 * un `real` no puede colarse desde el motor de sync, que solo ofrece `text`,
 * `integer` y `real` como tipos locales y no impide guardar dinero en el malo.
 *
 * `z.int()` rechaza 1695.5 en vez de truncarlo: truncar seria perder un colon
 * en silencio, que es exactamente lo que el arqueo no puede explicar despues.
 */
/*
 * LOS MENSAJES VAN EN ESPAÑOL PORQUE LOS LEE UNA PERSONA.
 *
 * Zod trae los suyos —"Too small: expected number to be >=0"— y esos llegaban
 * tal cual a la pantalla de productos cuando alguien escribía una letra en el
 * precio. Un mensaje que no está en el idioma de quien lo lee no es un mensaje:
 * es un ruido que hay que ir a preguntar.
 *
 * Se escriben acá, en el vocabulario, y no en cada formulario: el mismo schema
 * lo usan la pantalla, el puente y el motor de sync, y los tres tienen que
 * decir lo mismo.
 */
export const colonesSchema = z.int('el monto tiene que ser un número entero de colones');
/** Los montos que nunca pueden ser negativos: precios, totales, pagos. */
export const colonesPositivosSchema = z
  .int('el monto tiene que ser un número entero de colones')
  .nonnegative('el monto no puede ser negativo');

/**
 * Un instante, siempre ISO-8601 con Z. En SQLite no hay tipo fecha y se guarda
 * como texto; si el texto no trae la Z, la misma orden se lee con seis horas de
 * diferencia segun quien la lea (README 5.5).
 */
export const instanteSchema = z.iso.datetime();

/** El dia de negocio materializado: 'YYYY-MM-DD' (README 5.5). */
export const businessDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'business_day va como YYYY-MM-DD');

/**
 * Los ids son UUID v7 generados por el CLIENTE. No es un detalle: ese id ES la
 * clave de idempotencia de todo INSERT, porque no cambia entre reintentos
 * (README 7 y 5.17). Se valida como uuid a secas —la version se garantiza al
 * generarlo, y rechazar un v4 legitimo del historico no ayudaria a nadie.
 */
export const idSchema = z.uuid();

/**
 * Los tipos del vocabulario, para lo que NO cruza una frontera.
 *
 * Adentro del proceso alcanza el tipo (README 11): el carrito no valida cada
 * vez que alguien toca un boton, valida al guardar. Estos salen del schema y no
 * de una union escrita a mano, para que no puedan divergir.
 */
export type OrderSource = z.infer<typeof orderSourceSchema>;
export type OrderType = z.infer<typeof orderTypeSchema>;
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;
export type CashMovementKind = z.infer<typeof cashMovementKindSchema>;
export type DiscountKind = z.infer<typeof discountKindSchema>;
export type DiscountReason = z.infer<typeof discountReasonSchema>;
