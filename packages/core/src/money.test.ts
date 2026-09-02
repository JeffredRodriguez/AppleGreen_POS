import { describe, expect, it } from 'vitest';
import {
  formatearColones,
  lineTotal,
  loQueSeAplica,
  maxDiscountFor,
  orderTotals,
  paymentsBalance,
  percentDiscountAmount,
  subtotalOf,
  sugerenciasDeEfectivo,
  sumOfAmounts,
  unitPriceWithVariants,
  vuelto
} from './money.js';
import type { LineaCobrable } from './money.js';

describe('el calculo de una linea', () => {
  it('multiplica el precio con sus deltas por la cantidad', () => {
    const linea: LineaCobrable = { unitPrice: 2500, variantDeltas: [500, 300], qty: 3 };

    expect(lineTotal(linea)).toBe((2500 + 500 + 300) * 3);
  });

  it('no aporta nada con cantidad cero', () => {
    expect(lineTotal({ unitPrice: 2500, qty: 0 })).toBe(0);
  });

  it('no deja la linea bajo cero con un delta negativo mas grande que el precio', () => {
    const linea: LineaCobrable = { unitPrice: 500, variantDeltas: [-900], qty: 2 };

    expect(lineTotal(linea)).toBe(0);
  });

  it('cobra la unidad con sus variantes, que es lo que registra un 2x1', () => {
    const linea: LineaCobrable = { unitPrice: 2500, variantDeltas: [800, -300], qty: 4 };

    // Lo que se regala no es el precio de lista: es esta unidad, con lo que le
    // agregaron encima (README 5.16).
    expect(unitPriceWithVariants(linea)).toBe(3000);
  });

  it('rechaza un precio que no es entero antes de que llegue al libro de ventas', () => {
    expect(() => lineTotal({ unitPrice: 1695.5, qty: 1 })).toThrow(RangeError);
  });
});

describe('el subtotal', () => {
  const lineas: LineaCobrable[] = [
    { unitPrice: 2500, variantDeltas: [500], qty: 2 },
    { unitPrice: 1600, qty: 1 },
    { unitPrice: 350, variantDeltas: [-50], qty: 3 }
  ];

  it('es la suma de los totales de linea', () => {
    expect(subtotalOf(lineas)).toBe(6000 + 1600 + 900);
  });

  it('no cambia si se reordenan las lineas', () => {
    const alReves = [...lineas].reverse();

    expect(subtotalOf(alReves)).toBe(subtotalOf(lineas));
  });

  it('cumple el invariante Σ line_total == subtotal', () => {
    const suma = lineas.reduce((acc, l) => acc + lineTotal(l), 0);

    expect(subtotalOf(lineas)).toBe(suma);
  });
});

describe('los descuentos', () => {
  it('aplica un descuento por monto tal cual', () => {
    const totales = orderTotals([{ unitPrice: 5000, qty: 1 }], [1200]);

    expect(totales.discountTotal).toBe(1200);
    expect(totales.total).toBe(3800);
  });

  it('redondea el porcentaje al colon mas cercano al aplicarlo', () => {
    // El caso del README: 169,5 no se guarda, se guarda 170.
    expect(percentDiscountAmount(1695, 10)).toBe(170);
  });

  it('devuelve un entero para cualquier porcentaje', () => {
    for (const p of [0, 3, 7, 13, 33, 50, 99, 100]) {
      expect(Number.isInteger(percentDiscountAmount(1695, p))).toBe(true);
    }
  });

  it('cumple el invariante discount_total == Σ amounts', () => {
    const montos = [170, 500, 25];
    const totales = orderTotals([{ unitPrice: 5000, qty: 1 }], montos);

    expect(totales.discountTotal).toBe(sumOfAmounts(montos));
  });

  it('acumula el descuento de linea y el de orden sin contarlos dos veces', () => {
    const lineas: LineaCobrable[] = [
      { unitPrice: 2000, qty: 1 },
      { unitPrice: 3000, qty: 1 }
    ];
    const deLinea = 200;
    const deOrden = percentDiscountAmount(5000, 10);

    const totales = orderTotals(lineas, [deLinea, deOrden]);

    expect(totales.discountTotal).toBe(700);
    expect(totales.total).toBe(4300);
  });

  it('no deja aplicar mas descuento que el subtotal', () => {
    expect(() => orderTotals([{ unitPrice: 1000, qty: 1 }], [1500])).toThrow(RangeError);
  });

  it('dice cuanto queda por descontar antes de dejar aplicar', () => {
    expect(maxDiscountFor(5000, 1200)).toBe(3800);
    expect(maxDiscountFor(5000, 5000)).toBe(0);
    // Nunca negativo: la pantalla pregunta "cuanto puedo", no "cuanto me pase".
    expect(maxDiscountFor(1000, 4000)).toBe(0);
  });

  it('llega a total cero descontando exactamente el subtotal, y no a negativo', () => {
    const totales = orderTotals([{ unitPrice: 4000, qty: 1 }], [4000]);

    expect(totales.total).toBe(0);
  });
});

