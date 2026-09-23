import { describe, expect, it } from 'vitest';
import {
  NADA_SE_SABE,
  SECCIONES_DE_AJUSTES,
  comoEsta,
  cuantoHayQueMirar,
  seccionesQueVe
} from './puertas.js';
import type { LoQueSeSabe } from './puertas.js';

/**
 * LAS PUERTAS DE AJUSTES (TESTING capa 3).
 *
 * Dos cosas que no se pueden equivocar:
 *
 *   1. QUIÉN VE QUÉ. Empleados es la única celda de la matriz que separa a los
 *      dos roles (README 5.8). Que se cuele es mostrarle a un empleado un
 *      formulario que el servidor va a rechazar.
 *   2. QUÉ DICE CADA PUERTA SIN ABRIRLA. Una que afirma "nada rechazado"
 *      cuando todavía no preguntó es peor que una que no dice nada: apaga la
 *      única señal de que hay ventas sin subir.
 */

const con = (parte: Partial<LoQueSeSabe>): LoQueSeSabe => ({ ...NADA_SE_SABE, ...parte });

describe('seccionesQueVe', () => {
  it('el dueño ve las cuatro', () => {
    expect(seccionesQueVe('owner').map((s) => s.id)).toEqual([...SECCIONES_DE_AJUSTES]);
  });

  it('el empleado no ve Empleados', () => {
    const suyas = seccionesQueVe('employee').map((s) => s.id);
    expect(suyas).not.toContain('empleados');
    expect(suyas).toContain('impresora');
  });

  /* Falla cerrado, igual que `can`: un rol que no existe no ve nada de lo que
     esté protegido. */
  it('un rol que no existe no ve lo del dueño', () => {
    expect(seccionesQueVe('gerente').map((s) => s.id)).not.toContain('empleados');
  });
});

describe('comoEsta', () => {
  /**
   * `null` ES "TODAVÍA NO SE SABE", NO "NO HAY".
   *
   * Mientras el buzón no contestó, la puerta no puede decir "nada rechazado":
   * eso apagaría la única señal de que hay ventas sin subir, y justo cuando el
   * servidor no responde es cuando más las hay.
   */
  it('sin datos no afirma nada', () => {
    for (const s of SECCIONES_DE_AJUSTES) {
      expect(comoEsta(s, NADA_SE_SABE)).toBeNull();
    }
  });

  it('cuenta las personas que pueden entrar', () => {
    expect(comoEsta('empleados', con({ empleados: 3 }))?.texto).toBe('3 personas pueden entrar');
    expect(comoEsta('empleados', con({ empleados: 1 }))?.texto).toBe('1 persona puede entrar');
  });

  it('lo rechazado es un aviso, y cero es un visto', () => {
    expect(comoEsta('revision', con({ rechazadas: 2 }))).toEqual({
      texto: '2 cosas rechazadas sin resolver',
      tono: 'aviso'
    });
    expect(comoEsta('revision', con({ rechazadas: 0 }))).toEqual({
      texto: 'Nada rechazado',
      tono: 'ok'
    });
  });

  /**
   * LA COLA MANDA SOBRE LO ELEGIDO.
   *
   * Una impresora bien configurada con nueve tickets atorados no está "bien", y
   * ese es justo el caso que hay que ver sin abrir la puerta (README 5.7).
   */
  it('los tickets atorados tapan el nombre de la impresora', () => {
    expect(comoEsta('impresora', con({ impresora: 'Vista previa PDF', enLaCola: 0 }))).toEqual({
      texto: 'Vista previa PDF',
      tono: 'neutro'
    });
    expect(comoEsta('impresora', con({ impresora: 'Vista previa PDF', enLaCola: 9 }))).toEqual({
      texto: '9 tickets esperando a la impresora',
      tono: 'aviso'
    });
  });

  it('una versión nueva se avisa y estar al día se da por bueno', () => {
    expect(comoEsta('actualizaciones', con({ actualizacion: 'available' }))?.tono).toBe('aviso');
    expect(comoEsta('actualizaciones', con({ actualizacion: 'ready' }))?.tono).toBe('aviso');
    expect(comoEsta('actualizaciones', con({ actualizacion: 'up-to-date' }))?.tono).toBe('ok');
    expect(comoEsta('actualizaciones', con({ actualizacion: 'checking' }))?.tono).toBe('neutro');
  });
});

describe('cuantoHayQueMirar', () => {
  it('cuenta solo lo que hay que atender', () => {
    const datos = con({
      empleados: 3,
      rechazadas: 2,
      impresora: 'Sin impresora',
      enLaCola: 4,
      actualizacion: 'up-to-date'
    });
    // Lo rechazado y los tickets atorados. Ni las personas ni el updater al día.
    expect(cuantoHayQueMirar('owner', datos)).toBe(2);
  });

  it('con todo en orden es cero', () => {
    const datos = con({
      empleados: 3,
      rechazadas: 0,
      impresora: 'Sin impresora',
      enLaCola: 0,
      actualizacion: 'up-to-date'
    });
    expect(cuantoHayQueMirar('owner', datos)).toBe(0);
  });

  /* Lo que no se sabe todavía no se cuenta: un número que sube solo cuando la
     app termina de preguntar se lee como un problema que apareció. */
  it('lo que todavía no contestó no se cuenta', () => {
    expect(cuantoHayQueMirar('owner', NADA_SE_SABE)).toBe(0);
  });
});
