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
 * AHORA SÍ ES UN KANBAN, Y LO QUE CAMBIÓ NO FUE LA OPINIÓN.
 *
 * Este archivo decía que una sola lista mostraba lo mismo que tres columnas y
 * se leía de reojo, y el argumento era concreto: con treinta órdenes en el día,
 * tres columnas dejan dos casi vacías y una llena, y cada una queda del ancho
 * de un dedo.
 *
 * Lo que lo resuelve son las dos cosas que trae esta versión y la anterior no
 * tenía. Las columnas **hacen scroll por dentro**, así que una columna llena no
 * estira el tablero ni empuja a las demás fuera de la pantalla; y las dos que
 * solo acumulan —entregadas y anuladas— **nacen cerradas**, ocupando un renglón
 * cada una. Lo que queda a la vista son las tres que piden algo, con el ancho
 * repartido entre tres y no entre cinco.
 *
 * O sea que el kanban no reemplaza a la lista por ser más bonito: reemplaza a
 * la lista porque ahora resuelve lo que la lista resolvía.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * EL ORDEN DENTRO DE CADA COLUMNA NO ES EL MISMO PARA TODAS, y es a propósito.
 *
 * En lo que se está trabajando —pendientes, en preparación, listas— la MÁS
 * VIEJA va arriba. Al revés, la orden que lleva veinte minutos esperando se
 * hunde sola a medida que entran otras, que es exactamente la que no se puede
 * perder de vista.
 *
 * En lo que ya se resolvió —entregadas, anuladas— es al revés: la ÚLTIMA
 * arriba. Ahí nadie busca la más vieja; se abre la columna para ver qué acaba
 * de pasar, o para encontrar algo de hace un rato.
 */

/** Cuando una espera empieza a llamar la atención, y cuándo ya es tarde. */
export const MINUTOS_DE_AVISO = 10;
export const MINUTOS_TARDE = 20;

export interface Columna {
  estado: OrderStatus;
  titulo: string;
  /**
   * Nace cerrada. Son las dos columnas que solo ACUMULAN: a media tarde tienen
   * cuarenta tarjetas que ya no piden nada, y abiertas se llevarían dos quintos
   * del ancho para tapar las tres que sí. Cerrada muestra el número, que es lo
   * único que se mira de esas dos sin ir a buscar algo puntual.
   */
  guardada: boolean;
  ordenes: OrdenDelTablero[];
}

/**
 * LAS CINCO COLUMNAS, EN EL ORDEN EN QUE PASAN LAS COSAS.
 *
 * Es el mismo orden de la tabla de transiciones del README 5.20, y no es
 * casualidad: una tarjeta se mueve siempre hacia la derecha salvo cuando se
 * anula, que es el único salto y por eso la anulada va al final.
 */
const ORDEN_DE_LAS_COLUMNAS = [
  { estado: 'pending', titulo: 'Pendiente', guardada: false },
  { estado: 'preparing', titulo: 'En preparación', guardada: false },
  { estado: 'ready', titulo: 'Lista', guardada: false },
  { estado: 'delivered', titulo: 'Entregada', guardada: true },
  { estado: 'cancelled', titulo: 'Anulada', guardada: true }
] as const satisfies readonly { estado: OrderStatus; titulo: string; guardada: boolean }[];

/** Las que se trabajan van de la más vieja a la más nueva; las resueltas al revés. */
const laMasVieja = (a: OrdenDelTablero, b: OrdenDelTablero): number =>
  Date.parse(a.creadaEn) - Date.parse(b.creadaEn);

export function armarElTablero(ordenes: readonly OrdenDelTablero[]): Columna[] {
  return ORDEN_DE_LAS_COLUMNAS.map((columna) => ({
    ...columna,
    ordenes: ordenes
      .filter((o) => o.estado === columna.estado)
      .sort(columna.guardada ? (a, b) => laMasVieja(b, a) : laMasVieja)
  }));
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
  delivered: 'Entregada',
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
const TEXTO_DEL_PASO: Record<string, string> = {
  preparing: 'Empezar',
  ready: 'Marcar lista',
  delivered: 'Entregar'
};

export function siguientePaso(
  estado: OrderStatus
): { estado: OrderStatus; texto: string } | null {
  const avance = nextStatuses(estado).filter((s) => s !== 'cancelled');
  const proximo = avance[0];
  if (proximo === undefined || avance.length !== 1) return null;
  const texto = TEXTO_DEL_PASO[proximo];
  // Un destino sin verbo no se ofrece. Un botón que dice el nombre técnico del
  // estado es peor que no tener botón: nadie sabe qué va a pasar al tocarlo.
  if (texto === undefined) return null;
  return { estado: proximo, texto };
}
