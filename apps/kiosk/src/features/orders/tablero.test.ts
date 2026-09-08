import { describe, expect, it } from 'vitest';
import { ORDER_STATUSES, ORDER_TYPES, canTransition, nextStatuses } from '@agk/core';
import type { OrdenDelTablero } from '@agk/core';
import {
  COMO_SE_DICE,
  MINUTOS_DE_AVISO,
  MINUTOS_TARDE,
  armarElTablero,
  cuantasEnCurso,
  cuentaCobrada,
  faltanPorEntregar,
  haceCuanto,
  rondasDeLaCuenta,
  siguientePaso,
  sinPagar,
  tonoDeLaEspera,
  vieneDeUnaCuenta
} from './tablero.js';

/**
 * EL TABLERO (TESTING capa 3).
 *
 * Un error acá no se ve como un error: se ve como una orden que nadie preparó
 * porque se fue hundiendo en la lista.
 */

const AHORA = Date.parse('2026-09-02T18:00:00.000Z');
const haceMinutos = (m: number): string => new Date(AHORA - m * 60_000).toISOString();

const orden = (cambios: Partial<OrdenDelTablero> = {}): OrdenDelTablero => {
  const id = cambios.id ?? '01930000-1111-7000-8000-000000000001';
  return {
    id,
    numero: 'K1-001',
    tipo: 'dine_in',
    estado: 'pending',
    cliente: null,
    total: 4950,
    creadaEn: haceMinutos(1),
    motivoDeAnulacion: null,
    // Suelta y pagada entera, que es la orden normal: su cuenta es ella misma.
    cuenta: id,
    pagado: cambios.total ?? 4950,
    ...cambios
  };
};

/** Las órdenes de una columna, por número, para poder leer el `expect`. */
const enLaColumna = (columnas: ReturnType<typeof armarElTablero>, estado: string): string[] =>
  columnas.find((c) => c.estado === estado)?.ordenes.map((o) => o.numero) ?? [];

describe('el orden del tablero', () => {
  /**
   * LAS CINCO SIEMPRE, aunque estén vacías. Una columna que aparece cuando
   * llega su primera orden mueve las otras cuatro de lugar en medio del
   * servicio, y el tablero se aprende con el ojo, no leyendo los títulos.
   */
  it('son cinco columnas, en el orden en que pasan las cosas', () => {
    expect(armarElTablero([]).map((c) => c.estado)).toEqual([
      'pending',
      'preparing',
      'ready',
      'delivered',
      'cancelled'
    ]);
  });

  /** Las dos que solo acumulan nacen cerradas; las tres que piden algo, no. */
  it('entregadas y anuladas nacen guardadas, las otras tres no', () => {
    const guardadas = armarElTablero([])
      .filter((c) => c.guardada)
      .map((c) => c.estado);
    expect(guardadas).toEqual(['delivered', 'cancelled']);
  });

  it('cada orden cae en la columna de su estado', () => {
    const columnas = armarElTablero([
      orden({ id: 'a', numero: '1', estado: 'pending' }),
      orden({ id: 'b', numero: '2', estado: 'preparing' }),
      orden({ id: 'c', numero: '3', estado: 'ready' }),
      orden({ id: 'd', numero: '4', estado: 'delivered' }),
      orden({ id: 'e', numero: '5', estado: 'cancelled' })
    ]);

    expect(enLaColumna(columnas, 'pending')).toEqual(['1']);
    expect(enLaColumna(columnas, 'preparing')).toEqual(['2']);
    expect(enLaColumna(columnas, 'ready')).toEqual(['3']);
    expect(enLaColumna(columnas, 'delivered')).toEqual(['4']);
    expect(enLaColumna(columnas, 'cancelled')).toEqual(['5']);
  });

  /**
   * Al revés —la última primero, como en cualquier lista— la orden que lleva
   * veinte minutos esperando se hunde sola a medida que entran otras.
   */
  it('en lo que se esta trabajando, la mas vieja va arriba', () => {
    const columnas = armarElTablero([
      orden({ id: 'a', numero: '3', creadaEn: haceMinutos(1) }),
      orden({ id: 'b', numero: '1', creadaEn: haceMinutos(20) }),
      orden({ id: 'c', numero: '2', creadaEn: haceMinutos(10) })
    ]);

    expect(enLaColumna(columnas, 'pending')).toEqual(['1', '2', '3']);
  });

  /**
   * Y AL REVÉS EN LO QUE YA SE RESOLVIÓ. Ahí nadie busca la más vieja: se abre
   * la columna para ver qué acaba de pasar.
   */
  it('en lo entregado y lo anulado, lo ultimo va arriba', () => {
    const columnas = armarElTablero([
      orden({ id: 'a', numero: 'vieja', estado: 'delivered', creadaEn: haceMinutos(40) }),
      orden({ id: 'b', numero: 'nueva', estado: 'delivered', creadaEn: haceMinutos(2) }),
      orden({ id: 'c', numero: 'anulada-vieja', estado: 'cancelled', creadaEn: haceMinutos(40) }),
      orden({ id: 'd', numero: 'anulada-nueva', estado: 'cancelled', creadaEn: haceMinutos(2) })
    ]);

    expect(enLaColumna(columnas, 'delivered')).toEqual(['nueva', 'vieja']);
    expect(enLaColumna(columnas, 'cancelled')).toEqual(['anulada-nueva', 'anulada-vieja']);
  });

  /** El rastro es el control (README 5.12): las anuladas se ven, con su motivo. */
  it('la anulada conserva su motivo', () => {
    const columnas = armarElTablero([
      orden({ id: 'a', estado: 'cancelled', motivoDeAnulacion: 'se cayó' })
    ]);
    expect(columnas.at(-1)?.ordenes[0]?.motivoDeAnulacion).toBe('se cayó');
  });

  it('un tablero vacio da cinco columnas vacias, no ninguna', () => {
    const columnas = armarElTablero([]);
    expect(columnas).toHaveLength(5);
    for (const columna of columnas) expect(columna.ordenes).toEqual([]);
  });
});

