/**
 * EL MOTOR DE PROMOCIONES: carrito + promos + instante → descuentos resueltos.
 *
 * Funcion pura, sin React, sin red, sin base de datos (README 5.16). Corre
 * offline como todo lo demas, y devuelve filas de `OrderDiscount` con el monto
 * YA RESUELTO — nunca la regla. Si mañana el dueño edita o borra la promo, las
 * ordenes viejas conservan sus numeros reales; recalcular el historico contra
 * las reglas de hoy es como se falsifican los reportes sin querer.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LAS TRES REGLAS QUE HACEN QUE NO DE SORPRESAS (README 5.16).
 *
 * 1. DETERMINISTA. Se ordena por `priority` y despues por `id`, y las unidades
 *    que se regalan se eligen con un desempate estable. El mismo carrito
 *    produce SIEMPRE el mismo resultado: si no, dos cajeros ven totales
 *    distintos por el mismo pedido y nadie puede reproducir el problema
 *    despues.
 *
 * 2. SE GUARDA EL MONTO, NUNCA LA REGLA. Ver arriba.
 *
 * 3. EL TOTAL NUNCA BAJA DE CERO, apilando lo que se apile. Y cuando hay que
 *    recortar, se recorta el MONTO de la ultima promo en vez de tirar la fila:
 *    `discount_total == Σ OrderDiscount.amount` es un invariante de la lista
 *    corta, y una fila descartada lo rompe.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * QUE SIGNIFICA `stackable`, dicho como una sola frase: una promo no apilable
 * no convive con ninguna otra. En la practica, recorriendo en orden:
 *
 *   - la primera que descuenta algo y NO es apilable, si todavia no se aplico
 *     nada, se aplica sola y termina la evaluacion;
 *   - si ya se aplico algo, la no apilable se saltea: no combina;
 *   - las apilables se van sumando.
 *
 * Asi `priority` significa lo que parece: la que va primero es la que manda.
 */
import { percentDiscountAmount } from '../money.js';
import type { Colones } from '../money.js';
import { relojDelNegocio } from '../time.js';
import type {
  Promotion,
  PromotionCartLine,
  PromotionRule,
  ResolvedDiscount,
  Scope
} from './types.js';

/* ==========================================================================
   VIGENCIA.
   ========================================================================== */

/**
 * Si la promo esta viva en este instante.
 *
 * LA FRANJA HORARIA Y EL DIA DE LA SEMANA SE MIRAN CONTRA LA HORA DEL NEGOCIO,
 * no contra UTC. "20% en bebidas los martes de 2 a 5" evaluado en UTC corre
 * seis horas: a las 8 de la noche de un lunes en Bagaces ya es martes en
 * Londres, y la promo se activaria un dia antes.
 *
 * Las fechas de `startsAt` y `endsAt` si son instantes absolutos —ISO-8601 con
 * Z, como todo instante del proyecto (README 5.5)— y se comparan como tales.
 *
 * LOS DOS BORDES SON INCLUSIVOS. Una promo que arranca a las 14:00 aplica a las
 * 14:00 en punto, y una que termina a las 17:00 aplica a las 17:00 en punto.
 * Un `<` de mas en cualquiera de los dos lados deja al cliente del borde sin su
 * descuento, y ese es el que reclama.
 */
export function estaVigente(promo: Promotion, ahora: Date): boolean {
  if (!promo.active) return false;

  const t = ahora.getTime();
  if (promo.startsAt !== undefined) {
    const desde = Date.parse(promo.startsAt);
    if (!Number.isNaN(desde) && t < desde) return false;
  }
  if (promo.endsAt !== undefined) {
    const hasta = Date.parse(promo.endsAt);
    if (!Number.isNaN(hasta) && t > hasta) return false;
  }

  const reloj = relojDelNegocio(ahora);
  if (promo.daysOfWeek !== undefined && !promo.daysOfWeek.includes(reloj.diaDeLaSemana)) {
    return false;
  }

  return enLaFranja(reloj.hhmm, promo.startTime, promo.endTime);
}

