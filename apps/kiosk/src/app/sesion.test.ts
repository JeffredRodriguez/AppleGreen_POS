import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorDeLogin, entrarConPin } from './sesion.js';

/**
 * El lado de la PANTALLA del login. Lo que verifica el PIN vive en el proceso
 * principal; aca se prueba que el renderer no se invente una sesion, que valide
 * lo que cruza el IPC, y que traduzca cada clase de error a algo que se pueda
 * leer en un mostrador.
 */
const conPuente = (respuesta: unknown): void => {
  (globalThis as { agk?: unknown }).agk = {
    entrar: () => Promise.resolve(respuesta),
    salir: () => Promise.resolve()
  };
};

afterEach(() => {
  delete (globalThis as { agk?: unknown }).agk;
  vi.restoreAllMocks();
});

describe('sin proceso principal detras', () => {
  it('NO inventa una sesion', async () => {
    // Antes devolvia "Sesion sin verificar" y dejaba entrar con cualquier cosa.
    // Eso era correcto en F0, cuando no habia con que verificar; ahora que
    // auth-pin existe, dejar pasar seria un agujero.
    await expect(entrarConPin('483920')).rejects.toBeInstanceOf(ErrorDeLogin);
  });

  it('dice que hace falta la aplicacion de escritorio', async () => {
    await expect(entrarConPin('483920')).rejects.toThrow(/escritorio/i);
  });
});

describe('cuando el main contesta', () => {
  it('devuelve el nombre y el rol', async () => {
    conPuente({ ok: true, via: 'red', nombre: 'Jafet Duarte', rol: 'owner' });

    await expect(entrarConPin('483920')).resolves.toEqual({
      nombre: 'Jafet Duarte',
      rol: 'owner',
      sinRed: false
    });
  });

  it('marca cuando se entro sin internet', async () => {
    conPuente({ ok: true, via: 'local', nombre: 'Jafet Duarte', rol: 'owner' });

    await expect(entrarConPin('483920')).resolves.toMatchObject({ sinRed: true });
  });
});

describe('cada error dice que hacer', () => {
  it('PIN incorrecto invita a reintentar', async () => {
    conPuente({ ok: false, error: 'pin-incorrecto' });

    await expect(entrarConPin('000000')).rejects.toThrow(/probá de nuevo/i);
  });

  it('demasiados intentos NO dice que el PIN este mal', async () => {
    conPuente({ ok: false, error: 'demasiados-intentos' });

    // Decirle "PIN incorrecto" a alguien frenado lo manda a probar otros PIN
    // suyos que tampoco van a entrar.
    await expect(entrarConPin('483920')).rejects.toThrow(/esperá/i);
  });

  it('una PC que nunca se conecto lo dice, en vez de culpar al PIN', async () => {
    conPuente({ ok: false, error: 'sin-datos-locales' });

    await expect(entrarConPin('483920')).rejects.toThrow(/internet la primera vez/i);
  });
});

describe('lo que cruza el IPC se valida', () => {
  it('rechaza una respuesta con forma inesperada', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    conPuente({ entro: 'si' });

    await expect(entrarConPin('483920')).rejects.toBeInstanceOf(ErrorDeLogin);
  });

  it('rechaza un ok:true sin nombre, en vez de mostrar undefined', async () => {
    conPuente({ ok: true, via: 'red' });

    await expect(entrarConPin('483920')).rejects.toBeInstanceOf(ErrorDeLogin);
  });

  it('rechaza un rol que no esta en la matriz', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    conPuente({ ok: true, via: 'red', nombre: 'X', rol: 'supervisor' });

    await expect(entrarConPin('483920')).rejects.toBeInstanceOf(ErrorDeLogin);
  });
});
