import { describe, expect, it } from 'vitest';
import { instanteLocal } from '@agk/core';
import type { Recordatorio } from '@agk/core';
import {
  AVISOS,
  armarLaLista,
  avisosCumplidos,
  comoFalta,
  diasQueFaltan,
  estaVencido,
  laInsignia,
  loQueFaltaAvisar,
  urgencia
} from './avisos.js';

/**
 * LOS CUATRO AVISOS DE UN RECORDATORIO (TESTING capa 3).
 *
 * Un error acá no se ve como un error: se ve como un alquiler que nadie pagó, o
 * como un aviso que salta todas las mañanas hasta que alguien apaga el sonido
 * de la PC — que es peor, porque después ya no suena nada.
 *
 * Todas las horas se escriben como hora de pared DE COSTA RICA con
 * `instanteLocal`: es como se anotan de verdad, y así el test no depende de la
 * zona de la máquina que lo corre.
 */

const CR = (dia: string, hora = '12:00'): string => instanteLocal(dia, hora);
const EN_CR = (dia: string, hora = '12:00'): Date => new Date(CR(dia, hora));

/** El ejemplo de quien pidió esto: el alquiler, el 22 de setiembre a mediodía. */
const ALQUILER: Recordatorio = {
  id: '01930000-aaaa-7000-8000-000000000001',
  texto: 'Pagar el alquiler',
  cuando: CR('2026-09-22', '12:00'),
  avisado: 0,
  hechoEn: null,
  creadoPor: '01930000-bbbb-7000-8000-000000000001',
  eliminado: false
};

describe('los cuatro avisos', () => {
  it('son a los siete días, a los tres, el día antes y el mismo día', () => {
    expect(AVISOS).toEqual([7, 3, 1, 0]);
  });

  it('a más de una semana todavía no toca ninguno', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-10'))).toBe(0);
  });

  it('una semana antes toca el primero', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-15'))).toBe(1);
  });

  /**
   * EL EJEMPLO DE QUIEN LO PIDIÓ, al pie de la letra: "si estoy a 3 días,
   * debería mostrarse un 2, ya que pasó el de 7 días y el de 3".
   */
  it('a tres días son dos: el de la semana y el de los tres', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-19'))).toBe(2);
  });

  it('el día antes son tres', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-21'))).toBe(3);
  });

  it('el mismo día, antes de la hora, son los cuatro', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-22', '08:00'))).toBe(4);
  });

  /**
   * "CUANDO SE CUMPLA LA FECHA PROGRAMADA SE DEBEN RESTAR", también al pie de
   * la letra. La cuenta atrás termina en el momento exacto, no a medianoche.
   */
  it('en la hora programada se descuentan todos', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-22', '11:59'))).toBe(4);
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-22', '12:00'))).toBe(0);
  });

  it('lo que ya se hizo no avisa nada', () => {
    const hecho = { ...ALQUILER, hechoEn: CR('2026-09-18') };
    expect(avisosCumplidos(hecho, EN_CR('2026-09-21'))).toBe(0);
  });

  /**
   * SE CUENTA EN DÍAS DE CALENDARIO, NO EN HORAS. El 19 a las 7 de la mañana
   * faltan 3 días y 5 horas: con milisegundos, el aviso de los tres días
   * saltaría recién a mediodía, con el mostrador lleno.
   */
  it('a primera hora del día de los tres días, ya son dos', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-19', '07:00'))).toBe(2);
  });

  /**
   * Y EN EL CALENDARIO DE COSTA RICA. A las 8 de la noche del 18 en Bagaces ya
   * es el 19 en UTC: con el día de UTC, el aviso de los tres días saltaría
   * cuatro horas antes de que fuera cierto.
   */
  it('a las 8 de la noche del día anterior todavía no es el día de los tres', () => {
    expect(avisosCumplidos(ALQUILER, EN_CR('2026-09-18', '20:00'))).toBe(1);
  });

  it('una fecha que no se puede leer no avisa, ni todos los días ni nunca', () => {
    expect(avisosCumplidos({ ...ALQUILER, cuando: 'el 22' }, EN_CR('2026-09-21'))).toBe(0);
  });
});

/*
 * LO ELIMINADO BAJA IGUAL, y se filtra acá. La consulta no lo esconde —la
 * regla del proyecto es que el SQL no esconde nada borrado— así que si esto no
 * lo frena, un recordatorio que alguien sacó de la lista seguiría avisando.
 */
describe('lo eliminado', () => {
  const sacado: Recordatorio = { ...ALQUILER, eliminado: true };

  it('no avisa, ni suma a la insignia', () => {
    expect(avisosCumplidos(sacado, EN_CR('2026-09-21'))).toBe(0);
    expect(laInsignia([sacado], EN_CR('2026-09-21'))).toBe(0);
    expect(loQueFaltaAvisar([sacado], EN_CR('2026-09-21'))).toEqual([]);
  });

  it('no se vence', () => {
    expect(estaVencido(sacado, EN_CR('2026-09-30'))).toBe(false);
  });

  it('no aparece en ninguna de las dos listas', () => {
    const hechoYSacado = { ...sacado, id: 'otro', hechoEn: CR('2026-09-01') };
    const { pendientes, hechos } = armarLaLista([sacado, hechoYSacado, ALQUILER]);
    expect(pendientes.map((r) => r.id)).toEqual([ALQUILER.id]);
    expect(hechos).toEqual([]);
  });
});