describe('la espera', () => {
  it('cambia de tono cuando se vuelve un problema', () => {
    expect(tonoDeLaEspera(orden({ creadaEn: haceMinutos(2) }), AHORA)).toBe('neutro');
    expect(tonoDeLaEspera(orden({ creadaEn: haceMinutos(MINUTOS_DE_AVISO) }), AHORA)).toBe('aviso');
    expect(tonoDeLaEspera(orden({ creadaEn: haceMinutos(MINUTOS_TARDE) }), AHORA)).toBe('error');
  });

  /**
   * Una orden LISTA puede llevar media hora hecha y no pasa nada: está
   * esperando a su dueño, no a la cocina. Pintarla de rojo sería una alarma
   * que nadie puede apagar.
   */
  it('una orden lista no se pone en rojo por vieja', () => {
    expect(tonoDeLaEspera(orden({ estado: 'ready', creadaEn: haceMinutos(90) }), AHORA)).toBe(
      'neutro'
    );
  });

  it('se dice en minutos, y en horas cuando pasa de una', () => {
    expect(haceCuanto(orden({ creadaEn: haceMinutos(0) }), AHORA)).toBe('recién');
    expect(haceCuanto(orden({ creadaEn: haceMinutos(12) }), AHORA)).toBe('hace 12 min');
    expect(haceCuanto(orden({ creadaEn: haceMinutos(60) }), AHORA)).toBe('hace 1 hora');
    expect(haceCuanto(orden({ creadaEn: haceMinutos(150) }), AHORA)).toBe('hace 2 horas');
  });
});

