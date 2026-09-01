import { describe, expect, it } from 'vitest';
import { MARGEN_SEGUNDOS, haceFaltaRefrescar } from './refrescar.js';

/**
 * CUANDO RENOVAR. Los bordes importan: renovar tarde es un 401 aleatorio a
 * mitad de una subida, y renovar de mas es trafico por nada.
 */
describe('haceFaltaRefrescar', () => {
  const AHORA = 1_788_240_000;

  it('no renueva un token recien emitido', () => {
    expect(haceFaltaRefrescar(AHORA + 3600, AHORA)).toBe(false);
  });

  it('renueva dentro del margen, antes de que venza', () => {
    // El caso que evita el 401 intermitente: entre pedir credenciales y usarlas
    // pasa tiempo, y un token que vence en el camino no se ve como "vencio".
    expect(haceFaltaRefrescar(AHORA + MARGEN_SEGUNDOS - 1, AHORA)).toBe(true);
  });

  it('en el borde exacto del margen ya renueva', () => {
    expect(haceFaltaRefrescar(AHORA + MARGEN_SEGUNDOS, AHORA)).toBe(true);
  });

  it('un segundo antes del margen todavia no', () => {
    expect(haceFaltaRefrescar(AHORA + MARGEN_SEGUNDOS + 1, AHORA)).toBe(false);
  });

  it('renueva uno ya vencido', () => {
    expect(haceFaltaRefrescar(AHORA - 1, AHORA)).toBe(true);
  });

  it('el margen es de cinco minutos', () => {
    expect(MARGEN_SEGUNDOS).toBe(300);
  });
});
