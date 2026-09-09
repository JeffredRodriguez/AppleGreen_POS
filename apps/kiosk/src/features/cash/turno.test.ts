import { describe, expect, it } from 'vitest';
import type { MovimientoDeCaja, TurnoDeCaja } from '@agk/core';
import {
  MODOS_DE_CONTEO,
  MOTIVOS_DE_SIEMPRE,
  MOVIMIENTOS_A_MANO,
  arqueo,
  comoSeLee,
  conteoEnBlanco,
  conteoVacio,
  cuantoDuro,
  esDeUnaAnulacion,
  loContado,
  ponerCuantas,
  resumenDelTurno,
  yaDijoAlgo,
  yaSeConto
} from './turno.js';
import type { ElConteo } from './turno.js';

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

/* ==========================================================================
   LAS DOS FORMAS DE DECIR CUANTA PLATA HAY.
   ========================================================================== */

describe('contar o escribir', () => {
  const contando: ElConteo = {
    modo: 'contando',
    conteo: { ...conteoVacio(), 10000: 2, 1000: 3 },
    escrito: ''
  };

  it('abre en el modo de contar: es el que deja auditar despues', () => {
    expect(conteoEnBlanco().modo).toBe('contando');
  });

  it('contando, el monto sale del conteo y el desglose viaja', () => {
    const { monto, desglose } = loContado(contando);
    expect(monto).toBe(23000);
    expect(desglose).toContainEqual({ valor: 10000, cantidad: 2 });
  });

  /** Escribiendo no hay desglose. Vacio, no inventado: ver `ContarElCajon`. */
  it('escribiendo, el desglose va VACIO y no inventado', () => {
    const { monto, desglose } = loContado({ ...contando, modo: 'monto', escrito: '27050' });
    expect(monto).toBe(27050);
    expect(desglose).toEqual([]);
  });

  it('lo que se teclea se limpia: solo digitos', () => {
    expect(loContado({ ...contando, modo: 'monto', escrito: '¢27 050' }).monto).toBe(27050);
  });

  /**
   * CAMBIAR DE PESTAÑA NO COPIA NADA. Cada modo guarda su respuesta, y vale la
   * del modo que este a la vista — que es el numero que dice el boton. Copiar
   * el total a la casilla crearia dos respuestas y ninguna regla que diga cual
   * gana.
   */
  it('cada modo guarda lo suyo: cambiar de pestaña no pisa el otro', () => {
    const conLas_dos: ElConteo = { ...contando, escrito: '99999' };
    expect(loContado({ ...conLas_dos, modo: 'contando' }).monto).toBe(23000);
    expect(loContado({ ...conLas_dos, modo: 'monto' }).monto).toBe(99999);
  });

  it('las dos pestañas de la pantalla son los dos modos que sabe leer', () => {
    expect(MODOS_DE_CONTEO.map((m) => m.valor)).toEqual(['contando', 'monto']);
  });
});

describe('si ya contesto', () => {
  const vacio = conteoEnBlanco();

  it('el silencio no se puede guardar', () => {
    expect(yaDijoAlgo(vacio)).toBe(false);
    expect(yaDijoAlgo({ ...vacio, modo: 'monto' })).toBe(false);
  });

  /**
   * UN CAJON QUE ABRE CON ¢0 EXISTE —no hay fondo para vuelto— y es una
   * respuesta legitima. Lo que no se puede guardar es el cero de no haber
   * tocado nada, y son dos ceros distintos.
   */
  it('un cero escrito SI es una respuesta', () => {
    expect(yaDijoAlgo({ ...vacio, modo: 'monto', escrito: '0' })).toBe(true);
    expect(loContado({ ...vacio, modo: 'monto', escrito: '0' }).monto).toBe(0);
  });

  it('contando, contesto quien puso alguna cantidad', () => {
    expect(yaDijoAlgo({ ...vacio, conteo: { ...conteoVacio(), 500: 1 } })).toBe(true);
  });

  it('escribir no cuenta como contar, ni al reves', () => {
    expect(yaDijoAlgo({ ...vacio, modo: 'contando', escrito: '5000' })).toBe(false);
    expect(yaDijoAlgo({ ...vacio, modo: 'monto', conteo: { ...conteoVacio(), 500: 1 } })).toBe(
      false
    );
  });
});

describe('cuanto duro el turno', () => {
  const abrio = '2026-09-01T12:00:00.000Z';

  it('horas y minutos', () => {
    expect(cuantoDuro(abrio, '2026-09-01T20:40:00.000Z')).toBe('8 h 40 min');
  });

  it('solo minutos cuando no llega a la hora', () => {
    expect(cuantoDuro(abrio, '2026-09-01T12:25:00.000Z')).toBe('25 min');
  });

  it('solo horas cuando son redondas', () => {
    expect(cuantoDuro(abrio, '2026-09-01T15:00:00.000Z')).toBe('3 h');
  });

  /** Un turno abierto no duro nada TODAVIA, que no es lo mismo que "0 min". */
  it('sin cierre no hay duracion', () => {
    expect(cuantoDuro(abrio, null)).toBeNull();
  });

  it('una fecha ilegible tampoco inventa una duracion', () => {
    expect(cuantoDuro(abrio, 'anoche')).toBeNull();
  });

  /** Los relojes de dos PC pueden discrepar: al reves no se devuelve un negativo. */
  it('un cierre anterior a la apertura no da un numero al reves', () => {
    expect(cuantoDuro(abrio, '2026-09-01T11:00:00.000Z')).toBeNull();
  });
});