/**
 * Si 'HH:MM' cae en la franja. Comparadas como texto: con ceros adelante, el
 * orden alfabetico y el del reloj son el mismo.
 *
 * UNA FRANJA QUE CRUZA LA MEDIANOCHE se reconoce por venir al reves —de 22:00 a
 * 02:00— y se lee como "desde las diez de la noche O hasta las dos". Con la
 * comparacion ingenua esa franja no aplicaria NUNCA, y una promo que no se
 * activa jamas es la clase de falla que nadie reporta: se supone que no habia
 * clientes.
 */
function enLaFranja(hhmm: string, desde?: string, hasta?: string): boolean {
  if (desde === undefined && hasta === undefined) return true;
  if (desde === undefined) return hasta !== undefined && hhmm <= hasta;
  if (hasta === undefined) return hhmm >= desde;
  if (desde <= hasta) return hhmm >= desde && hhmm <= hasta;
  return hhmm >= desde || hhmm <= hasta;
}

/* ==========================================================================
   LO QUE ALCANZA CADA REGLA.
   ========================================================================== */

const alcanza = (linea: PromotionCartLine, scope: Scope): boolean => {
  if (scope.on === 'order') return true;
  if (scope.on === 'products') return scope.ids.includes(linea.productId);
  return scope.ids.includes(linea.categoryId);
};

const totalDeLinea = (l: PromotionCartLine): Colones => l.qty * l.unitPriceWithVariants;

const subtotalDe = (lineas: readonly PromotionCartLine[]): Colones =>
  lineas.reduce((suma, l) => suma + totalDeLinea(l), 0);

/**
 * Las lineas ordenadas por id.
 *
 * Es lo que hace que el resultado no dependa de en que orden se toco el
 * catalogo: dos carritos con los mismos productos agregados al reves producen
 * los mismos descuentos, en el mismo orden.
 */
const enOrden = (lineas: readonly PromotionCartLine[]): PromotionCartLine[] =>
  [...lineas].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/* ==========================================================================
   LOS CUATRO TIPOS.
   ========================================================================== */

/**
 * 2x1, 3x2 y sus parientes.
 *
 * Se cuentan las unidades de TODAS las lineas de los productos de la promo
 * juntas: dos batidos en dos lineas distintas —porque uno lleva "grande"— son
 * dos unidades para el 2x1, y contarlos por linea dejaria al cliente sin su
 * descuento por haber pedido distinto.
 *
 * SE REGALA LA UNIDAD MAS BARATA, COMPLETA CON SUS VARIANTES (README 5.16). Un
 * batido de ¢1 600 con "grande" de ¢300 se regala por ¢1 900, no por ¢1 600. La
 * alternativa obligaba al cajero a explicar en el mostrador por que lo gratis
 * costaba ¢300; esta es la regla que el cliente ya entiende por "lleve dos,
 * pague uno".
 */
