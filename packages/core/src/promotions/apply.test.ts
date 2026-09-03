import { describe, expect, it } from 'vitest';
import { applyPromotions, enOrdenDeEvaluacion, estaVigente } from './apply.js';
import type { Promotion, PromotionCartLine, PromotionRule } from './types.js';

/**
 * EL MOTOR DE PROMOCIONES (TESTING capa 1).
 *
 * La lista entera de TESTING §3, y el de determinismo es el mas importante: si
 * dos evaluaciones del mismo carrito dan totales distintos, dos cajeros cobran
 * distinto por el mismo pedido y nadie puede reproducir el problema despues.
 */

const BATIDO = 'p-batido';
const CAFE = 'p-cafe';
const CASADO = 'p-casado';
const FRESCO = 'p-fresco';
const BEBIDAS = 'c-bebidas';
const COMIDAS = 'c-comidas';

/** Un martes a las 15:00 en Costa Rica = 21:00 UTC. */
const MARTES_3PM = new Date('2026-09-01T21:00:00.000Z');

let cuantas = 0;
const linea = (
  productId: string,
  qty: number,
  precio: number,
  categoryId = BEBIDAS
): PromotionCartLine => {
  cuantas += 1;
  return {
    id: `l-${String(cuantas).padStart(3, '0')}`,
    productId,
    categoryId,
    qty,
    unitPriceWithVariants: precio
  };
};

const promo = (rule: PromotionRule, extra: Partial<Promotion> = {}): Promotion => ({
  id: 'promo-1',
  name: 'La promo',
  active: true,
  priority: 1,
  stackable: true,
  rule,
  ...extra
});

const total = (ds: readonly { amount: number }[]): number =>
  ds.reduce((s, d) => s + d.amount, 0);

describe('lleva x paga y', () => {
  const dosXUno = promo({
    kind: 'buy_x_get_y',
    productIds: [BATIDO],
    buyQty: 2,
    freeQty: 1
  });

  it('con 2 unidades regala 1', () => {
    const d = applyPromotions([linea(BATIDO, 2, 1600)], [dosXUno], MARTES_3PM);
    expect(total(d)).toBe(1600);
  });

  /* Media unidad gratis no existe: el piso es la unidad entera. */
  it('con 3 unidades regala 1, no 1,5', () => {
    const d = applyPromotions([linea(BATIDO, 3, 1600)], [dosXUno], MARTES_3PM);
    expect(total(d)).toBe(1600);
  });

  it('con 4 unidades regala 2', () => {
    const d = applyPromotions([linea(BATIDO, 4, 1600)], [dosXUno], MARTES_3PM);
    expect(total(d)).toBe(3200);
  });

  it('con 1 sola unidad no descuenta nada', () => {
    expect(applyPromotions([linea(BATIDO, 1, 1600)], [dosXUno], MARTES_3PM)).toEqual([]);
  });

  /**
   * SE REGALA LA MAS BARATA, COMPLETA CON SUS VARIANTES (README 5.16).
   *
   * Un batido de ¢1 600 y uno "grande" de ¢1 900: se regala el de ¢1 600. Y lo
   * que se regala es la unidad ENTERA — la alternativa, descontar solo el
   * precio base, obliga al cajero a explicar en el mostrador por que lo gratis
   * costaba ¢300.
   */
  it('regala la unidad mas barata, entera', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 1900), linea(BATIDO, 1, 1600)],
      [dosXUno],
      MARTES_3PM
    );
    expect(total(d)).toBe(1600);
  });

  /* Dos lineas del mismo producto —una con variante— son dos unidades para el
     2x1. Contarlas por linea dejaria al cliente sin descuento por haber pedido
     distinto. */
  it('cuenta las unidades de todas las lineas del producto juntas', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 1600), linea(BATIDO, 1, 1900)],
      [dosXUno],
      MARTES_3PM
    );
    expect(total(d)).toBe(1600);
  });

  it('el descuento queda atado a la linea, no a la orden', () => {
    const l = linea(BATIDO, 2, 1600);
    const d = applyPromotions([l], [dosXUno], MARTES_3PM);
    expect(d[0]?.orderItemId).toBe(l.id);
    expect(d[0]?.reason).toBe('2x1');
  });

  it('no toca los productos que no son de la promo', () => {
    const d = applyPromotions(
      [linea(CAFE, 4, 1000), linea(BATIDO, 2, 1600)],
      [dosXUno],
      MARTES_3PM
    );
    expect(total(d)).toBe(1600);
  });

  it('un 3x2 regala una cada tres', () => {
    const tresXDos = promo({
      kind: 'buy_x_get_y',
      productIds: [CAFE],
      buyQty: 3,
      freeQty: 1
    });
    expect(total(applyPromotions([linea(CAFE, 6, 900)], [tresXDos], MARTES_3PM))).toBe(1800);
  });
});

