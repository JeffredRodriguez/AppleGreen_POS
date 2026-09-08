import { describe, expect, it } from 'vitest';
import {
  PASOS_DEL_ARRANQUE,
  PISO_MS,
  TOPE_MS,
  esperaHastaIrse,
  loQueNoLlego,
  progresoDelArranque
} from './arranque.js';
import type { PasoDelArranque } from './arranque.js';

/**
 * LA CORTINA DE ARRANQUE (TESTING capa 3).
 *
 * Un error acá no se ve como un error: se ve como una app que "a veces tarda en
 * abrir", o que parpadea al arrancar, o —el caro— que se queda en el logo y no
 * deja cobrar. Ninguna de las tres se distingue mirando una captura, que es por
 * lo que esta lógica está separada del componente.
 */

const TODOS = [...PASOS_DEL_ARRANQUE];

describe('cuanto del arranque esta hecho', () => {
  it('sin nada es cero, y con los tres es uno', () => {
    expect(progresoDelArranque([])).toBe(0);
    expect(progresoDelArranque(TODOS)).toBe(1);
  });

  it('cada paso avanza su parte', () => {
    expect(progresoDelArranque(['letras'])).toBeCloseTo(1 / 3);
    expect(progresoDelArranque(['letras', 'marca'])).toBeCloseTo(2 / 3);
  });

  /**
   * MARCAR DOS VECES EL MISMO PASO NO ADELANTA NADA. `fonts.ready` puede
   * resolver dos veces entre StrictMode y un remontaje, y una barra que llega
   * al final porque una promesa se cumplió dos veces está mintiendo.
   */
  it('repetir un paso no llena la barra', () => {
    expect(progresoDelArranque(['letras', 'letras', 'letras'])).toBeCloseTo(1 / 3);
  });
});

describe('cuando se puede ir la cortina', () => {
  /** Mientras falte trabajo no hay cuánto esperar: no se programa nada. */
  it('con algo pendiente no hay espera que dar', () => {
    expect(esperaHastaIrse([], 0)).toBeNull();
    expect(esperaHastaIrse(['letras', 'marca'], 9999)).toBeNull();
  });

  /**
   * EL PISO ES PARA QUE NO PARPADEE. Un arranque de 300 ms con una cortina que
   * aparece y desaparece se ve como un error de dibujo, no como una marca.
   */
  it('lista temprano espera lo que falta del piso', () => {
    expect(esperaHastaIrse(TODOS, 300)).toBe(PISO_MS - 300);
  });

  /** Y lista tarde no espera nada: el piso ya se cumplió solo. */
  it('lista tarde se va enseguida', () => {
    expect(esperaHastaIrse(TODOS, PISO_MS + 1)).toBe(0);
    expect(esperaHastaIrse(TODOS, 30_000)).toBe(0);
  });
});

describe('lo que no llego', () => {
  it('nombra solo lo que falta', () => {
    expect(loQueNoLlego(['marca'])).toEqual(['letras', 'maquina']);
    expect(loQueNoLlego(TODOS)).toEqual([]);
  });

  /** Un paso repetido tampoco confunde a la lista del aviso. */
  it('un repetido no reaparece como faltante', () => {
    const repetido: PasoDelArranque[] = ['letras', 'letras', 'marca', 'maquina'];
    expect(loQueNoLlego(repetido)).toEqual([]);
  });
});

/**
 * EL TECHO TIENE QUE ESTAR ARRIBA DEL PISO.
 *
 * No es una obviedad: son dos constantes que se tocan por separado, y con el
 * techo por debajo del piso TODOS los arranques se irían por el camino del
 * vencimiento —avisando por consola que no llegó nada, con todo llegado— y la
 * cortina se iría antes de que terminara su propia animación. Se vería casi
 * bien, que es lo peor que puede pasar.
 */
it('el techo esta arriba del piso', () => {
  expect(TOPE_MS).toBeGreaterThan(PISO_MS);
});