describe('el siguiente paso', () => {
  /**
   * SALE DE LA TABLA DE TRANSICIONES DE `@agk/core`, no de una copia: dos
   * copias de la misma tabla es cómo una orden anulada revive (README 5.20).
   */
  it('cada estado ofrece un verbo, no el nombre tecnico del siguiente', () => {
    expect(siguientePaso('pending')).toEqual({ estado: 'preparing', texto: 'Empezar' });
    expect(siguientePaso('preparing')).toEqual({ estado: 'ready', texto: 'Marcar lista' });
    expect(siguientePaso('ready')).toEqual({ estado: 'delivered', texto: 'Entregar' });
  });

  /**
   * ENTREGADA ES EL FINAL DEL CAMINO BUENO. Lo único que le queda es anularse,
   * y eso no es un avance: pide motivo y devuelve la plata.
   */
  it('una entregada y una anulada no avanzan a ningun lado', () => {
    expect(siguientePaso('delivered')).toBe(null);
    expect(siguientePaso('cancelled')).toBe(null);
  });

  /**
   * EL CAMINO NORMAL ES UN SUBCONJUNTO DE LA TABLA, no una copia.
   *
   * Desde que los cuatro estados vivos se mueven libremente,
   * `nextStatuses('pending')` devuelve cuatro destinos y el botón no puede
   * ofrecer cuatro — así que el camino se escribe aparte. Lo que impide que se
   * convierta en una segunda tabla que se desincroniza es esto: cada paso que
   * el botón ofrece tiene que ser uno que `canTransition` permita.
   */
  it('el paso que ofrece el boton es uno que la tabla permite', () => {
    for (const estado of ORDER_STATUSES) {
      const paso = siguientePaso(estado);
      if (paso === null) continue;
      expect(canTransition(estado, paso.estado, 'employee')).toBe(true);
    }
  });

  /**
   * Y NINGÚN AVANCE DE LA TABLA SE QUEDA SIN BOTÓN.
   *
   * Es la trampa de agregar un estado: la tabla de transiciones de `@agk/core`
   * lo acepta, pero el verbo vive acá. Sin este `expect`, el estado nuevo queda
   * accesible por arrastre y no por botón —o peor, con un botón que dice
   * `delivered` en inglés— y nadie se entera hasta que alguien lo lee.
   *
   * Se recorre la TABLA, no los textos: preguntarle al mapa si el mapa está
   * completo no prueba nada.
   */
  it('todo avance que la tabla permite tiene su boton, con verbo', () => {
    for (const estado of ORDER_STATUSES) {
      const avance = nextStatuses(estado).filter((s) => s !== 'cancelled');
      if (avance.length !== 1) continue;
      const paso = siguientePaso(estado);
      expect(paso).not.toBe(null);
      expect(paso?.estado).toBe(avance[0]);
      expect(paso?.texto).not.toBe(paso?.estado);
    }
  });
});

/**
 * TODO LO QUE LA FILA PUEDE DECIR, EN ESPAÑOL.
 *
 * `COMO_SE_DICE` es un `Record<string, string>` con `?? orden.estado` de
 * respaldo: si falta una clave, la pantalla no se rompe — escribe `pickup` en
 * el tablero y nadie se entera hasta que alguien lo lee. Por eso la lista se
 * compara contra el vocabulario, que es de donde salen los valores.
 */
describe('COMO_SE_DICE', () => {
  it('cubre todos los estados y todos los tipos de orden', () => {
    for (const estado of ORDER_STATUSES) expect(COMO_SE_DICE[estado]).toBeDefined();
    for (const tipo of ORDER_TYPES) {
      // `dine_in` no se dibuja: es el caso normal, y decirlo en cada fila lo
      // convierte en ruido. Los demás sí, así que tienen que tener nombre.
      if (tipo !== 'dine_in') expect(COMO_SE_DICE[tipo]).toBeDefined();
    }
  });
});

/**
 * LAS ÓRDENES DE UNA MISMA CUENTA (TESTING capa 3).
 *
 * El caso que esto existe para agarrar pasó de verdad: una cuenta de cuatro
 * rondas, se entregó una, se cobró la cuenta entera, y las otras tres se
 * quedaron en Pendiente sin nada que las distinguiera de las que todavía no se
 * cobraron. El cliente pagó, se fue, y su comida seguía en el tablero.
 */
