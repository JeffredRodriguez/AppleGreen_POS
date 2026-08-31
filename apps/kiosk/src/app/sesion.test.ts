import { afterEach, describe, expect, it, vi } from 'vitest';
import { entrarConPin } from './sesion.js';

/**
 * Que el placeholder de verdad se niegue a correr empaquetado.
 *
 * Sin este test, el `if (import.meta.env.PROD)` es una linea que nadie ejecuto
 * nunca — y una proteccion que nadie probo es una que no existe. Es el mismo
 * criterio que los guardias de CI, que se prueban contra violaciones a
 * proposito.
 */
describe('la puerta de entrada', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('en desarrollo deja pasar: es lo visual de F0', async () => {
    await expect(entrarConPin('123456')).resolves.toMatchObject({ rol: 'employee' });
  });

  it('el nombre dice en la cara que no se verifico nada', async () => {
    const sesion = await entrarConPin('123456');
    expect(sesion.nombre).toMatch(/sin verificar/i);
  });

  it('empaquetada, se niega a existir', async () => {
    vi.stubEnv('PROD', true);
    await expect(entrarConPin('123456')).rejects.toThrow(/auth-pin/);
  });
});
