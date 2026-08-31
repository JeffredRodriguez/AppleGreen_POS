import { describe, expect, it } from 'vitest';
import { LARGO_PIN, agregarDigito, borrarDigito, digitoDeTecla, estaCompleto } from './pin.js';

describe('teclado de PIN', () => {
  it('ignora lo que no sea un digito', () => {
    // Es lo que le llega al manejador de teclado cuando alguien apoya la mano.
    for (const tecla of ['Shift', 'a', 'F5', 'Enter', '', ' ', '.', '-1']) {
      expect(agregarDigito('12', tecla)).toBe('12');
    }
  });

  it('agrega un digito por vez', () => {
    expect(agregarDigito('', '7')).toBe('7');
    expect(agregarDigito('7', '0')).toBe('70');
  });

  it('no pasa del largo: el digito de mas se descarta, no desplaza', () => {
    const lleno = '1'.repeat(LARGO_PIN);
    expect(agregarDigito(lleno, '9')).toBe(lleno);
  });

  it('borrar sobre vacio no explota', () => {
    expect(borrarDigito('')).toBe('');
    expect(borrarDigito('12')).toBe('1');
  });

  it('completo es exactamente el largo, no "al menos"', () => {
    expect(estaCompleto('1'.repeat(LARGO_PIN - 1))).toBe(false);
    expect(estaCompleto('1'.repeat(LARGO_PIN))).toBe(true);
    // Imposible por agregarDigito, pero si alguien lo hace posible el envio
    // automatico tiene que seguir disparando una sola vez.
    expect(estaCompleto('1'.repeat(LARGO_PIN + 1))).toBe(false);
  });
});

describe('que digito se tecleo', () => {
  it('el digito de arriba llega por key', () => {
    expect(digitoDeTecla('7', 'Digit7')).toBe('7');
  });

  it('con NumLock apagado el numpad llega como flecha, y el digito sale de code', () => {
    // El caso que rompia el teclado entero sin un solo error en consola.
    expect(digitoDeTecla('ArrowLeft', 'Numpad4')).toBe('4');
    expect(digitoDeTecla('ArrowDown', 'Numpad2')).toBe('2');
    expect(digitoDeTecla('End', 'Numpad1')).toBe('1');
  });

  it('una tecla que no es un digito no lo es ni por key ni por code', () => {
    expect(digitoDeTecla('Enter', 'NumpadEnter')).toBeNull();
    expect(digitoDeTecla('a', 'KeyA')).toBeNull();
    expect(digitoDeTecla('Backspace', 'Backspace')).toBeNull();
    expect(digitoDeTecla('+', 'NumpadAdd')).toBeNull();
  });

  it('sin code sigue funcionando: no todo evento lo trae', () => {
    expect(digitoDeTecla('3')).toBe('3');
    expect(digitoDeTecla('ArrowLeft')).toBeNull();
  });
});
