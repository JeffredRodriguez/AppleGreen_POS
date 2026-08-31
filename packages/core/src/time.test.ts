import { describe, expect, it } from 'vitest';
import { BUSINESS_DAY_CUTOFF_HOUR, BUSINESS_TZ, businessDayOf } from './time.js';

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
