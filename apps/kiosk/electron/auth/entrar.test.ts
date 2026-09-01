import { describe, expect, it } from 'vitest';
import { decidir } from './entrar.js';
import type { LoQueSabeLaPC, RespuestaRed } from './entrar.js';

/**
 * LA DECISION DEL LOGIN.
 *
 * Es la unica parte del login que decide algo, y estuvo sin test hasta que se
 * separo de los efectos: mientras vivio junto a `safeStorage` y al `fetch`, el
 * archivo importaba `electron` y no habia forma de correrlo.
 */

const CON_SESION: RespuestaRed = {
  tipo: 'ok',
  datos: {
    empleado: { id: 'e1', nombre: 'Jafet Duarte', rol: 'owner' },
    session: { access_token: 'a', refresh_token: 'r', expires_at: 1 }
  }
};

const NADA_LOCAL: LoQueSabeLaPC = { quien: null, hayFoto: false };
const CON_FOTO: LoQueSabeLaPC = { quien: null, hayFoto: true };
const RECONOCIDO: LoQueSabeLaPC = {
  quien: { empleadoId: 'e1', nombre: 'Jafet Duarte', rol: 'owner' },
  hayFoto: true
};

describe('cuando la nube contesta que si', () => {
  it('entra por red, con el nombre y el rol que dio el servidor', () => {
    expect(decidir(CON_SESION, NADA_LOCAL)).toEqual({
      ok: true,
      via: 'red',
      nombre: 'Jafet Duarte',
      rol: 'owner'
    });
  });
});

describe('cuando la nube RECHAZA, no se cae a local', () => {
  // La regla mas delicada del login. Un 401 significa que el servidor miro y
  // dijo que no; preguntarle despues a la PC seria pedir una segunda opinion a
  // quien tiene los datos mas viejos.
  it('un 401 es PIN incorrecto, aunque la PC reconozca ese PIN', () => {
    const red: RespuestaRed = { tipo: 'rechazo', codigo: 401 };

    expect(decidir(red, RECONOCIDO)).toEqual({ ok: false, error: 'pin-incorrecto' });
  });

  it('el caso que esto evita: alguien desactivado hace un rato', () => {
    // El servidor ya no lo deja entrar; la foto local todavia lo tiene activo
    // porque se tomo antes. Sin esta regla, desactivar a alguien en Ajustes no
    // serviria de nada mientras su PC tuviera una foto vieja.
    const red: RespuestaRed = { tipo: 'rechazo', codigo: 401 };

    expect(decidir(red, RECONOCIDO).ok).toBe(false);
  });

  it('un 429 no dice que el PIN este mal', () => {
    const red: RespuestaRed = { tipo: 'rechazo', codigo: 429 };

    expect(decidir(red, RECONOCIDO)).toEqual({ ok: false, error: 'demasiados-intentos' });
  });

  it('cualquier otro codigo se trata como PIN incorrecto y no como exito', () => {
    for (const codigo of [400, 403, 500, 503]) {
      expect(decidir({ tipo: 'rechazo', codigo }, RECONOCIDO).ok).toBe(false);
    }
  });
});

describe('cuando NO hubo nube', () => {
  it('entra por local si la PC reconoce el PIN', () => {
    expect(decidir({ tipo: 'sin-red' }, RECONOCIDO)).toEqual({
      ok: true,
      via: 'local',
      nombre: 'Jafet Duarte',
      rol: 'owner'
    });
  });

  it('con foto y PIN desconocido, dice que el PIN esta mal', () => {
    expect(decidir({ tipo: 'sin-red' }, CON_FOTO)).toEqual({
      ok: false,
      error: 'pin-incorrecto'
    });
  });

  it('sin foto, NO culpa al PIN: esa PC nunca se conecto', () => {
    // Decirle "PIN incorrecto" a alguien cuya PC nunca sincronizo lo manda a
    // probar PIN suyos que tampoco van a entrar, y el problema es otro.
    expect(decidir({ tipo: 'sin-red' }, NADA_LOCAL)).toEqual({
      ok: false,
      error: 'sin-datos-locales'
    });
  });
});

describe('el via dice por donde se entro', () => {
  it('nunca dice red cuando se entro sin red, ni al reves', () => {
    expect(decidir(CON_SESION, RECONOCIDO).via).toBe('red');
    expect(decidir({ tipo: 'sin-red' }, RECONOCIDO).via).toBe('local');
  });
});
