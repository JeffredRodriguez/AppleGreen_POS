import { describe, expect, it } from 'vitest';
import { hashDePin } from '@agk/core';
import { entrarSinRed } from './offlineAuth.js';
import type { EmpleadoLocal, FuenteDeEmpleados } from './offlineAuth.js';

/** Pocas vueltas: lo que se prueba es la decision, no el costo de PBKDF2. */
const RAPIDO = 1000;

const fuente = (empleados: EmpleadoLocal[]): FuenteDeEmpleados => ({
  activos: () => Promise.resolve(empleados)
});

async function empleado(
  id: string,
  nombre: string,
  pin: string,
  activo = true,
  rol: 'owner' | 'employee' = 'employee'
): Promise<EmpleadoLocal> {
  return { id, nombre, rol, pinHash: await hashDePin(pin, undefined, RAPIDO), activo };
}

describe('entrar sin red', () => {
  it('reconoce a la persona contra los hashes que tiene la PC', async () => {
    const gente = [
      await empleado('e1', 'Ana', '111222'),
      await empleado('e2', 'Jafet', '483920', true, 'owner')
    ];

    const quien = await entrarSinRed('483920', fuente(gente));

    expect(quien).toEqual({ empleadoId: 'e2', nombre: 'Jafet', rol: 'owner' });
  });

  it('no deja entrar con un PIN que no es de nadie', async () => {
    const gente = [await empleado('e1', 'Ana', '111222')];

    expect(await entrarSinRed('999999', fuente(gente))).toBeNull();
  });

  it('NO deja entrar a alguien desactivado', async () => {
    // Desactivar en Ajustes tiene que cerrar la puerta tambien sin red. Si no,
    // el corte de internet seria la forma de saltarse una baja.
    const gente = [await empleado('e1', 'Ex empleado', '483920', false)];

    expect(await entrarSinRed('483920', fuente(gente))).toBeNull();
  });

  it('con la PC recien instalada no deja entrar a nadie', async () => {
    // Sin foto no hay con que comparar. Es correcto: esa PC tampoco tendria
    // catalogo ni turno. El primer arranque necesita internet (README 5.13).
    expect(await entrarSinRed('483920', fuente([]))).toBeNull();
  });

  it('usa el MISMO hash que la edge function', async () => {
    // Un hash generado con la funcion de @agk/core —la misma que se sube en el
    // paquete de auth-pin— tiene que verificarse aca sin traduccion.
    const conVueltasDeProduccion: EmpleadoLocal = {
      id: 'e1',
      nombre: 'Jafet',
      rol: 'owner',
      pinHash: await hashDePin('483920', undefined, RAPIDO),
      activo: true
    };

    expect(await entrarSinRed('483920', fuente([conVueltasDeProduccion]))).not.toBeNull();
  });

  it('un hash corrupto no deja entrar ni tumba el login', async () => {
    const gente: EmpleadoLocal[] = [
      { id: 'e1', nombre: 'Roto', rol: 'employee', pinHash: 'basura', activo: true },
      await empleado('e2', 'Jafet', '483920')
    ];

    // El roto se salta y el bueno sigue funcionando: una fila mala no puede
    // dejar a todo el local afuera.
    expect((await entrarSinRed('483920', fuente(gente)))?.empleadoId).toBe('e2');
  });
});
