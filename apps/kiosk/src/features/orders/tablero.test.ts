import { describe, expect, it } from 'vitest';
import { ORDER_STATUSES, ORDER_TYPES } from '@agk/core';
import type { OrdenDelTablero } from '@agk/core';
import {
  COMO_SE_DICE,
  MINUTOS_DE_AVISO,
  MINUTOS_TARDE,
  armarElTablero,
  haceCuanto,
  siguientePaso,
  tonoDeLaEspera
} from './tablero.js';

/**
 * EL TABLERO (TESTING capa 3).
 *
 * Un error acá no se ve como un error: se ve como una orden que nadie preparó
 * porque se fue hundiendo en la lista.
 */

const AHORA = Date.parse('2026-09-02T18:00:00.000Z');
const haceMinutos = (m: number): string => new Date(AHORA - m * 60_000).toISOString();

const orden = (cambios: Partial<OrdenDelTablero> = {}): OrdenDelTablero => ({
  id: '01930000-1111-7000-8000-000000000001',
  numero: 'K1-001',
  tipo: 'dine_in',
  estado: 'pending',
  cliente: null,
  total: 4950,
  creadaEn: haceMinutos(1),
  motivoDeAnulacion: null,
  ...cambios
});

describe('el orden del tablero', () => {
  /**
   * Al revés —la última primero, como en cualquier lista— la orden que lleva
   * veinte minutos esperando se hunde sola a medida que entran otras.
   */
  it('dentro de un estado, la mas vieja va arriba', () => {
    const { activas } = armarElTablero([
      orden({ id: 'a', numero: 'K1-003', creadaEn: haceMinutos(1) }),
      orden({ id: 'b', numero: 'K1-001', creadaEn: haceMinutos(20) }),
      orden({ id: 'c', numero: 'K1-002', creadaEn: haceMinutos(10) })
    ]);

    expect(activas.map((o) => o.numero)).toEqual(['K1-001', 'K1-002', 'K1-003']);
  });

  it('lo que hay que empezar va antes de lo que ya esta listo', () => {
    const { activas } = armarElTablero([
      orden({ id: 'a', numero: 'lista', estado: 'ready', creadaEn: haceMinutos(30) }),
      orden({ id: 'b', numero: 'pendiente', estado: 'pending', creadaEn: haceMinutos(1) }),
      orden({ id: 'c', numero: 'preparando', estado: 'preparing', creadaEn: haceMinutos(20) })
    ]);

    expect(activas.map((o) => o.numero)).toEqual(['pendiente', 'preparando', 'lista']);
  });

  /** El rastro es el control (README 5.12): las anuladas se ven, aparte. */
  it('las anuladas salen del medio pero no desaparecen', () => {
    const { activas, anuladas } = armarElTablero([
      orden({ id: 'a', estado: 'cancelled', motivoDeAnulacion: 'se cayó' }),
      orden({ id: 'b' })
    ]);

    expect(activas).toHaveLength(1);
    expect(anuladas).toHaveLength(1);
    expect(anuladas[0]?.motivoDeAnulacion).toBe('se cayó');
  });

  it('un tablero vacio no explota', () => {
    expect(armarElTablero([])).toEqual({ activas: [], anuladas: [] });
  });
});

describe('la espera', () => {
  it('cambia de tono cuando se vuelve un problema', () => {
    expect(tonoDeLaEspera(orden({ creadaEn: haceMinutos(2) }), AHORA)).toBe('neutro');
    expect(tonoDeLaEspera(orden({ creadaEn: haceMinutos(MINUTOS_DE_AVISO) }), AHORA)).toBe('aviso');
    expect(tonoDeLaEspera(orden({ creadaEn: haceMinutos(MINUTOS_TARDE) }), AHORA)).toBe('error');
  });

  /**
   * Una orden LISTA puede llevar media hora hecha y no pasa nada: está
   * esperando a su dueño, no a la cocina. Pintarla de rojo sería una alarma
   * que nadie puede apagar.
   */
  it('una orden lista no se pone en rojo por vieja', () => {
    expect(tonoDeLaEspera(orden({ estado: 'ready', creadaEn: haceMinutos(90) }), AHORA)).toBe(
      'neutro'
    );
  });

  it('se dice en minutos, y en horas cuando pasa de una', () => {
    expect(haceCuanto(orden({ creadaEn: haceMinutos(0) }), AHORA)).toBe('recién');
    expect(haceCuanto(orden({ creadaEn: haceMinutos(12) }), AHORA)).toBe('hace 12 min');
    expect(haceCuanto(orden({ creadaEn: haceMinutos(60) }), AHORA)).toBe('hace 1 hora');
    expect(haceCuanto(orden({ creadaEn: haceMinutos(150) }), AHORA)).toBe('hace 2 horas');
  });
});

describe('el siguiente paso', () => {
  /**
   * SALE DE LA TABLA DE TRANSICIONES DE `@agk/core`, no de una copia: dos
   * copias de la misma tabla es cómo una orden anulada revive (README 5.20).
   */
  it('de pendiente se empieza, y de en preparacion se marca lista', () => {
    expect(siguientePaso('pending')).toEqual({ estado: 'preparing', texto: 'Empezar' });
    expect(siguientePaso('preparing')).toEqual({ estado: 'ready', texto: 'Marcar lista' });
  });

  it('una orden lista y una anulada no avanzan a ningun lado', () => {
    expect(siguientePaso('ready')).toBe(null);
    expect(siguientePaso('cancelled')).toBe(null);
  });
});

/**
 * TODO LO QUE LA FILA PUEDE DECIR, EN ESPAÑOL.
 *
 * `COMO_SE_DICE` es un `Record<string, string>` con `?? orden.estado` de
 * respaldo: si falta una clave, la pantalla no se rompe — escribe `pickup` en
 * el tablero y nadie se entera hasta que alguien lo lee. Por eso la lista se
 * compara contra el vocabulario, que es de donde salen los valores.
 */
describe('COMO_SE_DICE', () => {
  it('cubre todos los estados y todos los tipos de orden', () => {
    for (const estado of ORDER_STATUSES) expect(COMO_SE_DICE[estado]).toBeDefined();
    for (const tipo of ORDER_TYPES) {
      // `dine_in` no se dibuja: es el caso normal, y decirlo en cada fila lo
      // convierte en ruido. Los demás sí, así que tienen que tener nombre.
      if (tipo !== 'dine_in') expect(COMO_SE_DICE[tipo]).toBeDefined();
    }
  });
});
