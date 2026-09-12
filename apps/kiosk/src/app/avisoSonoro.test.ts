import { describe, expect, it, vi } from 'vitest';
import { sonarElAviso } from './avisoSonoro.js';

/**
 * EL SONIDO DE UN AVISO (TESTING capa 3).
 *
 * Lo que se prueba es lo que lo hace distinto de la campanada del arranque —
 * que sea CORTO y BAJO— y lo que tiene en común con ella: que nunca propague un
 * error. Esto suena en medio de una orden; un `throw` acá sube por el efecto de
 * los avisos y los deja sin mostrar por culpa de un sonido.
 *
 * El contexto de audio entra por parámetro por la misma razón que en
 * `campanada.test.ts`: un `window` de mentira revienta el proceso de vitest.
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

describe('el sonido de un aviso', () => {
  it('son dos notas que suben, y las dos se apagan', async () => {
    const { Fabrica, osciladores } = contextoFalso();

    await sonarElAviso(Fabrica);

    expect(osciladores).toHaveLength(2);
    const [primera, segunda] = osciladores;
    expect(segunda?.frequency.value).toBeGreaterThan(primera?.frequency.value ?? 0);
    for (const osc of osciladores) {
      expect(osc.type).toBe('sine');
      // Sin `stop`, el oscilador queda sonando para siempre, y de estos puede
      // haber varios por día.
      expect(osc.stop).toHaveBeenCalled();
    }
  });

  /**
   * CORTO: suena mientras alguien cobra. Todo tiene que haberse apagado antes
   * del segundo, o deja de ser un golpecito en el hombro.
   */
  it('dura menos de un segundo', async () => {
    const { Fabrica, osciladores } = contextoFalso();

    await sonarElAviso(Fabrica);

    for (const osc of osciladores) {
      const [cuando] = osc.stop.mock.calls[0] ?? [];
      expect(Number(cuando)).toBeLessThan(1);
    }
  });

  /** Y BAJO: más bajo que la campanada del arranque, que ya es baja. */
  it('suena más bajo que la campanada', async () => {
    const { Fabrica, gains } = contextoFalso();

    await sonarElAviso(Fabrica);

    const [volumen] = gains[0]?.gain.setValueAtTime.mock.calls[0] ?? [];
    expect(Number(volumen)).toBeGreaterThan(0);
    // La campanada va en 0,11.
    expect(Number(volumen)).toBeLessThan(0.11);
  });

  /* ------------------------------------------------------------------------
     LAS TRES FORMAS DE NO TENER AUDIO. Ninguna puede tumbar los avisos.
     ------------------------------------------------------------------------ */

  it('sin audio en la máquina no pasa nada', async () => {
    await expect(sonarElAviso()).resolves.toBeUndefined();
  });

  it('si el navegador lo bloquea, falla en silencio', async () => {
    const Fabrica = vi.fn(() => {
      throw new Error('not allowed to start');
    }) as unknown as typeof AudioContext;
    await expect(sonarElAviso(Fabrica)).resolves.toBeUndefined();
  });

  it('si el contexto se rompe a mitad de camino, tampoco', async () => {
    const roto = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createGain: () => gainFalso(),
      createBiquadFilter: () => ({
        type: '',
        frequency: { value: 0 },
        Q: { value: 0 },
        connect: vi.fn()
      }),
      createOscillator: () => {
        throw new Error('sin recursos de audio');
      },
      close: vi.fn(() => Promise.resolve())
    };
    const Fabrica = vi.fn(() => roto) as unknown as typeof AudioContext;
    await expect(sonarElAviso(Fabrica)).resolves.toBeUndefined();
  });
});
