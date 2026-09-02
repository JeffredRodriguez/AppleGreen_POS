import { esperaEnElMostrador, minutosDeEspera, nextStatuses } from '@agk/core';
import type { OrdenDelTablero, OrderStatus } from '@agk/core';

/**
 * LAS CUENTAS DEL TABLERO.
 *
 * Todo lo que decide qué se ve y en qué orden vive aca y no adentro del
 * componente, por lo mismo de siempre: un error de estos no se ve como un
 * error, se ve como una orden que nadie preparó.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL ORDEN: PRIMERO POR ESTADO, DESPUES LA MÁS VIEJA.
 *
 * Por estado porque las tres columnas quieren cosas distintas de quien mira:
 * las pendientes hay que empezarlas, las que se están preparando hay que
 * terminarlas, y las listas ya no piden nada — esperan a alguien.
 *
 * Y dentro de cada una, la más vieja arriba. Al revés —la última primero, como
 * en cualquier lista— la orden que lleva veinte minutos esperando se va
 * hundiendo sola a medida que entran otras, que es exactamente la que no se
 * puede perder de vista.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Cuando una espera empieza a llamar la atención, y cuándo ya es tarde. */
export const MINUTOS_DE_AVISO = 10;
export const MINUTOS_TARDE = 20;

const PRIORIDAD: Record<string, number> = { pending: 0, preparing: 1, ready: 2, cancelled: 3 };

export interface Tablero {
  /** Lo que todavía pide algo: pendientes, en preparación y listas. */
  activas: OrdenDelTablero[];
  /** Las anuladas del día. Se ven, porque el rastro es el control (README 5.12). */
  anuladas: OrdenDelTablero[];
}

export function armarElTablero(ordenes: readonly OrdenDelTablero[]): Tablero {
  const activas = ordenes
    .filter((o) => o.estado !== 'cancelled')
    .sort(
      (a, b) =>
        (PRIORIDAD[a.estado] ?? 9) - (PRIORIDAD[b.estado] ?? 9) ||
        Date.parse(a.creadaEn) - Date.parse(b.creadaEn)
    );

  const anuladas = ordenes
    .filter((o) => o.estado === 'cancelled')
    .sort((a, b) => Date.parse(b.creadaEn) - Date.parse(a.creadaEn));

  return { activas, anuladas };
}

/**
 * Cómo se ve una espera. Solo cuentan las que están esperando ALGO: una orden
 * lista lleva media hora hecha y no pasa nada — está esperando a su dueño, no
 * a la cocina.
 */
export function tonoDeLaEspera(
  orden: OrdenDelTablero,
  ahora: number
): 'neutro' | 'aviso' | 'error' {
  if (!esperaEnElMostrador(orden)) return 'neutro';
  const minutos = minutosDeEspera(orden, ahora);
  if (minutos >= MINUTOS_TARDE) return 'error';
  if (minutos >= MINUTOS_DE_AVISO) return 'aviso';
  return 'neutro';
}

/**
 * Cuánto lleva, en palabras.
 *
 * Los segundos no se dicen: en un mostrador nadie decide nada con ellos, y un
 * número que cambia cada segundo hace que la pantalla parezca inquieta.
 */
export function haceCuanto(orden: OrdenDelTablero, ahora: number): string {
  const minutos = minutosDeEspera(orden, ahora);
  if (minutos < 1) return 'recién';
  if (minutos < 60) return `hace ${String(minutos)} min`;
  const horas = Math.floor(minutos / 60);
  return horas === 1 ? 'hace 1 hora' : `hace ${String(horas)} horas`;
}

/** Cómo se dice cada estado en el mostrador. */
export const COMO_SE_DICE: Record<string, string> = {
  pending: 'Pendiente',
  preparing: 'En preparación',
  ready: 'Lista',
  cancelled: 'Anulada',
  // Y cómo se lleva, que en el tablero decide qué se hace al terminarla.
  pickup: 'Para llevar',
  delivery: 'Entrega'
};

/**
 * EL SIGUIENTE PASO, si hay uno solo y no es anular.
 *
 * El tablero ofrece UN botón que avanza —"Empezar", "Marcar lista"— y anular
 * aparte. Sale de la tabla de transiciones de `@agk/core` en vez de escribirse
 * otra vez: dos copias de la misma tabla es cómo una orden anulada revive.
 */
export function siguientePaso(
  estado: OrderStatus
): { estado: OrderStatus; texto: string } | null {
  const avance = nextStatuses(estado).filter((s) => s !== 'cancelled');
  const proximo = avance[0];
  if (proximo === undefined || avance.length !== 1) return null;
  return {
    estado: proximo,
    texto: proximo === 'preparing' ? 'Empezar' : 'Marcar lista'
  };
}