describe('las ordenes de una cuenta', () => {
  const CUENTA = '01930000-2222-7000-8000-000000000001';

  /** Tres rondas de la misma cuenta, con estados y pagos a elegir. */
  const ronda = (id: string, cambios: Partial<OrdenDelTablero> = {}): OrdenDelTablero =>
    orden({ id, cuenta: CUENTA, total: 1000, pagado: 0, ...cambios });

  it('junta las rondas por su cuenta, y una orden suelta es una cuenta de una', () => {
    const suelta = orden({ id: 'sola' });
    const ordenes = [ronda('a'), ronda('b'), suelta];

    expect(rondasDeLaCuenta(ordenes, CUENTA)).toHaveLength(2);
    expect(rondasDeLaCuenta(ordenes, suelta.cuenta)).toHaveLength(1);
  });

  /**
   * CON UNA SOLA RONDA NO SE MARCA NADA. Poner la palabra "cuenta" en todas las
   * tarjetas del tablero sería una etiqueta que no distingue a ninguna — que es
   * lo mismo que no ponerla, con el lugar gastado.
   */
  it('solo se marca la que viaja con otras', () => {
    const suelta = orden({ id: 'sola' });
    const ordenes = [ronda('a'), ronda('b'), suelta];

    expect(vieneDeUnaCuenta(ordenes, ordenes[0] as OrdenDelTablero)).toBe(true);
    expect(vieneDeUnaCuenta(ordenes, suelta)).toBe(false);
  });

  it('lo que falta entregar no cuenta lo entregado ni lo anulado', () => {
    const ordenes = [
      ronda('a', { estado: 'pending' }),
      ronda('b', { estado: 'ready' }),
      ronda('c', { estado: 'delivered' }),
      ronda('d', { estado: 'cancelled' })
    ];

    expect(faltanPorEntregar(ordenes, CUENTA).map((o) => o.id)).toEqual(['a', 'b']);
  });

  /**
   * SE MIRA RONDA POR RONDA, NO LA SUMA. `settle_order` cobra UNA orden exacta,
   * así que una cuenta a medio cobrar tiene rondas saldadas y rondas en cero —
   * y la suma de las dos puede dar el total sin que sea cierto de ninguna.
   */
  it('una cuenta a medio cobrar no esta cobrada, aunque la suma de', () => {
    const aMedias = [
      ronda('a', { total: 1000, pagado: 2000 }),
      ronda('b', { total: 1000, pagado: 0 })
    ];
    expect(cuentaCobrada(aMedias, CUENTA)).toBe(false);

    const enteras = [
      ronda('a', { total: 1000, pagado: 1000 }),
      ronda('b', { total: 1000, pagado: 1000 })
    ];
    expect(cuentaCobrada(enteras, CUENTA)).toBe(true);
  });

  /** Una ronda anulada no se cobra: no puede impedir que la cuenta cuente como saldada. */
  it('una ronda anulada no deja la cuenta sin cobrar para siempre', () => {
    const ordenes = [
      ronda('a', { total: 1000, pagado: 1000 }),
      ronda('b', { total: 1000, pagado: 0, estado: 'cancelled' })
    ];
    expect(cuentaCobrada(ordenes, CUENTA)).toBe(true);
  });

  /** Y una cuenta sin ninguna ronda viva no esta "cobrada": no hay nada que cobrar. */
  it('todas anuladas no es una cuenta cobrada', () => {
    const ordenes = [ronda('a', { estado: 'cancelled' }), ronda('b', { estado: 'cancelled' })];
    expect(cuentaCobrada(ordenes, CUENTA)).toBe(false);
  });
});

/**
 * LO QUE DICE EL ENCABEZADO (TESTING capa 3).
 *
 * Es el numero que se mira desde lejos para saber cuanto falta. Si cuenta de
 * mas, alguien busca en la cocina una orden que ya salio; si cuenta de menos,
 * el tablero dice que no hay nada que hacer mientras hay.
 */
describe('cuantas estan en curso', () => {
  it('son las tres que piden algo: ni entregadas ni anuladas', () => {
    const ordenes = [
      orden({ id: 'a', estado: 'pending' }),
      orden({ id: 'b', estado: 'preparing' }),
      orden({ id: 'c', estado: 'ready' }),
      orden({ id: 'd', estado: 'delivered' }),
      orden({ id: 'e', estado: 'cancelled' })
    ];

    expect(cuantasEnCurso(ordenes)).toBe(3);
  });

  it('sin ordenes es cero', () => {
    expect(cuantasEnCurso([])).toBe(0);
  });
});

/**
 * LA QUE TODAVIA NO SE COBRO (TESTING capa 3).
 *
 * Una orden normal nace pagada; la que no, es de una cuenta abierta. Sin la
 * etiqueta las dos se ven igual en el tablero, y entregar la segunda es soltar
 * la comida con la plata afuera.
 */
describe('lo que falta cobrar de una orden', () => {
  it('la orden normal nace pagada y no se marca', () => {
    expect(sinPagar(orden({ total: 4950 }))).toBe(false);
  });

  it('la ronda de una cuenta abierta se marca', () => {
    expect(sinPagar(orden({ total: 8400, pagado: 0 }))).toBe(true);
  });

  /** A medio cobrar sigue debiendo: lo que importa es que falte, no cuanto. */
  it('cobrada a medias sigue sin pagar', () => {
    expect(sinPagar(orden({ total: 8400, pagado: 8399 }))).toBe(true);
  });

  /**
   * Y UNA ANULADA NO DEBE NADA. No se cobra ni se entrega (README 5.12), asi
   * que marcarla seria mandar a alguien a cobrar una orden que no existe.
   */
  it('una anulada no debe nada', () => {
    expect(sinPagar(orden({ estado: 'cancelled', total: 1500, pagado: 0 }))).toBe(false);
  });
});