describe('porcentaje', () => {
  it('sobre una categoria no toca los productos de otra', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 1000, BEBIDAS), linea(CASADO, 1, 3000, COMIDAS)],
      [promo({ kind: 'percent_off', scope: { on: 'categories', ids: [BEBIDAS] }, percent: 20 })],
      MARTES_3PM
    );
    expect(total(d)).toBe(200);
  });

  it('sobre la orden entera sale como una sola fila, sin linea', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 1000), linea(CASADO, 1, 3000, COMIDAS)],
      [promo({ kind: 'percent_off', scope: { on: 'order' }, percent: 10 })],
      MARTES_3PM
    );
    expect(d).toHaveLength(1);
    expect(d[0]?.orderItemId).toBeUndefined();
    expect(d[0]?.amount).toBe(400);
  });

  /* El porcentaje se guarda como `value` para poder explicarlo; lo que suman
     los reportes es `amount`, ya redondeado (README 5.15). */
  it('guarda el porcentaje y el monto resuelto', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 1695)],
      [promo({ kind: 'percent_off', scope: { on: 'order' }, percent: 10 })],
      MARTES_3PM
    );
    expect(d[0]).toMatchObject({ kind: 'percent', value: 10, amount: 170 });
  });
});

describe('monto fijo', () => {
  /* SE APLICA UNA VEZ, NO POR LINEA. */
  it('sobre la orden se aplica una sola vez', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 3000), linea(CAFE, 1, 3000)],
      [promo({ kind: 'amount_off', scope: { on: 'order' }, amount: 500 })],
      MARTES_3PM
    );
    expect(d).toHaveLength(1);
    expect(total(d)).toBe(500);
  });

  /* El alcance no reparte: limita. Un "¢500 menos en bebidas" sobre ¢300 de
     bebidas descuenta ¢300. */
  it('no descuenta mas de lo que vale su alcance', () => {
    const d = applyPromotions(
      [linea(BATIDO, 1, 300, BEBIDAS), linea(CASADO, 1, 5000, COMIDAS)],
      [promo({ kind: 'amount_off', scope: { on: 'categories', ids: [BEBIDAS] }, amount: 500 })],
      MARTES_3PM
    );
    expect(total(d)).toBe(300);
  });
});

describe('combo', () => {
  const comboRule: PromotionRule = {
    kind: 'combo_price',
    productIds: [CASADO, FRESCO],
    price: 3500
  };

  it('solo aplica si estan todos los productos', () => {
    const sinFresco = applyPromotions(
      [linea(CASADO, 1, 3200, COMIDAS)],
      [promo(comboRule)],
      MARTES_3PM
    );
    expect(sinFresco).toEqual([]);
  });

  it('con los dos, descuenta la diferencia contra el precio del combo', () => {
    const d = applyPromotions(
      [linea(CASADO, 1, 3200, COMIDAS), linea(FRESCO, 1, 800)],
      [promo(comboRule)],
      MARTES_3PM
    );
    expect(total(d)).toBe(500);
  });

  it('dos de cada uno arman dos combos', () => {
    const d = applyPromotions(
      [linea(CASADO, 2, 3200, COMIDAS), linea(FRESCO, 2, 800)],
      [promo(comboRule)],
      MARTES_3PM
    );
    expect(total(d)).toBe(1000);
  });

  /* Un combo mas caro que sus partes no cobra de mas: no descuenta. */
  it('si el combo sale mas caro que suelto, no descuenta', () => {
    const d = applyPromotions(
      [linea(CASADO, 1, 2000, COMIDAS), linea(FRESCO, 1, 500)],
      [promo(comboRule)],
      MARTES_3PM
    );
    expect(d).toEqual([]);
  });
});

