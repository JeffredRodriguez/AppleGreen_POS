import { describe, expect, it } from 'vitest';
import { describirDesfase } from './desfase.js';

/**
 * El aviso del reloj casi nunca aparece — y por eso hay que probarlo aca.
 *
 * Un texto que se ve una vez cada seis meses es donde sobrevive un "1 minutos"
 * durante anios sin que nadie lo reporte.
 */

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

describe('para que lado', () => {
  it('positivo es adelantada: el reloj local va por delante del servidor', () => {
    expect(describirDesfase(20 * MINUTO)).toBe('20 minutos adelantada');
  });

  it('negativo es atrasada', () => {
    expect(describirDesfase(-20 * MINUTO)).toBe('20 minutos atrasada');
  });
});

describe('la unidad', () => {
  it('debajo de dos horas habla en minutos', () => {
    expect(describirDesfase(119 * MINUTO)).toBe('119 minutos adelantada');
  });

  it('la unidad la decide el numero redondeado, no el crudo', () => {
    // 1 h 59 min 50 s. Redondeando despues de elegir la rama saldria
    // "120 minutos", que nadie escribe.
    expect(describirDesfase(HORA + 59 * MINUTO + 50_000)).toBe('2 horas adelantada');
  });

  it('desde dos horas habla en horas', () => {
    expect(describirDesfase(5 * HORA)).toBe('5 horas adelantada');
    expect(describirDesfase(23 * HORA)).toBe('23 horas adelantada');
  });

  it('desde un dia habla en dias', () => {
    // El caso de la pila del CMOS muerta: la PC no arranca veinte minutos
    // corrida, arranca en otro anio.
    expect(describirDesfase(DIA)).toBe('1 día adelantada');
    expect(describirDesfase(-6000 * DIA)).toBe('6000 días atrasada');
  });
});

describe('el singular', () => {
  it('cada rama tiene su singular, y las tres se pueden alcanzar', () => {
    // Un texto que no puede aparecer nunca no esta probado, esta ausente. Por
    // eso el corte de dias va en 24 h y no en 48: con 48, "1 dia" no existiria.
    expect(describirDesfase(MINUTO)).toBe('1 minuto adelantada');
    expect(describirDesfase(-DIA)).toBe('1 día atrasada');
  });
});
