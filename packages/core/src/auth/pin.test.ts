import { describe, expect, it } from 'vitest';
import { LARGO_PIN, esPinCompleto, revisarPin } from './pin.js';

describe('el largo', () => {
  it('son seis digitos, el mismo numero que la migracion y la edge function', () => {
    expect(LARGO_PIN).toBe(6);
  });

  it('rechaza uno corto y uno largo', () => {
    expect(revisarPin('12345')).toBe('largo');
    expect(revisarPin('1234567')).toBe('largo');
  });
});

describe('solo digitos', () => {
  it('rechaza letras y simbolos', () => {
    expect(revisarPin('12345a')).toBe('no-son-digitos');
    expect(revisarPin('12 456')).toBe('no-son-digitos');
    expect(revisarPin('+12345')).toBe('no-son-digitos');
  });

  it('rechaza los seis vacios', () => {
    expect(revisarPin('      ')).toBe('no-son-digitos');
  });
});

describe('los PIN que nadie deberia poder elegir', () => {
  it('rechaza los seis digitos iguales', () => {
    expect(revisarPin('000000')).toBe('demasiado-obvio');
    expect(revisarPin('777777')).toBe('demasiado-obvio');
  });

  it('rechaza la escalera hacia arriba y hacia abajo', () => {
    expect(revisarPin('123456')).toBe('demasiado-obvio');
    expect(revisarPin('654321')).toBe('demasiado-obvio');
    expect(revisarPin('456789')).toBe('demasiado-obvio');
  });

  it('acepta uno normal', () => {
    expect(revisarPin('483920')).toBeNull();
    expect(revisarPin('100200')).toBeNull();
  });

  it('no confunde con una escalera algo que solo empieza parecido', () => {
    // 1,2,3 y despues se rompe. No es escalera.
    expect(revisarPin('123954')).toBeNull();
  });
});

describe('esPinCompleto', () => {
  it('es la forma para intentar entrar, no la regla para darlo de alta', () => {
    // 123456 no se puede CREAR, pero si alguien lo tiene de antes tiene que
    // poder intentar entrar con el: rechazarlo en la puerta no lo protege de
    // nada y deja a esa persona afuera.
    expect(esPinCompleto('123456')).toBe(true);
    expect(revisarPin('123456')).toBe('demasiado-obvio');
  });

  it('no acepta uno incompleto', () => {
    expect(esPinCompleto('12345')).toBe(false);
    expect(esPinCompleto('')).toBe(false);
  });
});
