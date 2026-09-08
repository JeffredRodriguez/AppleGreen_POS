import { canTransition, esperaEnElMostrador, minutosDeEspera } from '@agk/core';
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
 * solo acumulan —entregadas y anuladas— **nacen cerradas y comparten una sola
 * franja**, una encima de la otra. El tablero son cuatro huecos de ancho: tres
 * para lo que pide algo y el cuarto para las dos que no.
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
 * Es el orden del camino normal —el que recorre una orden cuando todo va
 * bien—, no el de la tabla de transiciones, que desde F6 deja moverse entre
 * los cuatro estados vivos en cualquier dirección. Anular va al final porque
 * es lo único de lo que no se vuelve.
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
 * CUÁNTAS PIDEN ALGO TODAVÍA: las tres columnas de trabajo, sin las dos que
 * solo acumulan. Es el número del encabezado, el que contesta «¿cuánto falta
 * por hacer?» sin leer el tablero.
 *
 * Sale de `armarElTablero` y no de un filtro propio para que «en curso» esté
 * definido una sola vez: el día que una columna cambie de lado, este número
 * cambia con ella en vez de quedarse contando lo de antes.
 */
export function cuantasEnCurso(ordenes: readonly OrdenDelTablero[]): number {
  return armarElTablero(ordenes)
    .filter((c) => !c.guardada)
    .reduce((suma, c) => suma + c.ordenes.length, 0);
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
 * EL CAMINO NORMAL, que es el único que tiene botón.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * NO ES UNA SEGUNDA COPIA DE LA TABLA DE TRANSICIONES.
 *
 * Desde que los cuatro estados vivos se mueven libremente entre sí,
 * `nextStatuses('pending')` devuelve cuatro destinos — y un botón no puede
 * ofrecer cuatro. Lo que hace falta es otra cosa: cuál es el paso que sigue
 * cuando todo va bien, que es el 90 % de los movimientos.
 *
 * Eso es un SUBCONJUNTO de la tabla, no una copia, y se comprueba: cada paso de
 * acá pasa por `canTransition` antes de ofrecerse. El día que la tabla deje de
 * permitir uno, el botón desaparece en vez de ofrecer algo que el servidor va a
 * rechazar. Lo fija un test.
 *
 * Lo demás —volver atrás, saltarse un paso— se hace arrastrando. Es la
 * corrección, y una corrección no necesita un botón en cada tarjeta.
 * ────────────────────────────────────────────────────────────────────────────
 */
const EL_CAMINO: readonly { desde: OrderStatus; hasta: OrderStatus; texto: string }[] = [
  { desde: 'pending', hasta: 'preparing', texto: 'Empezar' },
  { desde: 'preparing', hasta: 'ready', texto: 'Marcar lista' },
  { desde: 'ready', hasta: 'delivered', texto: 'Entregar' }
];

export function siguientePaso(
  estado: OrderStatus
): { estado: OrderStatus; texto: string } | null {
  const paso = EL_CAMINO.find((p) => p.desde === estado);
  if (paso === undefined) return null;
  // La tabla sigue mandando. Ver arriba.
  if (!canTransition(estado, paso.hasta, 'employee')) return null;
  return { estado: paso.hasta, texto: paso.texto };
}

/* ==========================================================================
   LAS ÓRDENES DE UNA MISMA CUENTA.

   Una cuenta son varias órdenes (README 5.24), y en el tablero caen repartidas
   entre las columnas como cualquier otra. Eso está bien mientras se preparan
   —cada ronda se cocina por su cuenta— y se vuelve un problema en un momento
   exacto: cuando la cuenta se cobra.

   Ahí quedan órdenes ya pagadas esperando en Pendiente, sin nada que las
   distinga de las que todavía no se cobraron. Es la fila que se olvida: el
   cliente pagó, se fue, y su comida sigue en el tablero.
   ========================================================================== */

/**
 * LO QUE TODAVÍA NO SE COBRÓ.
 *
 * Una orden normal NACE PAGADA: se cobra en el mostrador y recién ahí se
 * escribe (README 5.1). La que no está pagada es de una cuenta abierta —el
 * cliente come y paga al irse (README 5.24)—, y en el tablero se ve exactamente
 * igual que todas las demás.
 *
 * Esa es la diferencia que hay que poder ver de lejos, y no es de adorno:
 * entregar una orden pagada es terminarla; entregar una sin pagar es soltar la
 * comida con la plata todavía afuera, y alguien tiene que ir a cobrarla antes
 * de que el cliente se levante.
 *
 * Una anulada no debe nada: no se cobra ni se entrega (README 5.12).
 */
export function sinPagar(orden: OrdenDelTablero): boolean {
  return orden.estado !== 'cancelled' && orden.pagado < orden.total;
}

/** Las rondas de esa cuenta. Una orden suelta es una cuenta de una ronda. */
export function rondasDeLaCuenta(
  ordenes: readonly OrdenDelTablero[],
  cuenta: string
): OrdenDelTablero[] {
  return ordenes.filter((o) => o.cuenta === cuenta);
}

/**
 * Si esta orden viaja con otras. Con una sola ronda no hay nada que agrupar, y
 * marcar todas las tarjetas del tablero con la palabra "cuenta" sería una
 * etiqueta que no distingue nada.
 */
export function vieneDeUnaCuenta(
  ordenes: readonly OrdenDelTablero[],
  orden: OrdenDelTablero
): boolean {
  return rondasDeLaCuenta(ordenes, orden.cuenta).length > 1;
}

/**
 * LO QUE SE COBRÓ Y TODAVÍA NO SALIÓ.
 *
 * Una ronda anulada no cuenta —no se cobra ni se entrega— y una entregada
 * tampoco. Quedan las que alguien está esperando.
 */
export function faltanPorEntregar(
  ordenes: readonly OrdenDelTablero[],
  cuenta: string
): OrdenDelTablero[] {
  return rondasDeLaCuenta(ordenes, cuenta).filter(
    (o) => o.estado !== 'delivered' && o.estado !== 'cancelled'
  );
}

/**
 * Si ya no le falta plata a ninguna ronda.
 *
 * Se mira ronda por ronda y no sobre la suma: `settle_order` cobra UNA orden
 * exacta, así que una cuenta a medio cobrar tiene rondas saldadas y rondas en
 * cero, y la suma de las dos podría dar el total sin que eso sea cierto de
 * ninguna.
 */
export function cuentaCobrada(ordenes: readonly OrdenDelTablero[], cuenta: string): boolean {
  const rondas = rondasDeLaCuenta(ordenes, cuenta).filter((o) => o.estado !== 'cancelled');
  return rondas.length > 0 && rondas.every((o) => o.pagado >= o.total);
}
