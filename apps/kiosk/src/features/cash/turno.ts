import {
  DENOMINACIONES,
  comoCierra,
  desgloseDelConteo,
  loQueDeberiaHaber,
  totalDelConteo
} from '@agk/core';
import type {
  Colones,
  ComoCierra,
  Conteo,
  Denominacion,
  MovimientoDeCaja,
  TurnoDeCaja
} from '@agk/core';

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
   LAS DOS FORMAS DE DECIR CUANTA PLATA HAY.

   ────────────────────────────────────────────────────────────────────────────
   POR QUE HAY UNA SEGUNDA, SI CONTAR ES MEJOR.

   Contar por denominacion es lo unico que despues permite revisar DONDE estuvo
   la diferencia: "anote seis de mil y habia cinco" es una conversacion que
   necesita los renglones, y "faltan ¢1 000" no lleva a ninguna parte.

   Pero hay noches en que el cajon ya se conto en la mano, con la plata sobre la
   mesa, y volver a repartir el total en nueve casillas es hacer dos veces el
   mismo trabajo. Sin una salida, la salida se inventa: se teclean unos billetes
   cualquiera hasta que el total de, y eso es un desglose FALSO — peor que no
   tener ninguno, porque miente con la forma de un dato bueno.

   Asi que se ofrecen las dos, contar primero. El contrato acepta un desglose
   vacio y sigue rechazando uno que no cuadre; ver `openShiftPayloadSchema`.
   ────────────────────────────────────────────────────────────────────────────
   ========================================================================== */

export type ModoDeConteo = 'contando' | 'monto';

export const MODOS_DE_CONTEO: readonly { valor: ModoDeConteo; texto: string }[] = [
  { valor: 'contando', texto: 'Contar el cajón' },
  { valor: 'monto', texto: 'Escribir el monto' }
];

/**
 * LO QUE LA PANTALLA TIENE EN LA MANO mientras alguien cuenta.
 *
 * Los dos modos guardan su respuesta POR SEPARADO y cambiar de pestaña no
 * copia nada. Copiar el total a la casilla del monto crearia la ilusion de que
 * los dos numeros son el mismo: se escribe 50 000, se vuelve a contar para
 * comprobar, sale 48 000 — y ahi hay dos respuestas y ninguna regla que diga
 * cual gana. Vale la que este a la vista cuando se toca el boton, y el boton
 * dice ese numero.
 */
export interface ElConteo {
  modo: ModoDeConteo;
  conteo: Conteo;
  /** Lo tecleado, tal cual: `''` es "todavía no dijo nada" y `'0'` es cero. */
  escrito: string;
}

export const conteoEnBlanco = (): ElConteo => ({
  modo: 'contando',
  conteo: conteoVacio(),
  escrito: ''
});

/** El monto y el desglose que se van a guardar, segun el modo que este puesto. */
export function loContado(c: ElConteo): { monto: Colones; desglose: Denominacion[] } {
  if (c.modo === 'monto') {
    const digitos = c.escrito.replace(/\D/g, '');
    // Vacio vale cero para PODER MOSTRARLO —el boton dice "¢0"— pero no para
    // poder guardarlo: eso lo decide `yaDijoAlgo`, que es otra pregunta.
    return { monto: digitos === '' ? 0 : Number(digitos), desglose: [] };
  }
  return { monto: totalDelConteo(c.conteo), desglose: desgloseDelConteo(c.conteo) };
}

/**
 * SI YA CONTESTO, que no es lo mismo que "si el monto es mayor que cero".
 *
 * Un cajon que abre con ¢0 existe —no hay fondo para vuelto— y es una respuesta
 * legitima. Lo que no se puede guardar es el silencio: cero porque nadie toco
 * nada todavia. En el modo de contar, contestar es haber puesto alguna
 * cantidad; en el del monto, es haber escrito algo, aunque ese algo sea un cero.
 */
export function yaDijoAlgo(c: ElConteo): boolean {
  return c.modo === 'monto' ? c.escrito.trim() !== '' : yaSeConto(c.conteo);
}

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

/**
 * CUANTO DURO UN TURNO, en palabras.
 *
 * Es el dato que contesta "¿esto fue un dia entero o alguien abrio y cerro a
 * los diez minutos?", y son dos instantes que ya estan en la fila: nadie
 * deberia tener que restarlos de cabeza mirando dos horas en pantalla.
 *
 * Devuelve `null` cuando no se puede saber —un turno abierto, una fecha
 * ilegible— y no un "0 min", que se leeria como un turno que no duro nada.
 */
export function cuantoDuro(desde: string, hasta: string | null): string | null {
  if (hasta === null) return null;
  const a = new Date(desde).getTime();
  const b = new Date(hasta).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;

  const minutos = Math.round((b - a) / 60000);
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${String(resto)} min`;
  if (resto === 0) return `${String(horas)} h`;
  return `${String(horas)} h ${String(resto)} min`;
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
