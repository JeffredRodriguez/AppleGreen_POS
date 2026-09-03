import { describe, expect, it } from 'vitest';
import { openShiftPayloadSchema } from '../schemas/caja.js';
import {
  DENOMINACIONES,
  comoCierra,
  desgloseDelConteo,
  diferenciaDelArqueo,
  loQueDeberiaHaber,
  sumaDelDesglose,
  totalDelConteo
} from './arqueo.js';

/**
 * EL ARQUEO, PROBADO CONTRA LA FORMULA DEL SERVIDOR.
 *
 * Lo que se prueba aca no es aritmetica: es que este numero y el que guarda
 * `close_shift` sean el mismo cuando no falta ninguna venta. El dia que
 * dejen de serlo, la caja va a cuadrar en la PC y no en los reportes.
 */

describe('el conteo del cajon', () => {
  it('un conteo se vuelve desglose sin los ceros y en orden de mayor a menor', () => {
    const desglose = desgloseDelConteo({ 1000: 3, 10000: 1, 500: 0, 100: 4 });

    expect(desglose).toEqual([
      { valor: 10000, cantidad: 1 },
      { valor: 1000, cantidad: 3 },
      { valor: 100, cantidad: 4 }
    ]);
  });

  it('el total sale del conteo, no de un campo aparte', () => {
    expect(totalDelConteo({ 10000: 4, 5000: 2 })).toBe(50000);
  });

  it('un conteo vacio vale cero y no rompe', () => {
    expect(totalDelConteo({})).toBe(0);
    expect(desgloseDelConteo({})).toEqual([]);
  });

  /*
   * LA RAZON POR LA QUE EL MONTO NO SE TECLEA APARTE.
   *
   * Los dos payloads de la caja tienen un `refine` que exige que el desglose
   * sume el monto. Derivando el monto del conteo esa condicion no se puede
   * violar: no existe la pantalla donde alguien escribe 50 000 y cuenta 48 000.
   */
  it('lo que sale del conteo pasa el refine de la apertura siempre', () => {
    const conteo = { 20000: 1, 5000: 3, 1000: 2, 25: 8 };
    const leido = openShiftPayloadSchema.safeParse({
      id: '01930000-9999-7000-8000-000000000001',
      openedAt: '2026-09-02T12:00:00.000Z',
      openingAmount: totalDelConteo(conteo),
      openingBreakdown: desgloseDelConteo(conteo)
    });

    expect(leido.success).toBe(true);
  });

  it('las denominaciones son las que circulan, de mayor a menor', () => {
    expect([...DENOMINACIONES].sort((a, b) => b - a)).toEqual([...DENOMINACIONES]);
    expect(DENOMINACIONES).not.toContain(10);
    expect(DENOMINACIONES).toContain(25);
  });
});

describe('lo que deberia haber', () => {
  /*
   * La misma cuenta que hace close_shift:
   *   v_esperado := v_apertura + v_ventas + v_movs;
   */
  it('apertura mas ventas en efectivo mas movimientos', () => {
    expect(loQueDeberiaHaber(50000, 137400, 0)).toBe(187400);
  });

  it('los movimientos entran con su signo, sin ningun case por tipo', () => {
    // Un 'add' de 20 000 y un 'drop' de 100 000 llegan sumados desde el SQL.
    expect(loQueDeberiaHaber(50000, 137400, 20000 - 100000)).toBe(107400);
  });

  it('un payout de anulacion saca la plata que la venta habia metido', () => {
    // La orden anulada SIGUE contando en las ventas en efectivo (README 5.12):
    // lo que la saca del cajon es su payout, y descontar las dos cosas
    // restaria la misma plata dos veces.
    const conLaVenta = loQueDeberiaHaber(50000, 137400, 0);
    const anulada = 2400;
    expect(loQueDeberiaHaber(50000, 137400, -anulada)).toBe(conLaVenta - anulada);
  });

  it('sin ventas y sin movimientos deberia haber lo que se abrio', () => {
    expect(loQueDeberiaHaber(50000, 0, 0)).toBe(50000);
  });
});

describe('la diferencia', () => {
  it('cuadra cuando lo contado es lo esperado', () => {
    expect(diferenciaDelArqueo(187400, 187400)).toBe(0);
    expect(comoCierra(0)).toBe('cuadra');
  });

  it('sobra cuando hay de mas', () => {
    expect(diferenciaDelArqueo(187500, 187400)).toBe(100);
    expect(comoCierra(100)).toBe('sobra');
  });

  it('falta cuando hay de menos', () => {
    expect(diferenciaDelArqueo(187000, 187400)).toBe(-400);
    expect(comoCierra(-400)).toBe('falta');
  });
});

describe('el desglose', () => {
  it('suma valor por cantidad', () => {
    expect(
      sumaDelDesglose([
        { valor: 10000, cantidad: 4 },
        { valor: 5000, cantidad: 2 }
      ])
    ).toBe(50000);
  });
});
