import { describe, expect, it } from 'vitest';
import {
  BUSINESS_DAY_CUTOFF_HOUR,
  BUSINESS_TZ,
  arranqueDelDia,
  businessDayOf,
  cierreDelDia,
  diaCalendarioDe,
  horaCalendarioDe,
  instanteLocal
} from './time.js';

/**
 * Costa Rica es UTC-6 todo el año, asi que la hora local + 6 es la UTC. Los
 * instantes se escriben en UTC a proposito: es como se guardan de verdad, y
 * construir un Date con hora local haria que el test dependiera de la zona de
 * la maquina que lo corre.
 */
const enCostaRica = (iso: string): Date => new Date(iso);

describe('la zona y el corte', () => {
  it('usa la zona IANA, no un offset fijo', () => {
    expect(BUSINESS_TZ).toBe('America/Costa_Rica');
  });

  it('corta a las cinco de la mañana', () => {
    expect(BUSINESS_DAY_CUTOFF_HOUR).toBe(5);
  });
});

describe('businessDayOf', () => {
  it('de una venta de la tarde devuelve el mismo dia', () => {
    // 2026-08-27 14:00 en Costa Rica
    expect(businessDayOf(enCostaRica('2026-08-27T20:00:00Z'))).toBe('2026-08-27');
  });

  it('de una venta de las 00:30 devuelve el dia anterior', () => {
    // 2026-08-28 00:30 CR — el negocio todavia no habia cerrado
    expect(businessDayOf(enCostaRica('2026-08-28T06:30:00Z'))).toBe('2026-08-27');
  });

  it('un segundo antes del corte todavia es el dia anterior', () => {
    // 2026-08-28 04:59:59 CR
    expect(businessDayOf(enCostaRica('2026-08-28T10:59:59Z'))).toBe('2026-08-27');
  });

  it('en el corte exacto ya es el dia nuevo', () => {
    // 2026-08-28 05:00:00 CR — el borde que un '<' de mas corre entero
    expect(businessDayOf(enCostaRica('2026-08-28T11:00:00Z'))).toBe('2026-08-28');
  });

  it('un segundo despues del corte sigue siendo el dia nuevo', () => {
    // 2026-08-28 05:00:01 CR
    expect(businessDayOf(enCostaRica('2026-08-28T11:00:01Z'))).toBe('2026-08-28');
  });

  it('en la medianoche exacta devuelve el dia anterior', () => {
    // 2026-08-28 00:00:00 CR — donde ICU podria decir '24' en vez de '00'
    expect(businessDayOf(enCostaRica('2026-08-28T06:00:00Z'))).toBe('2026-08-27');
  });

  it('da lo mismo construyendo el instante desde UTC o desde epoch', () => {
    const desdeIso = enCostaRica('2026-08-28T06:30:00Z');
    const desdeEpoch = new Date(desdeIso.getTime());

    expect(businessDayOf(desdeEpoch)).toBe(businessDayOf(desdeIso));
  });

  it('cruza el fin de mes hacia atras', () => {
    // 2026-09-01 03:00 CR — la venta es de agosto
    expect(businessDayOf(enCostaRica('2026-09-01T09:00:00Z'))).toBe('2026-08-31');
  });

  it('cruza el fin de año hacia atras', () => {
    // 2027-01-01 02:00 CR — la venta todavia es del año pasado
    expect(businessDayOf(enCostaRica('2027-01-01T08:00:00Z'))).toBe('2026-12-31');
  });

  it('retrocede al 29 de febrero en un año bisiesto', () => {
    // 2024-03-01 03:00 CR
    expect(businessDayOf(enCostaRica('2024-03-01T09:00:00Z'))).toBe('2024-02-29');
  });

  it('retrocede desde el 29 de febrero al 28', () => {
    // 2024-02-29 01:00 CR
    expect(businessDayOf(enCostaRica('2024-02-29T07:00:00Z'))).toBe('2024-02-28');
  });

  it('no retrocede al 29 de febrero en un año que no es bisiesto', () => {
    // 2025-03-01 03:00 CR
    expect(businessDayOf(enCostaRica('2025-03-01T09:00:00Z'))).toBe('2025-02-28');
  });

  it('corta antes de devolver un dia inventado si la fecha es invalida', () => {
    expect(() => businessDayOf(new Date('no es una fecha'))).toThrow(RangeError);
  });
});

/* ==========================================================================
   DE UN DIA DEL CALENDARIO A UN INSTANTE, Y DE VUELTA.

   Lo estrena la vigencia de las promociones: la pantalla elige "del 10 al 30 de
   setiembre" y lo que se guarda —y lo que `estaVigente` compara— es un
   instante.
   ========================================================================== */