describe('los totales de la orden', () => {
  it('resta el descuento del subtotal', () => {
    const totales = orderTotals([{ unitPrice: 9900, qty: 1 }], [1900]);

    expect(totales.subtotal).toBe(9900);
    expect(totales.total).toBe(8000);
  });

  it('deja tax_total en cero porque el IVA ya viene en el precio', () => {
    const totales = orderTotals([{ unitPrice: 1695, qty: 3 }], [200]);

    expect(totales.taxTotal).toBe(0);
  });

  it('devuelve solo enteros', () => {
    const totales = orderTotals([{ unitPrice: 1695, variantDeltas: [333], qty: 7 }], [170]);

    for (const monto of Object.values(totales)) {
      expect(Number.isInteger(monto)).toBe(true);
    }
  });
});

describe('los pagos', () => {
  it('cuadran cuando la suma da exactamente el total', () => {
    expect(paymentsBalance([5000, 3000], 8000)).toBe(true);
  });

  it('no cuadran por un solo colon', () => {
    expect(paymentsBalance([5000, 2999], 8000)).toBe(false);
  });

  it('acepta el pago dividido entre efectivo y SINPE', () => {
    const { total } = orderTotals([{ unitPrice: 8000, qty: 1 }]);

    expect(paymentsBalance([3000, 5000], total)).toBe(true);
  });
});

/**
 * Miles de ordenes generadas, como pide TESTING (capa 1).
 *
 * El generador es un LCG con semilla fija y no `Math.random()`: un test de
 * propiedades que falla una vez de cada mil y pasa al reintentarlo enseña al
 * equipo a ignorar el rojo, y entonces ningun test sirve. Con semilla, el caso
 * que falla vuelve a fallar igual.
 */
describe('propiedades sobre mil ordenes generadas', () => {
  const siguiente = (semilla: number) => (semilla * 1664525 + 1013904223) >>> 0;
  const enRango = (semilla: number, tope: number) => semilla % tope;

  it('siempre: Σ pagos == total exacto, total >= 0, y todo monto entero', () => {
    let s = 20260831;
    let revisadas = 0;

    for (let i = 0; i < 1000; i++) {
      const lineas: LineaCobrable[] = [];
      s = siguiente(s);
      const cuantas = 1 + enRango(s, 6);

      for (let j = 0; j < cuantas; j++) {
        s = siguiente(s);
        const unitPrice = 50 + enRango(s, 20000);
        s = siguiente(s);
        const qty = enRango(s, 8);
        s = siguiente(s);
        const cuantosDeltas = enRango(s, 3);
        const variantDeltas: number[] = [];
        for (let k = 0; k < cuantosDeltas; k++) {
          s = siguiente(s);
          variantDeltas.push(enRango(s, 2000) - 700);
        }
        lineas.push({ unitPrice, qty, variantDeltas });
      }

      const subtotal = subtotalOf(lineas);
      s = siguiente(s);
      // Un descuento que nunca se pasa del subtotal, que es la unica forma en
      // que la pantalla lo va a dejar aplicar.
      const descuento = subtotal === 0 ? 0 : enRango(s, subtotal + 1);
      const totales = orderTotals(lineas, [descuento]);

      // El total partido en dos pagos, como una cuenta mitad efectivo mitad SINPE.
      s = siguiente(s);
      const primero = totales.total === 0 ? 0 : enRango(s, totales.total + 1);
      const pagos = [primero, totales.total - primero];

      expect(paymentsBalance(pagos, totales.total)).toBe(true);
      expect(totales.total).toBeGreaterThanOrEqual(0);
      expect(totales.discountTotal).toBe(descuento);
      for (const monto of [...Object.values(totales), ...pagos]) {
        expect(Number.isInteger(monto)).toBe(true);
      }
      revisadas++;
    }

    expect(revisadas).toBe(1000);
  });
});

