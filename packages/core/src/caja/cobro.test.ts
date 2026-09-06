import { describe, expect, it } from 'vitest';
import {
  repartirElCobro,
  repartirEnPartesIguales,
  repartirEntreLasOrdenes
} from './cobro.js';
import type { ParteDelCobro } from './cobro.js';

/**
 * EL COBRO REPARTIDO.
 *
 * Lo demas de `repartirElCobro` se prueba en `carrito.test.ts`, que es donde
 * estaba cuando la funcion vivia en la rebanada. Aca van las tres cosas que se
 * agregaron despues y que son de dinero: que lo tecleado de mas se DENUNCIE en
 * vez de recortarse en silencio, el relleno rapido del reparto, y el reparto
 * de un cobro entre las rondas de una cuenta.
 */

describe('lo tecleado de mas no desaparece', () => {
  /**
   * EL COBRO DE LA CAPTURA, TAL CUAL. Cuenta de ₡4 000 y tres casillas con
   * ₡12 222, ₡20 000 y ₡2 000.
   *
   * Antes esto se podia cobrar: `falta` daba 0 —la tarjeta tapaba la cuenta
   * entera— asi que el boton se encendia. Lo que se guardaba era UN pago de
   * ₡4 000 con tarjeta: los otros dos montos no iban a ningun lado. Y encima
   * la pantalla pedia devolver ₡12 222 de vuelto, plata que nunca entro al
   * cajon.
   */
  it('el cobro imposible de la captura queda marcado y no cuadra', () => {
    const r = repartirElCobro(4000, [
      { metodo: 'cash', entregado: 12222 },
      { metodo: 'card', entregado: 20000 },
      { metodo: 'sinpe', entregado: 2000 }
    ]);

    // Lo aplicado sigue siendo exacto: eso nunca estuvo mal.
    expect(r.falta).toBe(0);
    // Pero sobra, y por eso no se puede cobrar.
    expect(r.deMas).toBe(30222);
    // Y no hay ningun vuelto que dar: el efectivo no pago un colon.
    expect(r.vueltoTotal).toBe(0);
  });

  /** Lo que sobra es, exactamente, lo tecleado menos la cuenta. */
  it('lo que sobra cuadra con lo que se escribio', () => {
    const r = repartirElCobro(4000, [
      { metodo: 'cash', entregado: 12222 },
      { metodo: 'card', entregado: 20000 },
      { metodo: 'sinpe', entregado: 2000 }
    ]);
    expect(r.deMas).toBe(12222 + 20000 + 2000 - 4000);
  });

  /**
   * EL VUELTO SALE DEL EFECTIVO QUE PAGO ALGO.
   *
   * Con la cuenta ya tapada por la tarjeta, el efectivo aplica cero — y su
   * "vuelto" era todo lo que hubiera escrito en la casilla.
   */
  it('un efectivo que no paga nada no genera vuelto', () => {
    const r = repartirElCobro(4000, [
      { metodo: 'card', entregado: 4000 },
      { metodo: 'cash', entregado: 5000 }
    ]);
    expect(r.partes[1]?.aplicado).toBe(0);
    expect(r.partes[1]?.vuelto).toBe(0);
    expect(r.deMas).toBe(5000);
  });

  /** Y el vuelto de verdad sigue siendo vuelto: no es lo mismo que sobrar. */
  it('el efectivo que SI paga deja vuelto y no sobra nada', () => {
    const r = repartirElCobro(4000, [
      { metodo: 'card', entregado: 1000 },
      { metodo: 'cash', entregado: 5000 }
    ]);
    expect(r.pagos).toEqual([
      { method: 'card', amount: 1000 },
      { method: 'cash', amount: 3000 }
    ]);
    expect(r.vueltoTotal).toBe(2000);
    expect(r.deMas).toBe(0);
  });

  /** Los cobros sanos de siempre no sobran nada, que es lo que hay que cuidar. */
  it('los cobros que ya funcionaban siguen en cero', () => {
    const sanos: { total: number; partes: ParteDelCobro[] }[] = [
      // Paga justo en efectivo, sin teclear.
      { total: 4950, partes: [{ metodo: 'cash', entregado: 0 }] },
      // Billete mas grande que la cuenta.
      { total: 4950, partes: [{ metodo: 'cash', entregado: 5000 }] },
      // Todo con tarjeta, sin teclear.
      { total: 4950, partes: [{ metodo: 'card', entregado: 0 }] },
      // Reparto con uno por el resto.
      {
        total: 13050,
        partes: [
          { metodo: 'card', entregado: 3000 },
          { metodo: 'cash', entregado: 0 }
        ]
      },
      // Cortesia del 100%.
      { total: 0, partes: [{ metodo: 'cash', entregado: 0 }] }
    ];

    for (const { total, partes } of sanos) {
      expect(repartirElCobro(total, partes).deMas, JSON.stringify(partes)).toBe(0);
    }
  });
});