describe('el arranque y el cierre de un dia', () => {
  /**
   * EL ERROR DE SEIS HORAS. `new Date('2026-09-10')` es medianoche UTC, o sea
   * las 6 de la tarde del 9 en Bagaces: una promo "desde el 10" arrancaria
   * media tarde antes, sin un solo mensaje en ninguna parte.
   */
  it('el dia empieza a la medianoche de Costa Rica, no a la de UTC', () => {
    expect(arranqueDelDia('2026-09-10')).toBe('2026-09-10T06:00:00.000Z');
  });

  /** Y termina con el ultimo milisegundo adentro: `estaVigente` usa `t > hasta`. */
  it('el dia termina un milisegundo antes de la medianoche siguiente', () => {
    expect(cierreDelDia('2026-09-30')).toBe('2026-10-01T05:59:59.999Z');
  });

  it('el cierre es posterior al arranque del mismo dia', () => {
    expect(cierreDelDia('2026-09-30') > arranqueDelDia('2026-09-30')).toBe(true);
  });

  it('un texto que no es una fecha no devuelve un instante inventado', () => {
    expect(() => arranqueDelDia('30 de setiembre')).toThrow(RangeError);
    expect(() => cierreDelDia('')).toThrow(RangeError);
  });

  it('aguanta el 29 de febrero de un año bisiesto', () => {
    expect(arranqueDelDia('2024-02-29')).toBe('2024-02-29T06:00:00.000Z');
  });
});

describe('el dia del calendario de un instante', () => {
  /**
   * ESTE ES EL QUE IMPORTA. El cierre del 30 de setiembre en Bagaces cae el 1
   * de octubre en UTC: recortar el ISO con `slice(0, 10)` —que es lo que hacia
   * la pantalla de promociones— diria "hasta el 1 de octubre" sobre una promo
   * que se apaga el 30.
   */
  it('el cierre del 30 sigue siendo el 30, aunque en UTC ya sea el 1', () => {
    const cierre = cierreDelDia('2026-09-30');
    expect(cierre.slice(0, 10)).toBe('2026-10-01');
    expect(diaCalendarioDe(cierre)).toBe('2026-09-30');
  });

  it('ida y vuelta devuelve el mismo dia', () => {
    for (const dia of ['2026-01-01', '2026-09-10', '2026-12-31', '2024-02-29']) {
      expect(diaCalendarioDe(arranqueDelDia(dia))).toBe(dia);
      expect(diaCalendarioDe(cierreDelDia(dia))).toBe(dia);
    }
  });

  /**
   * NO ES EL DIA DE NEGOCIO. A la 1 de la mañana la caja todavia cuenta la
   * venta como del dia anterior; una promo "hasta el 30" que siguiera
   * aplicando a la 1 del 31 seria un descuento fuera de fecha.
   */
  it('a la una de la mañana ya es el dia nuevo, al reves que el dia de negocio', () => {
    const laUna = '2026-09-01T07:00:00.000Z';
    expect(diaCalendarioDe(laUna)).toBe('2026-09-01');
    expect(businessDayOf(new Date(laUna))).toBe('2026-08-31');
  });

  /** Un campo de fecha vacio pregunta por '' y tiene que poder contestarse. */
  it('un instante que no se puede leer devuelve vacio, no una fecha inventada', () => {
    expect(diaCalendarioDe('')).toBe('');
    expect(diaCalendarioDe('cualquier cosa')).toBe('');
  });
});

describe('una hora de pared del negocio, como instante', () => {
  /** El ejemplo de los recordatorios: el 22 a mediodía en Bagaces. */
  it('el mediodía de Costa Rica son las seis de la tarde UTC', () => {
    expect(instanteLocal('2026-09-22', '12:00')).toBe('2026-09-22T18:00:00.000Z');
  });

  /** Las 8 de la noche del 22 ya son el 23 en UTC: el día no se corre. */
  it('una hora de la noche no se muda de día al volver', () => {
    const ocho = instanteLocal('2026-09-22', '20:00');
    expect(ocho).toBe('2026-09-23T02:00:00.000Z');
    expect(diaCalendarioDe(ocho)).toBe('2026-09-22');
    expect(horaCalendarioDe(ocho)).toBe('20:00');
  });

  it('la medianoche es el arranque del día', () => {
    expect(instanteLocal('2026-09-10', '00:00')).toBe(arranqueDelDia('2026-09-10'));
  });

  it('una hora que no es una hora no devuelve un instante inventado', () => {
    expect(() => instanteLocal('2026-09-22', '25:00')).toThrow(RangeError);
    expect(() => instanteLocal('2026-09-22', 'mediodía')).toThrow(RangeError);
  });

  it('un instante que no se puede leer no tiene hora', () => {
    expect(horaCalendarioDe('')).toBe('');
  });
});