describe('escribir un monto para una persona', () => {
  it('pone el simbolo y agrupa los miles', () => {
    expect(formatearColones(118800)).toBe('₡118\u00a0800');
    expect(formatearColones(9900)).toBe('₡9\u00a0900');
    expect(formatearColones(500)).toBe('₡500');
  });

  it('cero es cero, no vacio', () => {
    // Un turno que abre sin fondo tiene que decir ₡0, no una celda en blanco.
    expect(formatearColones(0)).toBe('₡0');
  });

  it('una diferencia negativa se ve negativa', () => {
    // El arqueo que no cuadra hacia abajo es el caso que hay que poder leer.
    expect(formatearColones(-10000)).toBe('-₡10\u00a0000');
  });

  it('NO inventa centimos', () => {
    // El dinero es un entero de colones (README 5.15). "₡9 900,00" insinuaria
    // una precision que la base no tiene.
    expect(formatearColones(9900)).not.toContain(',');
  });

  it('un monto que no es entero se rechaza, no se redondea', () => {
    // Redondear al mostrar taparia justo el bug que importa: un `real` que se
    // colo en una columna de dinero.
    expect(() => formatearColones(99.5)).toThrow();
  });
});

/* ==========================================================================
   EL EFECTIVO Y SU VUELTO.
   ========================================================================== */

describe('el vuelto', () => {
  /**
   * EL CASO QUE ROMPIA EL COBRO: ₡5 000 sobre una cuenta de ₡4 950.
   *
   * Antes se registraba el billete entero, la resta daba −50 y la pantalla
   * decia "se paso" con el boton de cobrar apagado — una venta normal que el
   * sistema no dejaba hacer.
   */
  it('un billete mas grande que la cuenta paga la cuenta y devuelve el resto', () => {
    expect(loQueSeAplica(5000, 4950)).toBe(4950);
    expect(vuelto(5000, 4950)).toBe(50);
  });

  it('pagar justo no deja vuelto', () => {
    expect(loQueSeAplica(4950, 4950)).toBe(4950);
    expect(vuelto(4950, 4950)).toBe(0);
  });

  /** Pagar de menos es un pago parcial, no un vuelto negativo. */
  it('pagar de menos entra tal cual y no devuelve nada', () => {
    expect(loQueSeAplica(1000, 4950)).toBe(1000);
    expect(vuelto(1000, 4950)).toBe(0);
  });

  /**
   * LO QUE ENTRA A LA CAJA ES LO QUE SE GUARDA. `close_shift` suma los
   * `amount` de los pagos en efectivo para calcular lo esperado: si se guardara
   * el billete, el arqueo pediria ₡50 que se le devolvieron al cliente, y la
   * caja no cuadraria todas las noches por el vuelto de cada venta.
   */
  it('lo aplicado nunca pasa de lo que se debia, para que Σ pagos == total', () => {
    const total = 4950;
    const pagos = [loQueSeAplica(5000, total)];
    expect(paymentsBalance(pagos, total)).toBe(true);
  });
});

describe('con que se paga', () => {
  it('primero el monto justo, despues los billetes que alcanzan', () => {
    expect(sugerenciasDeEfectivo(4950)).toEqual([4950, 5000, 10000, 20000]);
  });

  /** ₡3 712 se paga con ₡4 000 mucho mas seguido que con un billete de ₡5 000. */
  it('incluye el millar de arriba, que no es ningun billete', () => {
    expect(sugerenciasDeEfectivo(3712)).toEqual([3712, 4000, 5000, 10000]);
  });

  it('un monto que ya es un billete no se repite', () => {
    expect(sugerenciasDeEfectivo(5000)).toEqual([5000, 10000, 20000]);
  });

  /** Una cortesia del 100% deja el total en cero, y ahi no hay nada que sugerir. */
  it('en cero no sugiere nada', () => {
    expect(sugerenciasDeEfectivo(0)).toEqual([]);
  });
});