describe('la insignia', () => {
  const agua: Recordatorio = { ...ALQUILER, id: 'agua', cuando: CR('2026-09-20') };

  it('suma los avisos de todo lo que se viene', () => {
    // El 19: el alquiler lleva 2 (a tres días) y el agua 3 (a uno).
    expect(laInsignia([ALQUILER, agua], EN_CR('2026-09-19'))).toBe(5);
  });

  it('sin nada que se venga, es cero y no se dibuja', () => {
    expect(laInsignia([ALQUILER], EN_CR('2026-09-01'))).toBe(0);
    expect(laInsignia([], EN_CR('2026-09-01'))).toBe(0);
  });

  /**
   * LO VENCIDO NO SUMA: la insignia es una cuenta atrás, y la de ese ya
   * terminó. Lo que no se pierde es el recordatorio — ver `estaVencido`.
   */
  it('cuando uno llega a su hora, deja de sumar y los demás siguen', () => {
    // El 20 a la 1 de la tarde: el agua ya llegó a su hora (0) y al alquiler
    // le faltan dos días (el de la semana y el de los tres: 2).
    expect(laInsignia([ALQUILER, agua], EN_CR('2026-09-20', '11:00'))).toBe(6);
    expect(laInsignia([ALQUILER, agua], EN_CR('2026-09-20', '13:00'))).toBe(2);
  });
});

describe('lo que falta avisar', () => {
  it('lo que ya se mostró no se vuelve a mostrar', () => {
    const yaVisto = { ...ALQUILER, avisado: 2 };
    expect(loQueFaltaAvisar([yaVisto], EN_CR('2026-09-19'))).toEqual([]);
  });

  it('cuando cruza el umbral siguiente, sale uno nuevo', () => {
    const yaVisto = { ...ALQUILER, avisado: 2 };
    const [aviso] = loQueFaltaAvisar([yaVisto], EN_CR('2026-09-21'));
    expect(aviso?.avisado).toBe(3);
    expect(aviso?.faltan).toBe(1);
  });

  /**
   * UNA SEMANA APAGADA NO SON TRES AVISOS SEGUIDOS. Lo que hace falta al
   * volver es enterarse de cómo están las cosas hoy, no ponerse al día con
   * avisos que ya no sirven.
   */
  it('si la máquina estuvo apagada, sale UNO con el número de hoy', () => {
    const avisos = loQueFaltaAvisar([ALQUILER], EN_CR('2026-09-21'));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]?.avisado).toBe(3);
  });

  it('lo vencido no se vuelve a avisar', () => {
    expect(loQueFaltaAvisar([ALQUILER], EN_CR('2026-09-23'))).toEqual([]);
  });
});

describe('vencido', () => {
  it('pasó la hora y nadie lo marcó: está vencido', () => {
    expect(estaVencido(ALQUILER, EN_CR('2026-09-22', '12:00'))).toBe(true);
  });

  it('un minuto antes, no', () => {
    expect(estaVencido(ALQUILER, EN_CR('2026-09-22', '11:59'))).toBe(false);
  });

  it('marcado como hecho, nunca', () => {
    expect(estaVencido({ ...ALQUILER, hechoEn: CR('2026-09-22') }, EN_CR('2026-09-30'))).toBe(
      false
    );
  });
});

describe('cuánto falta, en palabras', () => {
  it('se dice como se dice, nunca con un número negativo', () => {
    expect(comoFalta(20)).toBe('En 20 días');
    expect(comoFalta(2)).toBe('En 2 días');
    expect(comoFalta(1)).toBe('Mañana');
    expect(comoFalta(0)).toBe('Hoy');
    expect(comoFalta(-1)).toBe('Fue ayer');
    expect(comoFalta(-3)).toBe('Hace 3 días');
  });

  it('los días que faltan son de calendario', () => {
    expect(diasQueFaltan(ALQUILER.cuando, EN_CR('2026-09-19', '23:59'))).toBe(3);
    expect(diasQueFaltan(ALQUILER.cuando, EN_CR('2026-09-20', '00:00'))).toBe(2);
  });
});

describe('qué tan cerca está', () => {
  it('lejos, cerca, hoy y vencido', () => {
    expect(urgencia(ALQUILER, EN_CR('2026-09-10'))).toBe('lejos');
    expect(urgencia(ALQUILER, EN_CR('2026-09-19'))).toBe('cerca');
    expect(urgencia(ALQUILER, EN_CR('2026-09-22', '09:00'))).toBe('hoy');
    expect(urgencia(ALQUILER, EN_CR('2026-09-22', '13:00'))).toBe('vencido');
  });
});

describe('la lista', () => {
  const agua: Recordatorio = { ...ALQUILER, id: 'agua', cuando: CR('2026-09-05') };
  const patente: Recordatorio = { ...ALQUILER, id: 'patente', cuando: CR('2026-09-30') };
  const pagado: Recordatorio = {
    ...ALQUILER,
    id: 'salario',
    cuando: CR('2026-08-31'),
    hechoEn: CR('2026-08-31')
  };

  it('los pendientes van del más próximo al más lejano', () => {
    const { pendientes } = armarLaLista([patente, ALQUILER, agua]);
    expect(pendientes.map((r) => r.id)).toEqual(['agua', ALQUILER.id, 'patente']);
  });

  it('lo hecho va aparte, y lo último arriba', () => {
    const viejo = { ...pagado, id: 'viejo', cuando: CR('2026-07-01') };
    const { pendientes, hechos } = armarLaLista([viejo, ALQUILER, pagado]);
    expect(pendientes.map((r) => r.id)).toEqual([ALQUILER.id]);
    expect(hechos.map((r) => r.id)).toEqual(['salario', 'viejo']);
  });

  it('armar la lista no toca la que recibió', () => {
    const entrada = [patente, agua];
    armarLaLista(entrada);
    expect(entrada.map((r) => r.id)).toEqual(['patente', 'agua']);
  });
});
