import { DENOMINACIONES, comoCierra, loQueDeberiaHaber } from '@agk/core';
import type { Colones, ComoCierra, Conteo, MovimientoDeCaja, TurnoDeCaja } from '@agk/core';

/**
 * LO QUE LA CAJA DECIDE, FUERA DE REACT (TESTING capa 3).
 *
 * La misma costura que `carrito.ts`: la pantalla dibuja, esto decide. Y por la
 * misma razon, dicha de nuevo porque acá pesa todavía más — un error acá no se
 * ve como un error, se ve como plata que falta. Quien cuenta el cajón a las
 * once de la noche no tiene con qué discutirle a un número.
 *
 * Nada de esto sabe de IPC, de la réplica ni de PowerSync.
 */

/* ==========================================================================
   CONTAR EL CAJON.
   ========================================================================== */

/**
 * Poner cuántas hay de una denominación.
 *
 * Una cantidad vacía o inválida vale CERO y no rompe el conteo: mientras
 * alguien cuenta, el campo pasa por el estado vacío en cada corrección, y un
 * `NaN` metido en la suma dejaría el total en blanco justo cuando se está
 * mirando.
 */
export function ponerCuantas(conteo: Conteo, valor: Colones, cuantas: number): Conteo {
  const limpia = Number.isFinite(cuantas) && cuantas > 0 ? Math.floor(cuantas) : 0;
  return { ...conteo, [valor]: limpia };
}

/** El conteo en blanco: todas las denominaciones en cero. */
export function conteoVacio(): Conteo {
  return Object.fromEntries(DENOMINACIONES.map((v) => [v, 0]));
}

/** Lo que hay que dibujar: una fila por denominación, de mayor a menor. */
export const RENGLONES_DEL_CONTEO: readonly Colones[] = DENOMINACIONES;

/* ==========================================================================
   EL TURNO EN CURSO.
   ========================================================================== */

export interface ResumenDelTurno {
  apertura: Colones;
  ventasEnEfectivo: Colones;
  movimientos: Colones;
  /**
   * Lo que debería haber AHORA, calculado con lo que esta PC sabe. El que
   * queda escrito lo calcula `close_shift` con las órdenes que llegaron al
   * servidor (README 5.6); mientras el turno vive, este es el único que existe.
   */
  esperado: Colones;
}

export function resumenDelTurno(
  turno: TurnoDeCaja,
  ventasEnEfectivo: Colones,
  movimientos: readonly MovimientoDeCaja[]
): ResumenDelTurno {
  const total = movimientos.reduce((suma, m) => suma + m.monto, 0);
  return {
    apertura: turno.apertura,
    ventasEnEfectivo,
    movimientos: total,
    esperado: loQueDeberiaHaber(turno.apertura, ventasEnEfectivo, total)
  };
}

/**
 * EL ARQUEO MIENTRAS SE CUENTA.
 *
 * `null` en la diferencia mientras no se contó nada: cero contado sobre
 * ¢187 400 esperados no es "faltan ¢187 400", es "todavía no empezó". Mostrar
 * la falta desde el primer renglón convierte el contador en una alarma roja
 * que se apaga sola, y a la tercera vez nadie la mira.
 */
export interface Arqueo {
  contado: Colones;
  esperado: Colones;
  diferencia: Colones | null;
  como: ComoCierra | null;
}

export function arqueo(contado: Colones, esperado: Colones, empezo: boolean): Arqueo {
  if (!empezo) return { contado, esperado, diferencia: null, como: null };
  const diferencia = contado - esperado;
  return { contado, esperado, diferencia, como: comoCierra(diferencia) };
}

/** Si ya se contó algo: cualquier denominación con al menos una. */
export function yaSeConto(conteo: Conteo): boolean {
  return DENOMINACIONES.some((v) => (conteo[v] ?? 0) > 0);
}

/* ==========================================================================
   MOVER PLATA.
   ========================================================================== */

/** Los dos que se anotan a mano. `payout` lo escribe la anulación (README 5.12). */
export const MOVIMIENTOS_A_MANO: readonly { valor: 'add' | 'drop'; texto: string }[] = [
  { valor: 'add', texto: 'Entra plata' },
  { valor: 'drop', texto: 'Sale plata' }
];

/**
 * LOS MOTIVOS DE SIEMPRE, como botones.
 *
 * No es una lista cerrada —el motivo es texto libre en la base, y "pagué el
 * agua" es un motivo real que ninguna lista iba a tener—. Son los cuatro que
 * se repiten todas las semanas, para que la mayoría de los movimientos se
 * anoten sin teclear: un retiro a la bóveda escrito de cuatro formas distintas
 * es un retiro que el reporte no puede sumar.
 */
export const MOTIVOS_DE_SIEMPRE: Readonly<Record<'add' | 'drop', readonly string[]>> = {
  add: ['Fondo adicional', 'Cambio para vuelto'],
  drop: ['Retiro a la bóveda', 'Pago a proveedor', 'Compra de insumos']
};

/** Cómo se dice un movimiento ya anotado. */
export function comoSeLee(m: MovimientoDeCaja): string {
  if (m.tipo === 'payout') return 'Devolución';
  return m.tipo === 'add' ? 'Entró' : 'Salió';
}

/**
 * UNA DEVOLUCION NO SE PUEDE BORRAR NI EDITAR, y tampoco se anota a mano: la
 * escribe la anulación de una orden cobrada en efectivo, atada a su orden. Se
 * marca aparte en la lista porque leer "Salió ¢2 400 · Devolución por anular la
 * orden" junto a un retiro a la bóveda mezcla dos cosas que el dueño revisa por
 * motivos distintos.
 */
export const esDeUnaAnulacion = (m: MovimientoDeCaja): boolean => m.tipo === 'payout';