describe('el relleno rapido del reparto', () => {
  /** La suma da EXACTO o el reparto no sirve para dinero. */
  it('lo repartido suma siempre el monto entero', () => {
    for (const monto of [0, 1, 7, 1000, 4000, 13050, 99999]) {
      for (const entre of [1, 2, 3, 4, 7]) {
        const partes = repartirEnPartesIguales(monto, entre);
        expect(partes, `${monto} entre ${entre}`).toHaveLength(entre);
        expect(
          partes.reduce((s, p) => s + p, 0),
          `${monto} entre ${entre}`
        ).toBe(monto);
      }
    }
  });

  /** Lo que no divide exacto se reparte de a uno, no se pierde ni se inventa. */
  it('el resto de la division va a los primeros, de a un colon', () => {
    expect(repartirEnPartesIguales(1000, 3)).toEqual([334, 333, 333]);
    expect(repartirEnPartesIguales(3000, 2)).toEqual([1500, 1500]);
    expect(repartirEnPartesIguales(4001, 2)).toEqual([2001, 2000]);
  });

  /** Todo en colones enteros: aca no existe medio colon (README 5.15). */
  it('nunca devuelve un decimal', () => {
    for (const monto of [1, 5, 7, 101, 12345]) {
      for (const parte of repartirEnPartesIguales(monto, 3)) {
        expect(Number.isInteger(parte), `${monto}: ${parte}`).toBe(true);
      }
    }
  });

  /**
   * PASARSE NO SE CORRIGE ACA. Si lo tecleado a mano ya supera la cuenta, lo
   * que falta es negativo: se rellena con ceros y de avisar se encarga
   * `deMas`. Inventar un monto negativo en una casilla seria peor.
   */
  it('si ya se pasaron, rellena con ceros', () => {
    expect(repartirEnPartesIguales(-1000, 2)).toEqual([0, 0]);
    expect(repartirEnPartesIguales(0, 3)).toEqual([0, 0, 0]);
  });

  it('sin nadie a quien repartirle, no reparte', () => {
    expect(repartirEnPartesIguales(4000, 0)).toEqual([]);
    expect(repartirEnPartesIguales(4000, -1)).toEqual([]);
  });

  /**
   * EL EJEMPLO DEL MOSTRADOR: cuenta de ₡4 000, se teclea ₡1 000 en tarjeta y
   * los otros dos se completan solos con los ₡3 000 que quedan.
   */
  it('completa lo que falta entre los metodos que nadie tecleo', () => {
    const completado = repartirEnPartesIguales(4000 - 1000, 2);
    expect(completado).toEqual([1500, 1500]);
    // Y el cobro que sale de ahi cuadra sin sobrar nada.
    const r = repartirElCobro(4000, [
      { metodo: 'card', entregado: 1000 },
      { metodo: 'cash', entregado: completado[0] ?? 0 },
      { metodo: 'sinpe', entregado: completado[1] ?? 0 }
    ]);
    expect(r.falta).toBe(0);
    expect(r.deMas).toBe(0);
  });
});

