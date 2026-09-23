import { describe, expect, it } from 'vitest';
import { formatearColones } from '@agk/core';
import type { DiaDelReporte } from '@agk/core';
import { ALTO_MINIMO, columnas, compararConAntes, deLoAnterior, participacion } from './comparar.js';

/**
 * LO QUE CONVIERTE UN REPORTE EN UNA RESPUESTA (TESTING capa 3).
 *
 * Un porcentaje mal calculado no se ve como un error: se ve como un mes malo.
 * Por eso las tres cuentas viven afuera de los componentes, y por eso están
 * acá.
 */

const SIETE = { desde: '2026-08-27', hasta: '2026-09-02' };
const UNO = { desde: '2026-09-02', hasta: '2026-09-02' };

const dia = (d: string, total: number, ordenes = 1): DiaDelReporte => ({
  dia: d,
  ordenes,
  anuladas: 0,
  total,
  descuentos: 0,
  cuentas: 0
});

describe('compararConAntes', () => {
  it('dice cuánto subió', () => {
    const c = compararConAntes(763_300, 681_200, SIETE);
    expect(c.cambio).toBe(12);
    expect(c.como).toBe('sube');
    expect(c.frase).toBe(`contra ${formatearColones(681_200)} de los 7 días anteriores`);
  });

  it('dice cuánto bajó', () => {
    const c = compararConAntes(50_000, 100_000, SIETE);
    expect(c.cambio).toBe(-50);
    expect(c.como).toBe('baja');
  });

  it('lo mismo es cero, no se pinta ni para arriba ni para abajo', () => {
    const c = compararConAntes(100_000, 100_000, SIETE);
    expect(c.cambio).toBe(0);
    expect(c.como).toBe('igual');
  });

  /**
   * CERO NO ES UNA BASE.
   *
   * El primer día del negocio, o el lunes después de una semana cerrada, atrás
   * no hay nada. "Subió un 100%" ahí es falso y "subió un ∞%" no es un dato:
   * lo honesto es decir que antes no hubo ventas.
   */
  it('sin nada atrás no inventa un porcentaje', () => {
    const c = compararConAntes(763_300, 0, SIETE);
    expect(c.cambio).toBeNull();
    expect(c.como).toBe('sin-base');
    expect(c.frase).toBe('No hubo ventas los 7 días anteriores');
  });

  /**
   * LA CONTRACCIÓN. Salió en pantalla: "contra ₡681 200 de el día anterior".
   * La frase se arma donde hay pruebas y no adentro del componente.
   */
  it('con un solo día dice "del", nunca "de el"', () => {
    const c = compararConAntes(20_000, 10_000, UNO);
    expect(c.frase).toBe(`contra ${formatearColones(10_000)} del día anterior`);
    expect(c.frase).not.toContain('de el ');
    expect(deLoAnterior(1)).toBe('del día anterior');
  });
});

describe('participacion', () => {
  it('reparte el total en porcentajes', () => {
    expect(participacion(402_600, 763_300)).toBe(53);
    expect(participacion(763_300, 763_300)).toBe(100);
  });

  /* Sin total no hay reparto, y sobre todo no hay division por cero. */
  it('sobre cero es cero', () => {
    expect(participacion(0, 0)).toBe(0);
    expect(participacion(500, 0)).toBe(0);
  });
});

describe('columnas', () => {
  const serie = [
    dia('2026-08-27', 148_300, 22),
    dia('2026-08-28', 201_700, 31),
    dia('2026-08-29', 96_400, 18),
    dia('2026-08-30', 0, 0)
  ];

  it('mide cada día contra el mejor del rango', () => {
    const c = columnas(serie);
    expect(c[1]?.alto).toBe(100);
    expect(c[1]?.mejor).toBe(true);
    expect(c[0]?.alto).toBe(74);
    expect(c[0]?.mejor).toBe(false);
  });

  it('pone el número del mes y el día de la semana', () => {
    const c = columnas(serie);
    expect(c[0]?.numero).toBe('27');
    expect(c[0]?.semana).toBe('jue');
    expect(c[0]?.comoSeLee).toBe('27 de agosto: 22 órdenes');
  });

  /**
   * UN DÍA FLOJO NO ES UN DÍA CERRADO.
   *
   * ₡1 200 contra ₡201 700 da 0.6%, o sea una columna de cero píxeles: idéntica
   * a un día sin abrir. Y las dos cosas llevan a decisiones distintas.
   */
  it('un día con poquísimas ventas se sigue viendo', () => {
    const c = columnas([dia('2026-08-28', 201_700), dia('2026-08-29', 1_200)]);
    expect(c[1]?.alto).toBe(ALTO_MINIMO);
    expect(c[1]?.alto).toBeGreaterThan(0);
  });

  it('un día sin ventas no dibuja barra', () => {
    expect(columnas(serie)[3]?.alto).toBe(0);
    expect(columnas(serie)[3]?.comoSeLee).toBe('30 de agosto: sin ventas');
  });

  /* Un rango entero en cero no tiene "mejor": marcar uno seria inventarlo. */
  it('sin ventas en todo el rango no hay mejor día', () => {
    const c = columnas([dia('2026-08-27', 0, 0), dia('2026-08-28', 0, 0)]);
    expect(c.every((x) => !x.mejor)).toBe(true);
    expect(c.every((x) => x.alto === 0)).toBe(true);
  });
});