function llevaXPagaY(
  lineas: readonly PromotionCartLine[],
  regla: Extract<PromotionRule, { kind: 'buy_x_get_y' }>,
  promotionId: string
): ResolvedDiscount[] {
  if (regla.buyQty <= 0 || regla.freeQty <= 0) return [];

  const suyas = enOrden(lineas).filter((l) => regla.productIds.includes(l.productId));
  const cuantas = suyas.reduce((suma, l) => suma + l.qty, 0);

  const grupos = Math.floor(cuantas / regla.buyQty);
  // Nunca se regala mas de lo que hay: un 2x3 mal configurado no puede terminar
  // regalando unidades que el cliente no lleva.
  const libres = Math.min(grupos * regla.freeQty, cuantas);
  if (libres === 0) return [];

  // Una entrada por unidad, y el desempate por id de linea para que dos
  // unidades del mismo precio se elijan siempre en el mismo orden.
  const unidades = suyas.flatMap((l) =>
    Array.from({ length: l.qty }, () => ({ id: l.id, precio: l.unitPriceWithVariants }))
  );
  unidades.sort((a, b) => a.precio - b.precio || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const porLinea = new Map<string, Colones>();
  for (const unidad of unidades.slice(0, libres)) {
    porLinea.set(unidad.id, (porLinea.get(unidad.id) ?? 0) + unidad.precio);
  }

  // Un descuento POR LINEA y no uno suelto de la orden: es lo que permite
  // preguntar despues cuanto se regalo de cada producto.
  return [...porLinea.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([lineaId, monto]) => ({
      orderItemId: lineaId,
      kind: 'amount' as const,
      value: monto,
      reason: '2x1' as const,
      amount: monto,
      promotionId
    }));
}

/** Un porcentaje. Sobre la orden entera es una fila; sobre lineas, una por linea. */
function porcentaje(
  lineas: readonly PromotionCartLine[],
  regla: Extract<PromotionRule, { kind: 'percent_off' }>,
  promotionId: string
): ResolvedDiscount[] {
  if (regla.percent <= 0) return [];
  const tope = Math.min(100, regla.percent);

  if (regla.scope.on === 'order') {
    const monto = percentDiscountAmount(subtotalDe(lineas), tope);
    return monto === 0
      ? []
      : [
          {
            kind: 'percent' as const,
            value: tope,
            reason: 'promo' as const,
            amount: monto,
            promotionId
          }
        ];
  }

  return enOrden(lineas)
    .filter((l) => alcanza(l, regla.scope))
    .map((l) => ({
      orderItemId: l.id,
      kind: 'percent' as const,
      value: tope,
      reason: 'promo' as const,
      amount: percentDiscountAmount(totalDeLinea(l), tope),
      promotionId
    }))
    .filter((d) => d.amount > 0);
}

/**
 * "¢500 menos en compras sobre ¢5 000".
 *
 * SE APLICA UNA VEZ, NO POR LINEA, y por eso sale sin `orderItemId` aunque el
 * alcance sean productos: un monto fijo repartido entre las lineas que alcanza
 * seria un descuento distinto segun cuantas lineas tenga el carrito, que no es
 * lo que dice la promo.
 *
 * El alcance igual importa: limita CUANTO se puede descontar. Un "¢500 menos en
 * bebidas" sobre un carrito con ¢300 de bebidas descuenta ¢300, no ¢500.
 */
function montoFijo(
  lineas: readonly PromotionCartLine[],
  regla: Extract<PromotionRule, { kind: 'amount_off' }>,
  promotionId: string
): ResolvedDiscount[] {
  if (regla.amount <= 0) return [];
  const base = subtotalDe(lineas.filter((l) => alcanza(l, regla.scope)));
  const monto = Math.min(regla.amount, base);
  if (monto === 0) return [];

  return [
    {
      kind: 'amount' as const,
      value: regla.amount,
      reason: 'promo' as const,
      amount: monto,
      promotionId
    }
  ];
}

/**
 * El combo: "casado + fresco por ¢3 500".
 *
 * SOLO SI ESTAN TODOS. Faltando uno no hay combo, y descontar la diferencia
 * igual seria regalarle al cliente el precio del combo por media compra.
 *
 * Se arman tantos combos como permita el producto que menos unidades tenga, y
 * cada combo toma la unidad MAS BARATA de cada producto — la misma regla que el
 * 2x1, para que el mismo carrito no se cobre distinto segun que promo lo tocó.
 * El descuento es lo que sobra sobre el precio del combo, y nunca es negativo:
 * un combo que sale mas caro que sus partes no cobra de mas, simplemente no
 * descuenta.
 */
function combo(
  lineas: readonly PromotionCartLine[],
  regla: Extract<PromotionRule, { kind: 'combo_price' }>,
  promotionId: string
): ResolvedDiscount[] {
  if (regla.productIds.length === 0) return [];

  const porProducto = new Map<string, number[]>();
  for (const l of enOrden(lineas)) {
    if (!regla.productIds.includes(l.productId)) continue;
    const suyas = porProducto.get(l.productId) ?? [];
    for (let i = 0; i < l.qty; i += 1) suyas.push(l.unitPriceWithVariants);
    porProducto.set(l.productId, suyas);
  }

  if (porProducto.size !== new Set(regla.productIds).size) return [];

  for (const precios of porProducto.values()) precios.sort((a, b) => a - b);
  const combos = Math.min(...[...porProducto.values()].map((p) => p.length));

  let monto = 0;
  for (let i = 0; i < combos; i += 1) {
    const suelto = [...porProducto.values()].reduce((suma, precios) => suma + (precios[i] ?? 0), 0);
    monto += Math.max(0, suelto - regla.price);
  }
  if (monto === 0) return [];

  return [
    {
      kind: 'amount' as const,
      value: regla.price,
      reason: 'promo' as const,
      amount: monto,
      promotionId
    }
  ];
}

/** Lo que descontaria una promo sola, sin mirar a las demas. */
export function loQueDescuenta(
  lineas: readonly PromotionCartLine[],
  promo: Promotion
): ResolvedDiscount[] {
  switch (promo.rule.kind) {
    case 'buy_x_get_y':
      return llevaXPagaY(lineas, promo.rule, promo.id);
    case 'percent_off':
      return porcentaje(lineas, promo.rule, promo.id);
    case 'amount_off':
      return montoFijo(lineas, promo.rule, promo.id);
    case 'combo_price':
      return combo(lineas, promo.rule, promo.id);
  }
}

/* ==========================================================================
   Y LA EVALUACION ENTERA.
   ========================================================================== */

/** El orden de evaluacion: `priority` y despues `id`. El 1 va antes que el 2. */
export function enOrdenDeEvaluacion(promociones: readonly Promotion[]): Promotion[] {
  return [...promociones].sort(
    (a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export function applyPromotions(
  cart: readonly PromotionCartLine[],
  promotions: readonly Promotion[],
  now: Date
): readonly ResolvedDiscount[] {
  const subtotal = subtotalDe(cart);
  if (subtotal === 0) return [];

  const resueltos: ResolvedDiscount[] = [];

  for (const promo of enOrdenDeEvaluacion(promotions)) {
    if (!estaVigente(promo, now)) continue;

    // Una no apilable que llega cuando ya se aplico algo, no combina.
    if (!promo.stackable && resueltos.length > 0) continue;

    const suyos = loQueDescuenta(cart, promo);
    if (suyos.length === 0) continue;

    resueltos.push(...suyos);
    // Una no apilable que si entro se lleva la evaluacion entera.
    if (!promo.stackable) break;
  }

  return recortarHasta(resueltos, subtotal);
}

/**
 * QUE PASA CUANDO LAS PROMOS SUMAN MAS QUE LA CUENTA.
 *
 * Se exporta porque el carrito la necesita con OTRO tope: ahi tambien hay
 * descuentos puestos a mano, que el evaluador no ve, y lo que las promos pueden
 * ocupar es lo que sobra despues de esos.
 *
 * El total no puede ser negativo, pero tampoco se puede tirar una fila: los
 * reportes suman `OrderDiscount.amount` y `discount_total == Σ amount` es un
 * invariante de la lista corta. Asi que se recorta el MONTO, empezando por la
 * ultima —la de menor prioridad, la que el dueño puso despues— hasta que la
 * suma entre. Las que quedan en cero si se van: una fila de ¢0 no dice nada y
 * ensucia el ticket.
 */
export function recortarHasta(
  descuentos: readonly ResolvedDiscount[],
  tope: Colones
): ResolvedDiscount[] {
  const total = descuentos.reduce((suma, d) => suma + d.amount, 0);
  if (total <= tope) return [...descuentos];

  let sobra = total - tope;
  const recortados = [...descuentos];
  for (let i = recortados.length - 1; i >= 0 && sobra > 0; i -= 1) {
    const d = recortados[i];
    if (d === undefined) continue;
    const quita = Math.min(d.amount, sobra);
    recortados[i] = { ...d, amount: d.amount - quita };
    sobra -= quita;
  }
  return recortados.filter((d) => d.amount > 0);
}