describe('vigencia', () => {
  const veinte = promo({ kind: 'percent_off', scope: { on: 'order' }, percent: 20 });
  const carrito = [linea(BATIDO, 1, 1000)];

  it('una promo inactiva no aplica', () => {
    expect(applyPromotions(carrito, [{ ...veinte, active: false }], MARTES_3PM)).toEqual([]);
  });

  it('fuera del rango de fechas no aplica', () => {
    const vieja = { ...veinte, endsAt: '2026-08-31T23:59:59.000Z' };
    expect(applyPromotions(carrito, [vieja], MARTES_3PM)).toEqual([]);
  });

  it('el dia de la semana equivocado no aplica', () => {
    // MARTES_3PM es martes: pedir solo lunes (1) la deja afuera.
    expect(applyPromotions(carrito, [{ ...veinte, daysOfWeek: [1] }], MARTES_3PM)).toEqual([]);
  });

  it('fuera de la franja horaria no aplica', () => {
    const deDosACinco = { ...veinte, startTime: '14:00', endTime: '17:00' };
    const mediodia = new Date('2026-09-01T18:00:00.000Z'); // 12:00 en CR
    expect(applyPromotions(carrito, [deDosACinco], mediodia)).toEqual([]);
  });

  it('en el borde exacto de inicio SI aplica', () => {
    const desdeLasDos = { ...veinte, startTime: '14:00' };
    const dosEnPunto = new Date('2026-09-01T20:00:00.000Z');
    expect(estaVigente(desdeLasDos, dosEnPunto)).toBe(true);
  });

  it('en el borde exacto de fin SI aplica', () => {
    const hastaLasCinco = { ...veinte, endTime: '17:00' };
    const cincoEnPunto = new Date('2026-09-01T23:00:00.000Z');
    expect(estaVigente(hastaLasCinco, cincoEnPunto)).toBe(true);
  });

  /**
   * LA VIGENCIA SE MIDE CON EL RELOJ DEL NEGOCIO, NO CON UTC.
   *
   * A las 8 de la noche de un lunes en Bagaces son las 2 de la mañana del
   * martes en UTC. Una promo "solo martes" evaluada en UTC se activaria esa
   * noche — un dia antes, con el local abierto.
   */
  it('el dia de la semana es el de Costa Rica, no el de UTC', () => {
    const soloMartes = { ...veinte, daysOfWeek: [2] };
    const lunesDeNoche = new Date('2026-09-01T02:00:00.000Z'); // lunes 20:00 en CR
    expect(estaVigente(soloMartes, lunesDeNoche)).toBe(false);
    expect(estaVigente(soloMartes, MARTES_3PM)).toBe(true);
  });

  /* Una franja al reves cruza la medianoche. Sin esto no aplicaria nunca, y una
     promo que no se activa jamas es la falla que nadie reporta. */
  it('una franja de 22:00 a 02:00 aplica a las once de la noche', () => {
    const nocturna = { ...veinte, startTime: '22:00', endTime: '02:00' };
    const onceDeLaNoche = new Date('2026-09-02T05:00:00.000Z'); // 23:00 CR del martes
    expect(estaVigente(nocturna, onceDeLaNoche)).toBe(true);
    expect(estaVigente(nocturna, MARTES_3PM)).toBe(false);
  });
});