describe('el cobro repartido entre las rondas de una cuenta', () => {
  const CUENTA = [
    { id: 'ronda-1', falta: 6000 },
    { id: 'ronda-2', falta: 4000 },
    { id: 'ronda-3', falta: 2500 }
  ];

  /** Cada orden tiene que quedar en SU numero: `settle_order` lo exige exacto. */
  it('cada ronda recibe exactamente lo que le falta', () => {
    const repartido = repartirEntreLasOrdenes(CUENTA, [{ method: 'cash', amount: 12500 }]);

    expect(repartido.map((r) => r.id)).toEqual(['ronda-1', 'ronda-2', 'ronda-3']);
    for (const [i, r] of repartido.entries()) {
      const suma = r.pagos.reduce((s, p) => s + p.amount, 0);
      expect(suma, r.id).toBe(CUENTA[i]?.falta);
    }
  });

  /**
   * UN PAGO SE PARTE ENTRE DOS RONDAS, y son dos filas del mismo metodo.
   *
   * Es lo que de verdad pasa: una tarjeta tapa el final de una ronda y el
   * principio de la siguiente. Redondear para no partirla dejaria una orden
   * con un colon de mas y otra con uno de menos, y las dos se rechazan.
   */
  it('parte un pago entre dos rondas cuando cae en el medio', () => {
    const repartido = repartirEntreLasOrdenes(CUENTA, [
      { method: 'card', amount: 10000 },
      { method: 'cash', amount: 2500 }
    ]);

    expect(repartido[0]?.pagos).toEqual([{ method: 'card', amount: 6000 }]);
    expect(repartido[1]?.pagos).toEqual([{ method: 'card', amount: 4000 }]);
    expect(repartido[2]?.pagos).toEqual([{ method: 'cash', amount: 2500 }]);
  });

  /** El comprobante viaja con cada pedazo: es el mismo SINPE. */
  it('el comprobante acompaña a los dos pedazos', () => {
    const repartido = repartirEntreLasOrdenes(CUENTA.slice(0, 2), [
      { method: 'sinpe', amount: 10000, referenceNumber: '55512345' }
    ]);

    expect(repartido[0]?.pagos[0]?.referenceNumber).toBe('55512345');
    expect(repartido[1]?.pagos[0]?.referenceNumber).toBe('55512345');
  });

  /** Varios metodos sobre una sola ronda entran los dos, sin juntarse. */
  it('una ronda puede recibir dos metodos', () => {
    const repartido = repartirEntreLasOrdenes([{ id: 'sola', falta: 5000 }], [
      { method: 'card', amount: 3000 },
      { method: 'cash', amount: 2000 }
    ]);

    expect(repartido[0]?.pagos).toEqual([
      { method: 'card', amount: 3000 },
      { method: 'cash', amount: 2000 }
    ]);
  });

  /**
   * SI NO ALCANZA, LA ULTIMA QUEDA CORTA Y NO SE INVENTA NADA.
   *
   * No es el trabajo de esta funcion protestar: lo rechaza `cobrarCuenta`
   * contra la replica y lo vuelve a rechazar `settle_order`. Inventar un pago
   * que nadie hizo, para que "cuadre", seria el peor de los dos errores.
   */
  it('con pagos que no alcanzan, la ultima ronda queda corta', () => {
    const repartido = repartirEntreLasOrdenes(CUENTA, [{ method: 'cash', amount: 7000 }]);

    expect(repartido[0]?.pagos).toEqual([{ method: 'cash', amount: 6000 }]);
    expect(repartido[1]?.pagos).toEqual([{ method: 'cash', amount: 1000 }]);
    expect(repartido[2]?.pagos).toEqual([]);
  });

  /** Lo que sobra no se le cuelga a nadie: la cuenta ya quedo saldada. */
  it('lo que sobra no se reparte', () => {
    const repartido = repartirEntreLasOrdenes([{ id: 'sola', falta: 1000 }], [
      { method: 'cash', amount: 5000 }
    ]);

    expect(repartido[0]?.pagos).toEqual([{ method: 'cash', amount: 1000 }]);
  });

  it('sin rondas no reparte, y sin pagos tampoco', () => {
    expect(repartirEntreLasOrdenes([], [{ method: 'cash', amount: 100 }])).toEqual([]);
    expect(repartirEntreLasOrdenes([{ id: 'a', falta: 100 }], [])).toEqual([
      { id: 'a', pagos: [] }
    ]);
  });

  /** No toca la lista que recibe: quien la mostro sigue teniendo sus montos. */
  it('no modifica los pagos que le dan', () => {
    const pagos = [{ method: 'cash' as const, amount: 12500 }];
    repartirEntreLasOrdenes(CUENTA, pagos);
    expect(pagos).toEqual([{ method: 'cash', amount: 12500 }]);
  });
});
