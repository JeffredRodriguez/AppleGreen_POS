import { describe, expect, it } from 'vitest';
import { CADA_MS, ESPERA_MAXIMA_MS, esperarAQueSuba } from './esperarLaCola.js';
import type { ComoSeEspera } from './esperarLaCola.js';

/**
 * ESPERAR A LA COLA ANTES DE CORTAR (TESTING capa 3).
 *
 * El bug que esto arregla no se ve como un bug: se ve como un PIN que está mal
 * y después de un rato está bien. Así que lo que hay que sostener son las dos
 * mitades —esperar cuando sirve, y NO esperar cuando no sirve— porque la
 * segunda es la que hace que salir de la sesión siga siendo instantáneo sin
 * internet.
 */

/** Un reloj de mentira: el tiempo solo avanza cuando alguien duerme. */
function banco(opciones: {
  cola: number[];
  conexion?: boolean[];
}): { como: ComoSeEspera; dormidas: () => number; reloj: () => number } {
  let t = 0;
  let i = 0;
  let d = 0;
  const conexion = opciones.conexion;

  const como: ComoSeEspera = {
    cuantasFaltan: () => Promise.resolve(opciones.cola[Math.min(i, opciones.cola.length - 1)] ?? 0),
    hayConexion: () => (conexion === undefined ? true : (conexion[Math.min(d, conexion.length - 1)] ?? true)),
    dormir: (ms: number) => {
      t += ms;
      d += 1;
      i += 1;
      return Promise.resolve();
    },
    ahora: () => t
  };

  return { como, dormidas: () => d, reloj: () => t };
}

describe('esperarAQueSuba', () => {
  it('con la cola vacía no espera nada', async () => {
    const { como, dormidas } = banco({ cola: [0] });
    expect(await esperarAQueSuba(como)).toEqual({ vacia: true, quedaron: 0, espero: false });
    expect(dormidas()).toBe(0);
  });

  it('espera hasta que la cola llega a cero, y ahí corta', async () => {
    const { como, dormidas } = banco({ cola: [3, 2, 0, 0, 0] });
    expect(await esperarAQueSuba(como)).toEqual({ vacia: true, quedaron: 0, espero: true });
    // Dos vueltas: 3 -> 2 -> 0. Ni una más.
    expect(dormidas()).toBe(2);
  });

  /**
   * SIN CONEXIÓN NO SE ESPERA.
   *
   * Es la mitad que evita el peor resultado: que salir de la sesión tarde tres
   * segundos justo cuando no hay internet, que es cuando más veces se entra y
   * se sale.
   */
  it('sin conexión no espera, y lo dice', async () => {
    const { como, dormidas } = banco({ cola: [5], conexion: [false] });
    expect(await esperarAQueSuba(como)).toEqual({ vacia: false, quedaron: 5, espero: false });
    expect(dormidas()).toBe(0);
  });

  it('si la conexión se cae a la mitad, deja de esperar', async () => {
    const { como, dormidas } = banco({ cola: [4, 4, 4, 4], conexion: [true, false, false] });
    const fin = await esperarAQueSuba(como);
    expect(fin.vacia).toBe(false);
    expect(dormidas()).toBe(1);
  });

  /**
   * EL TOPE EXISTE Y SE RESPETA. Sin él, una cola que no baja —el servidor
   * rechazando, el token vencido— dejaría la app colgada al salir.
   */
  it('se rinde al llegar al tope y dice cuántas quedaron', async () => {
    const { como, reloj } = banco({ cola: [7] });
    const fin = await esperarAQueSuba(como);
    expect(fin).toEqual({ vacia: false, quedaron: 7, espero: true });
    expect(reloj()).toBeGreaterThanOrEqual(ESPERA_MAXIMA_MS);
    // Y no se pasa de largo: como mucho, una vuelta más del intervalo.
    expect(reloj()).toBeLessThan(ESPERA_MAXIMA_MS + CADA_MS * 2);
  });

  it('el tope se puede acortar', async () => {
    const { como, dormidas } = banco({ cola: [1] });
    await esperarAQueSuba(como, CADA_MS);
    expect(dormidas()).toBe(1);
  });
});