describe('combinaciones', () => {
  const carrito = [linea(BATIDO, 2, 1000, BEBIDAS), linea(CASADO, 1, 4000, COMIDAS)];

  const diez = promo(
    { kind: 'percent_off', scope: { on: 'order' }, percent: 10 },
    { id: 'a', priority: 1 }
  );
  const quinientos = promo(
    { kind: 'amount_off', scope: { on: 'order' }, amount: 500 },
    { id: 'b', priority: 2 }
  );

  it('dos apilables se aplican las dos', () => {
    const d = applyPromotions(carrito, [diez, quinientos], MARTES_3PM);
    expect(d).toHaveLength(2);
    expect(total(d)).toBe(600 + 500);
  });

  it('una no apilable con la prioridad mas alta se aplica sola', () => {
    const sola = { ...diez, stackable: false };
    const d = applyPromotions(carrito, [sola, quinientos], MARTES_3PM);
    expect(d).toHaveLength(1);
    expect(d[0]?.promotionId).toBe('a');
  });

  /* Una no apilable que llega cuando ya se aplico algo no combina: se saltea. */
  it('una no apilable detras de una apilable no entra', () => {
    const noApila = { ...quinientos, stackable: false };
    const d = applyPromotions(carrito, [diez, noApila], MARTES_3PM);
    expect(d).toHaveLength(1);
    expect(d[0]?.promotionId).toBe('a');
  });

  it('el orden de evaluacion es priority y despues id', () => {
    const orden = enOrdenDeEvaluacion([
      { ...diez, id: 'z', priority: 2 },
      { ...diez, id: 'a', priority: 2 },
      { ...diez, id: 'm', priority: 1 }
    ]);
    expect(orden.map((p) => p.id)).toEqual(['m', 'a', 'z']);
  });

  /**
   * EL TEST MAS IMPORTANTE. Si dos evaluaciones del mismo carrito dan totales
   * distintos, dos cajeros cobran distinto por el mismo pedido.
   */
  it('el mismo carrito produce SIEMPRE el mismo resultado', () => {
    const promos = [diez, quinientos];
    const una = applyPromotions(carrito, promos, MARTES_3PM);
    const otra = applyPromotions(carrito, promos, MARTES_3PM);
    expect(otra).toEqual(una);
  });

  it('el orden en que se agregaron los productos no altera el resultado', () => {
    const promos = [diez, quinientos];
    const derecho = applyPromotions(carrito, promos, MARTES_3PM);
    const alReves = applyPromotions([...carrito].reverse(), promos, MARTES_3PM);
    expect(alReves).toEqual(derecho);
  });

  it('el orden en que llegan las promos tampoco', () => {
    const derecho = applyPromotions(carrito, [diez, quinientos], MARTES_3PM);
    const alReves = applyPromotions(carrito, [quinientos, diez], MARTES_3PM);
    expect(alReves).toEqual(derecho);
  });

  /**
   * EL TOTAL NUNCA BAJA DE CERO, y las filas siguen sumando el descuento: se
   * recorta el MONTO de la ultima, no se tira la fila. `discount_total == Σ
   * OrderDiscount.amount` es un invariante de la lista corta.
   */
  it('promos que suman mas que el subtotal se recortan al subtotal', () => {
    const chico = [linea(BATIDO, 1, 1000)];
    const mucho = promo(
      { kind: 'amount_off', scope: { on: 'order' }, amount: 900 },
      { id: 'a', priority: 1 }
    );
    const masTodavia = promo(
      { kind: 'amount_off', scope: { on: 'order' }, amount: 900 },
      { id: 'b', priority: 2 }
    );

    const d = applyPromotions(chico, [mucho, masTodavia], MARTES_3PM);
    expect(total(d)).toBe(1000);
    // La de mayor prioridad conserva su monto; la otra es la que se recorta.
    expect(d[0]).toMatchObject({ promotionId: 'a', amount: 900 });
    expect(d[1]).toMatchObject({ promotionId: 'b', amount: 100 });
  });

  it('una fila que queda en cero al recortar no se emite', () => {
    const chico = [linea(BATIDO, 1, 500)];
    const d = applyPromotions(
      chico,
      [
        promo({ kind: 'amount_off', scope: { on: 'order' }, amount: 500 }, { id: 'a', priority: 1 }),
        promo({ kind: 'amount_off', scope: { on: 'order' }, amount: 300 }, { id: 'b', priority: 2 })
      ],
      MARTES_3PM
    );
    expect(d).toHaveLength(1);
    expect(total(d)).toBe(500);
  });

  /**
   * LA MISMA PROMO NO TOCA DOS VECES LA MISMA LINEA.
   *
   * El evaluador no ve los descuentos manuales —no estan en el carrito que
   * recibe— asi que lo que puede garantizar es esto: una promo emite como mucho
   * una fila por linea. Lo otro lo cuida la pantalla, que vuelve a evaluar
   * desde cero en cada cambio en vez de acumular.
   */
  it('una promo emite como mucho una fila por linea', () => {
    const dosXUno = promo({
      kind: 'buy_x_get_y',
      productIds: [BATIDO],
      buyQty: 2,
      freeQty: 1
    });
    const d = applyPromotions([linea(BATIDO, 6, 1000)], [dosXUno], MARTES_3PM);
    const porLinea = d.map((x) => `${x.promotionId}|${x.orderItemId ?? ''}`);
    expect(new Set(porLinea).size).toBe(porLinea.length);
  });

  it('un carrito vacio no descuenta nada', () => {
    expect(applyPromotions([], [diez], MARTES_3PM)).toEqual([]);
  });
});
