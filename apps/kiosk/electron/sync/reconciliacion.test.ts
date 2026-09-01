import { describe, expect, it } from 'vitest';
import { comparar } from './reconciliacion.js';
import type { ContextoLocal, LadoDelDia } from './reconciliacion.js';

/**
 * LA RECONCILIACION DIARIA — punto 10 de la lista corta de TESTING.
 *
 * Es la unica pieza que DEMUESTRA que no se perdio nada (README 5.19). Todo lo
 * demas —el RPC transaccional, la idempotencia, el buzon— busca que no se
 * pierda; esto es lo que permite responder "si, y aca esta la comparacion".
 *
 * Por eso lo que hay que probar no es que diga que si cuando todo esta bien:
 * es que diga que NO, con nombre y apellido, en cada forma de estar mal.
 */

const DIA = '2026-09-01';
const A = '01930000-7777-7000-8000-00000000000a';
const B = '01930000-7777-7000-8000-00000000000b';
const C = '01930000-7777-7000-8000-00000000000c';

const limpio: ContextoLocal = { enLaCola: 0, enElBuzon: 0, sinTurno: [] };

const lado = (ordenes: { id: string; total: number }[], pagos = ordenes.length): LadoDelDia => ({
  ordenes,
  pagos
});

describe('cuando cuadra', () => {
  it('los mismos ids con los mismos montos cierran en cero', () => {
    const dos = [
      { id: A, total: 9900 },
      { id: B, total: 4500 }
    ];

    const r = comparar(DIA, lado(dos), lado(dos), limpio);

    expect(r.veredicto).toBe('cuadra');
    expect(r.faltanEnElServidor).toEqual([]);
    expect(r.faltanEnLocal).toEqual([]);
    expect(r.totalesDistintos).toEqual([]);
    expect(r.totales).toEqual({ local: 14400, servidor: 14400 });
  });

  it('un dia sin ninguna venta tambien cuadra', () => {
    // Un lunes cerrado es un dia legitimo, no un fallo de sincronizacion.
    expect(comparar(DIA, lado([]), lado([]), limpio).veredicto).toBe('cuadra');
  });
});

describe('cuando falta algo', () => {
  it('una venta que no llego al servidor se NOMBRA, no se cuenta', () => {
    // "la app dice exactamente cuáles órdenes faltan, por id, y ofrece
    // reenviarlas" (README 5.19). Un numero no se puede reenviar.
    const r = comparar(
      DIA,
      lado([
        { id: A, total: 9900 },
        { id: B, total: 4500 }
      ]),
      lado([{ id: A, total: 9900 }], 1),
      limpio
    );

    expect(r.veredicto).toBe('no-cuadra');
    expect(r.faltanEnElServidor).toEqual([B]);
  });

  it('y una que esta arriba y no bajo tambien', () => {
    const r = comparar(
      DIA,
      lado([{ id: A, total: 9900 }]),
      lado([
        { id: A, total: 9900 },
        { id: C, total: 1000 }
      ]),
      limpio
    );

    expect(r.veredicto).toBe('no-cuadra');
    expect(r.faltanEnLocal).toEqual([C]);
  });
});

describe('el fallo mas dificil de ver a ojo', () => {
  it('mismo id, distinto monto: se reporta aunque la cantidad coincida', () => {
    // Dos conjuntos del mismo tamano con distinta suma NO significa que falte
    // una venta: significa que un MONTO se guardo mal. Comparar solo cantidades
    // —o solo la suma— lo dejaria pasar.
    const r = comparar(
      DIA,
      lado([
        { id: A, total: 9900 },
        { id: B, total: 4500 }
      ]),
      lado([
        { id: A, total: 9900 },
        { id: B, total: 4400 }
      ]),
      limpio
    );

    expect(r.ordenes).toEqual({ local: 2, servidor: 2 });
    expect(r.faltanEnElServidor).toEqual([]);
    expect(r.veredicto).toBe('no-cuadra');
    expect(r.totalesDistintos).toEqual([{ id: B, local: 4500, servidor: 4400 }]);
  });

  it('y la suma queda dicha, para poder mirarla de un vistazo', () => {
    const r = comparar(
      DIA,
      lado([{ id: A, total: 9900 }]),
      lado([{ id: A, total: 4400 }]),
      limpio
    );

    expect(r.totales).toEqual({ local: 9900, servidor: 4400 });
  });

  it('faltan pagos aunque las ordenes cuadren', () => {
    // Una orden con pago dividido a la que le falto una mitad: el total de la
    // orden coincide y sin embargo falta un pago.
    const una = [{ id: A, total: 9900 }];

    const r = comparar(DIA, lado(una, 2), lado(una, 1), limpio);

    expect(r.veredicto).toBe('no-cuadra');
    expect(r.pagos).toEqual({ local: 2, servidor: 1 });
  });
});

describe('la cola no vacia no es una perdida', () => {
  it('con escrituras esperando, el veredicto es en-camino y no no-cuadra', () => {
    // Confundir "todavia no subio" con "se perdio" gasta la credibilidad del
    // aviso, y despues nadie lo mira.
    const r = comparar(
      DIA,
      lado([
        { id: A, total: 9900 },
        { id: B, total: 4500 }
      ]),
      lado([{ id: A, total: 9900 }], 1),
      { ...limpio, enLaCola: 3 }
    );

    expect(r.veredicto).toBe('en-camino');
    // Pero igual dice cual falta: es lo que hay que mirar si no baja sola.
    expect(r.faltanEnElServidor).toEqual([B]);
    expect(r.enLaCola).toBe(3);
  });

  it('con la cola llena y todo coincidiendo, tampoco es un visto', () => {
    // Coinciden HOY. Lo que esta en la cola puede ser de otro dia, o puede
    // fallar al subir. Un visto es una afirmacion, y esta no se puede sostener.
    const dos = [
      { id: A, total: 9900 },
      { id: B, total: 4500 }
    ];

    expect(comparar(DIA, lado(dos), lado(dos), { ...limpio, enLaCola: 1 }).veredicto).toBe(
      'en-camino'
    );
  });
});

describe('los otros dos renglones del README', () => {
  it('el buzon con algo adentro impide el visto', () => {
    // Un rechazo permanente es una venta que NO va a llegar sola.
    const una = [{ id: A, total: 9900 }];

    const r = comparar(DIA, lado(una), lado(una), { ...limpio, enElBuzon: 1 });

    expect(r.veredicto).toBe('no-cuadra');
    expect(r.enElBuzon).toBe(1);
  });

  it('las ordenes sin turno se nombran', () => {
    // README 5.6, regla 4: cuentan para las ventas del dia y no para ningun
    // arqueo. No son una perdida, pero el dueno tiene que verlas.
    const una = [{ id: A, total: 9900 }];

    const r = comparar(DIA, lado(una), lado(una), { ...limpio, sinTurno: [A] });

    expect(r.veredicto).toBe('no-cuadra');
    expect(r.sinTurno).toEqual([A]);
  });

  it('si un cierre esta frenando la cola, el informe lo dice', () => {
    // Sin esto, una cola frenada se ve como "hay 43 elementos pendientes" y
    // nadie sabe por que.
    const espera = { turnoId: C, faltan: [B], desde: '2026-09-01T23:00:00.000Z' };

    const r = comparar(DIA, lado([]), lado([]), { ...limpio, enLaCola: 1 }, espera);

    expect(r.cierreEsperando).toEqual(espera);
  });
});
