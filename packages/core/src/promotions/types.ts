/**
 * EL CONTRATO DEL MOTOR DE PROMOCIONES.
 *
 * Se congela en F1 aunque el evaluador llegue en F5 (README 9): es la frontera
 * entre A, que escribe `applyPromotions`, y B, que escribe la pantalla donde el
 * dueño configura las promos. Si el tipo no existe hoy, los dos esperan.
 *
 * LISTA CERRADA DE TIPOS, NO UN MOTOR DE REGLAS GENERICO. Existen y funcionan
 * —json-rules-engine, json-logic-js, CEL— y ninguna es mala. No se usan por
 * tres razones (README 5.16):
 *
 *   1. El dueño no va a escribir JSON. Necesita una pantalla, y una pantalla
 *      solo puede ofrecer lo que sabe dibujar: una lista cerrada de tipos.
 *   2. "¿Por que esta orden tiene ¢500 menos?" Con cuatro tipos se responde
 *      leyendo el `reason` y la promo. Con condiciones arbitrarias se depura un
 *      arbol.
 *   3. Un espacio de reglas arbitrario no se puede probar. Cuatro tipos si.
 *
 * Cuando aparezca un quinto caso real, se agrega una variante a la union y el
 * compilador señala cada lugar que hay que tocar. Eso es la ventaja concreta de
 * la union sobre el JSON.
 */
import type { Colones } from '../money.js';

/** Sobre que aplica la regla. */
export type Scope =
  | { on: 'order' }
  | { on: 'products'; ids: readonly string[] }
  | { on: 'categories'; ids: readonly string[] };

/**
 * Los cuatro tipos cubren 2x1, 3x2, "20% en bebidas los martes", "¢500 menos en
 * compras sobre ¢5000" y los combos.
 */
export type PromotionRule =
  | { kind: 'buy_x_get_y'; productIds: readonly string[]; buyQty: number; freeQty: number }
  | { kind: 'percent_off'; scope: Scope; percent: number }
  | { kind: 'amount_off'; scope: Scope; amount: Colones }
  | { kind: 'combo_price'; productIds: readonly string[]; price: Colones };

export interface Promotion {
  id: string;
  /** Lo que ve el cajero: "2x1 en batidos". */
  name: string;
  active: boolean;
  /** ISO-8601 con Z, como todo instante del proyecto (README 5.5). */
  startsAt?: string;
  endsAt?: string;
  /** 0 = domingo, como getDay(). "Solo martes" es [2]. */
  daysOfWeek?: readonly number[];
  /** 'HH:MM' en hora local del negocio. "Solo de 2 a 5". */
  startTime?: string;
  endTime?: string;
  /**
   * Orden de evaluacion. El desempate es por `id`, y entre los dos hacen que la
   * evaluacion sea DETERMINISTA: el mismo carrito produce siempre el mismo
   * resultado. Sin eso, dos cajeros ven totales distintos por el mismo pedido.
   */
  priority: number;
  stackable: boolean;
  rule: PromotionRule;
}

/**
 * La firma del evaluador que llega en F5. Vive aca desde F1 para que la
 * pantalla de B se escriba contra ella.
 *
 * Devuelve filas de OrderDiscount con el monto YA RESUELTO — nunca la regla. Si
 * mañana el dueño edita o borra la promo, las ordenes viejas conservan sus
 * numeros reales; recalcular el historico contra las reglas de hoy es como se
 * falsifican los reportes sin querer.
 */
export type ApplyPromotions = (
  cart: readonly PromotionCartLine[],
  promotions: readonly Promotion[],
  now: Date
) => readonly ResolvedDiscount[];

/** Lo minimo que el evaluador necesita saber de una linea del carrito. */
export interface PromotionCartLine {
  /**
   * EL ID DE LA LINEA, y es lo unico que este contrato no tenia cuando se
   * congelo en F1.
   *
   * Se agrego al escribir el evaluador (F5) porque sin el, un 2x1 no se puede
   * atribuir: `ResolvedDiscount.orderItemId` existe justamente para decir de
   * que linea es el descuento, y no habia forma de llenarlo. Un descuento de
   * linea que sale como descuento de la orden entera cuadra igual en el total y
   * deja sin respuesta la pregunta que el README 5.16 dice que hay que poder
   * contestar: "¿cuanto regale en 2x1, y de que?".
   *
   * Ademas es el desempate que hace determinista la eleccion de la unidad que
   * se regala cuando dos valen lo mismo.
   */
  id: string;
  productId: string;
  categoryId: string;
  qty: number;
  /**
   * Lo que vale UNA unidad con sus variantes. Es lo que se regala en un 2x1:
   * un batido de ¢1600 con "grande" de ¢300 se regala por ¢1900, no por ¢1600.
   * La alternativa obligaba al cajero a explicar en el mostrador por que lo
   * gratis costaba ¢300 (README 5.16).
   */
  unitPriceWithVariants: Colones;
}

export interface ResolvedDiscount {
  /** Nulo si el descuento es de la orden entera y no de una linea. */
  orderItemId?: string;
  kind: 'amount' | 'percent';
  /** El monto o el porcentaje tal como se configuro, para poder explicarlo. */
  value: number;
  reason: '2x1' | 'promo' | 'cortesia' | 'ajuste';
  /** Ya redondeado a colones enteros (README 5.15). Este es el dato. */
  amount: Colones;
  promotionId: string;
}
