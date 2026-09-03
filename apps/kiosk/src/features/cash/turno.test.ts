import { describe, expect, it } from 'vitest';
import type { MovimientoDeCaja, TurnoDeCaja } from '@agk/core';
import {
  MOTIVOS_DE_SIEMPRE,
  MOVIMIENTOS_A_MANO,
  arqueo,
  comoSeLee,
  conteoVacio,
  esDeUnaAnulacion,
  ponerCuantas,
  resumenDelTurno,
  yaSeConto
} from './turno.js';

/**
 * LO QUE LA CAJA DECIDE (TESTING capa 3).
 *
 * Un error acá no se ve como un error: se ve como plata que falta. Quien cuenta
 * el cajón a las once de la noche no tiene con qué discutirle a un número.
 */

const TURNO: TurnoDeCaja = {
  id: '01930000-6666-7000-8000-000000000001',
  abiertoEn: '2026-09-01T12:00:00.000Z',
  abiertoPor: '01930000-7777-7000-8000-000000000001',
  apertura: 50000,
  desgloseDeApertura: [{ valor: 10000, cantidad: 5 }],
  cerradoEn: null,
  cerradoPor: null,
  contado: null,
  esperado: null,
  desgloseDeCierre: [],
  ventasEnEfectivo: null,
  movimientos: null,
  diferencia: null
};

const movimiento = (
  tipo: MovimientoDeCaja['tipo'],
  monto: number,
  motivo = 'x'
): MovimientoDeCaja => ({
  id: `01930000-6666-7000-8000-00000000000${String(monto).length}`,
  turnoId: TURNO.id,
  tipo,
  monto,
  motivo,
  ordenId: null,
  creadoEn: '2026-09-01T15:00:00.000Z'
});

describe('contar el cajón', () => {
  it('el conteo en blanco tiene todas las denominaciones en cero', () => {
    const vacio = conteoVacio();
    expect(Object.values(vacio).every((c) => c === 0)).toBe(true);
    expect(yaSeConto(vacio)).toBe(false);
  });

  it('poner una cantidad no toca las demás', () => {
    const uno = ponerCuantas(conteoVacio(), 10000, 4);
    const dos = ponerCuantas(uno, 1000, 3);

    expect(dos[10000]).toBe(4);
    expect(dos[1000]).toBe(3);
    expect(yaSeConto(dos)).toBe(true);
  });

  /*
   * Mientras alguien cuenta, el campo pasa por el estado vacío en cada
   * corrección. Un NaN metido en la suma dejaría el total en blanco justo
   * cuando se está mirando.
   */
  it('una cantidad rota vale cero y no rompe el conteo', () => {
    const roto = ponerCuantas(conteoVacio(), 5000, Number.NaN);
    expect(roto[5000]).toBe(0);
    expect(yaSeConto(roto)).toBe(false);
  });

  it('una cantidad negativa vale cero: no se pueden contar −2 billetes', () => {
    expect(ponerCuantas(conteoVacio(), 5000, -2)[5000]).toBe(0);
  });

  it('una cantidad con decimales se trunca: no hay medio billete', () => {
    expect(ponerCuantas(conteoVacio(), 5000, 2.9)[5000]).toBe(2);
  });
});

describe('el resumen del turno', () => {
  it('suma los movimientos con su signo y arma lo esperado', () => {
    const r = resumenDelTurno(TURNO, 137400, [
      movimiento('add', 20000),
      movimiento('drop', -100000)
    ]);

    expect(r.movimientos).toBe(-80000);
    expect(r.esperado).toBe(50000 + 137400 - 80000);
  });

  it('sin movimientos, lo esperado es la apertura más el efectivo', () => {
    expect(resumenDelTurno(TURNO, 12000, []).esperado).toBe(62000);
  });

  /** La devolución de una anulación es un movimiento como cualquier otro. */
  it('un payout de anulación entra en la suma', () => {
    const r = resumenDelTurno(TURNO, 137400, [movimiento('payout', -2400)]);
    expect(r.esperado).toBe(50000 + 137400 - 2400);
  });
});

describe('el arqueo', () => {
  /*
   * CERO CONTADO NO ES "FALTA TODO". Una alarma que se enciende sola y se apaga
   * sola deja de mirarse a la tercera vez.
   */
  it('no dice nada hasta que se cuenta algo', () => {
    const sinEmpezar = arqueo(0, 187400, false);
    expect(sinEmpezar.diferencia).toBeNull();
    expect(sinEmpezar.como).toBeNull();
  });

  it('cuadra cuando lo contado es lo esperado', () => {
    expect(arqueo(187400, 187400, true)).toMatchObject({ diferencia: 0, como: 'cuadra' });
  });

  it('dice que sobra, no "+100"', () => {
    expect(arqueo(187500, 187400, true)).toMatchObject({ diferencia: 100, como: 'sobra' });
  });

  it('dice que falta, no "−400"', () => {
    expect(arqueo(187000, 187400, true)).toMatchObject({ diferencia: -400, como: 'falta' });
  });
});

describe('los movimientos', () => {
  /** `payout` lo escribe la anulación de una orden cobrada (README 5.12). */
  it('a mano solo se anotan entradas y salidas', () => {
    expect(MOVIMIENTOS_A_MANO.map((m) => m.valor)).toEqual(['add', 'drop']);
  });

  it('una devolución se lee distinto de una salida', () => {
    expect(comoSeLee(movimiento('payout', -2400))).toBe('Devolución');
    expect(comoSeLee(movimiento('drop', -100000))).toBe('Salió');
    expect(comoSeLee(movimiento('add', 20000))).toBe('Entró');
  });

  it('la devolución se distingue para poder marcarla aparte', () => {
    expect(esDeUnaAnulacion(movimiento('payout', -2400))).toBe(true);
    expect(esDeUnaAnulacion(movimiento('drop', -2400))).toBe(false);
  });

  it('los dos tipos que se anotan a mano tienen motivos de siempre', () => {
    for (const m of MOVIMIENTOS_A_MANO) {
      expect(MOTIVOS_DE_SIEMPRE[m.valor].length).toBeGreaterThan(0);
    }
  });
});
