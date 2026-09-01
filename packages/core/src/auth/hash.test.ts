import { describe, expect, it } from 'vitest';
import {
  ITERACIONES_PBKDF2,
  hashDePin,
  pinCoincide,
  pinYaEstaEnUso,
  quienTienePin
} from './hash.js';

/**
 * Las vueltas de verdad son 600.000 y tardan lo suyo — es el punto del
 * algoritmo. Casi todos los tests usan pocas para no chocar con el limite de
 * 5 s de TESTING; el ultimo bloque mide el costo REAL, que es un numero que
 * hay que conocer antes de ponerlo en el mostrador.
 */
const RAPIDO = 1000;

describe('el hash y su verificacion', () => {
  it('reconoce el PIN correcto', async () => {
    const almacenado = await hashDePin('483920', undefined, RAPIDO);

    expect(await pinCoincide('483920', almacenado)).toBe(true);
  });

  it('rechaza el PIN equivocado', async () => {
    const almacenado = await hashDePin('483920', undefined, RAPIDO);

    expect(await pinCoincide('483921', almacenado)).toBe(false);
  });

  it('el mismo PIN dos veces da hashes DISTINTOS', async () => {
    const a = await hashDePin('483920', undefined, RAPIDO);
    const b = await hashDePin('483920', undefined, RAPIDO);

    // Sal por empleado. Es exactamente por esto que la base no puede imponer
    // que los PIN sean unicos con un indice: dos iguales no se parecen.
    expect(a).not.toBe(b);
    expect(await pinCoincide('483920', a)).toBe(true);
    expect(await pinCoincide('483920', b)).toBe(true);
  });

  it('guarda sus propios parametros, para poder subirlos despues', async () => {
    const viejo = await hashDePin('483920', undefined, RAPIDO);
    const nuevo = await hashDePin('483920', undefined, RAPIDO * 2);

    expect(viejo.startsWith('pbkdf2-sha256$1000$')).toBe(true);
    expect(nuevo.startsWith('pbkdf2-sha256$2000$')).toBe(true);
    // Subir las vueltas manana no puede invalidar los PIN de ayer.
    expect(await pinCoincide('483920', viejo)).toBe(true);
    expect(await pinCoincide('483920', nuevo)).toBe(true);
  });
});

describe('un hash roto no deja entrar, y tampoco tumba el login', () => {
  for (const roto of [
    '',
    'cualquier cosa',
    'pbkdf2-sha256$1000$soloTresPartes',
    'bcrypt$1000$c2Fs$Y2xhdmU=',
    'pbkdf2-sha256$cero$c2Fs$Y2xhdmU=',
    'pbkdf2-sha256$-5$c2Fs$Y2xhdmU=',
    'pbkdf2-sha256$1000$@@@$###'
  ]) {
    it(`devuelve false ante '${roto.slice(0, 28)}'`, async () => {
      expect(await pinCoincide('483920', roto)).toBe(false);
    });
  }
});

describe('quien tiene ese PIN', () => {
  it('encuentra a la persona sin que la pantalla pregunte quien es', async () => {
    const empleados = [
      { id: 'ana', pinHash: await hashDePin('111222', undefined, RAPIDO) },
      { id: 'beto', pinHash: await hashDePin('483920', undefined, RAPIDO) }
    ];

    expect((await quienTienePin('483920', empleados))?.id).toBe('beto');
  });

  it('devuelve null si no es de nadie', async () => {
    const empleados = [{ id: 'ana', pinHash: await hashDePin('111222', undefined, RAPIDO) }];

    expect(await quienTienePin('999999', empleados)).toBeNull();
  });

  it('con la lista vacia no explota', async () => {
    expect(await quienTienePin('483920', [])).toBeNull();
  });
});

describe('el PIN unico, que la base no puede imponer', () => {
  it('detecta que un PIN ya lo usa alguien', async () => {
    const existentes = [
      await hashDePin('111222', undefined, RAPIDO),
      await hashDePin('483920', undefined, RAPIDO)
    ];

    // Sin esto, dos personas comparten PIN y applied_by apunta a la equivocada
    // — que es todo el control que tiene el negocio (README 5.8).
    expect(await pinYaEstaEnUso('483920', existentes)).toBe(true);
    expect(await pinYaEstaEnUso('777888', existentes)).toBe(false);
  });
});

describe('el costo real, con las vueltas de produccion', () => {
  it('son 600.000, lo que recomienda OWASP', () => {
    expect(ITERACIONES_PBKDF2).toBe(600_000);
  });

  it('verificar un PIN de verdad tarda menos de dos segundos', async () => {
    const almacenado = await hashDePin('483920');

    const desde = Date.now();
    const coincide = await pinCoincide('483920', almacenado);
    const ms = Date.now() - desde;

    expect(coincide).toBe(true);
    // El numero importa: el login prueba contra CADA empleado, asi que el costo
    // del turno es esto por la cantidad de gente. Con dos personas no se nota;
    // si algun dia se notara, la respuesta es bajar vueltas o cambiar de
    // algoritmo, no quitar el hash.
    expect(ms).toBeLessThan(2000);
  });
});
