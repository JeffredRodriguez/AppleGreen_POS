import { describe, expect, it, vi } from 'vitest';
import { sonarLaCampanada } from './campanada.js';

/**
 * LA CAMPANADA (TESTING capa 3).
 *
 * Dos cosas que probar, y la segunda importa más que la primera: que suene el
 * acorde entero, y que **nunca** propague un error. Esto corre en el arranque de
 * un POS; un `throw` acá sube por el efecto de la cortina y deja la caja sin
 * abrir por un sonido de bienvenida.
 *
 * Se prueba contra un contexto de audio de mentira, que entra por parámetro. No
 * es hacer trampa: lo que puede estar mal es CÓMO se arma la envolvente
 * —cuántas voces, si el ataque arranca en silencio— y eso son llamadas, no
 * ondas. Que la tarjeta de sonido suene no lo prueba ningún test.
 *
 * Y el contexto entra por parámetro en vez de inventar un `window` global
 * porque eso último REVIENTA el proceso de vitest: vite decide si está en un
 * navegador mirando `window`, y con uno de mentira se va de memoria y mata al
 * worker. Pasó de verdad, escribiendo este archivo.
 */

const gainFalso = () => ({
  gain: {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn()
  },
  connect: vi.fn()
});

type GainFalso = ReturnType<typeof gainFalso>;

interface OscFalso {
  type: string;
  frequency: { value: number };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

/** Un contexto de audio que anota lo que le piden. */
function contextoFalso(): {
  Fabrica: typeof AudioContext;
  gains: GainFalso[];
  osciladores: OscFalso[];
} {
  const gains: GainFalso[] = [];
  const osciladores: OscFalso[] = [];
  const ctx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createGain: () => {
      const g = gainFalso();
      gains.push(g);
      return g;
    },
    createOscillator: () => {
      const o: OscFalso = {
        type: '',
        frequency: { value: 0 },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      };
      osciladores.push(o);
      return o;
    },
    createBiquadFilter: () => ({
      type: '',
      frequency: { value: 0 },
      Q: { value: 0 },
      connect: vi.fn()
    }),
    resume: vi.fn(),
    close: vi.fn(() => Promise.resolve())
  };
  return { Fabrica: vi.fn(() => ctx) as unknown as typeof AudioContext, gains, osciladores };
}

describe('la campanada del arranque', () => {
  it('arma el acorde entero: cinco voces, todas con principio y final', async () => {
    const { Fabrica, osciladores } = contextoFalso();

    await sonarLaCampanada(Fabrica);

    expect(osciladores).toHaveLength(5);
    for (const osc of osciladores) {
      expect(osc.type).toBe('sine');
      expect(osc.frequency.value).toBeGreaterThan(0);
      // Sin `stop`, el oscilador queda sonando para siempre. En una caja que se
      // abre y se cierra todo el día eso se acumula.
      expect(osc.start).toHaveBeenCalled();
      expect(osc.stop).toHaveBeenCalled();
    }
  });

  /**
   * EL ATAQUE LENTO ES LA MITAD DEL ASUNTO. Un acorde que entra de golpe en el
   * arranque asusta, y lo que asusta se apaga a la semana. La envolvente general
   * tiene que empezar casi en silencio y subir, no arrancar arriba.
   */
  it('no entra de golpe: arranca casi en silencio y sube', async () => {
    const { Fabrica, gains } = contextoFalso();

    await sonarLaCampanada(Fabrica);

    const maestro = gains[0];
    expect(maestro).toBeDefined();
    const [arranque] = maestro?.gain.setValueAtTime.mock.calls[0] ?? [];
    const [pico, cuando] = maestro?.gain.exponentialRampToValueAtTime.mock.calls[0] ?? [];
    expect(Number(arranque)).toBeLessThan(0.001);
    expect(Number(pico)).toBeGreaterThan(Number(arranque));
    // Y tarda en llegar: si el pico fuera instantáneo, sería un golpe.
    expect(Number(cuando)).toBeGreaterThan(0.2);
  });

  /* ------------------------------------------------------------------------
     LAS TRES FORMAS DE NO TENER AUDIO. Ninguna puede llegar a la cortina.
     ------------------------------------------------------------------------ */

  /** Sin navegador no hay `window`, que es exactamente el caso "sin audio". */
  it('sin audio en la maquina no pasa nada', async () => {
    await expect(sonarLaCampanada()).resolves.toBeUndefined();
  });

  it('si el navegador lo bloquea, falla en silencio', async () => {
    const Fabrica = vi.fn(() => {
      throw new Error('not allowed to start');
    }) as unknown as typeof AudioContext;
    await expect(sonarLaCampanada(Fabrica)).resolves.toBeUndefined();
  });

  it('si el contexto se rompe a mitad de camino, tampoco', async () => {
    const roto = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createGain: () => gainFalso(),
      createBiquadFilter: () => ({ type: '', frequency: { value: 0 }, Q: { value: 0 }, connect: vi.fn() }),
      createOscillator: () => {
        throw new Error('sin recursos de audio');
      },
      close: vi.fn(() => Promise.resolve())
    };
    const Fabrica = vi.fn(() => roto) as unknown as typeof AudioContext;
    await expect(sonarLaCampanada(Fabrica)).resolves.toBeUndefined();
  });
});
