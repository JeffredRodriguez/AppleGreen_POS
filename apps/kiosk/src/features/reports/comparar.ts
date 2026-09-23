import { comoSeLeeElDia, cuantosDias, formatearColones, queDiaCayo } from '@agk/core';
import type { DiaDelReporte, Rango } from '@agk/core';

/**
 * LO QUE CONVIERTE UN REPORTE EN UNA RESPUESTA (TESTING capa 3).
 *
 * Un reporte de verdad no son los números: son las tres preguntas que alguien
 * trae cuando lo abre, y ninguna se contesta con un total solo.
 *
 *   1. ¿Vendimos más o menos que antes?  → `compararConAntes`
 *   2. ¿De dónde salió esa plata?        → `participacion`
 *   3. ¿Qué forma tuvo el período?       → `columnas`
 *
 * Las tres son aritmética, así que viven acá y no adentro de un componente —la
 * misma costura que `avisos.ts` y `turno.ts`—. Un porcentaje mal calculado no
 * se ve como un error: se ve como un mes malo.
 */

/* ==========================================================================
   1. CONTRA QUÉ SE LEE UN TOTAL.
   ========================================================================== */

export type ComoVa = 'sube' | 'baja' | 'igual' | 'sin-base';

export interface LaComparacion {
  /** Lo que se vendió en el período anterior. */
  antes: number;
  /** Cuánto cambió, en porcentaje entero. `null` si antes no hubo nada. */
  cambio: number | null;
  /** Para pintarlo. */
  como: ComoVa;
  /** Cómo se llama ese período: "los 7 días anteriores". */
  contra: string;
  /**
   * LA FRASE ENTERA, ARMADA ACÁ Y NO EN EL COMPONENTE.
   *
   * El componente escribía `contra ${plata} de ${contra}` y con un solo día
   * salía "de el día anterior" en la pantalla. La contracción es parte de
   * cómo se dice esto, así que se dice donde hay pruebas.
   */
  frase: string;
}

/**
 * CERO NO ES UNA BASE, ES UNA DIVISIÓN POR CERO.
 *
 * El primer día del negocio, o el lunes después de una semana cerrada, el
 * período anterior vale 0. "Subió un ∞%" no es un dato y "subió un 100%"
 * es directamente falso: lo honesto es decir que antes no hubo nada, y eso lo
 * dice `null`.
 */
export function compararConAntes(ahora: number, antes: number, rango: Rango): LaComparacion {
  const cambio = antes <= 0 ? null : Math.round(((ahora - antes) / antes) * 100);
  const dias = cuantosDias(rango);
  const contra = comoSeLlamaLoAnterior(dias);
  return {
    antes,
    cambio,
    como: cambio === null ? 'sin-base' : cambio > 0 ? 'sube' : cambio < 0 ? 'baja' : 'igual',
    contra,
    frase:
      cambio === null
        ? `No hubo ventas ${contra}`
        : `contra ${formatearColones(antes)} ${deLoAnterior(dias)}`
  };
}

/** Lo mismo pero después de "contra ₡x": "del día anterior". */
export function deLoAnterior(dias: number): string {
  if (dias <= 0) return '—';
  if (dias === 1) return 'del día anterior';
  return `de los ${String(dias)} días anteriores`;
}

/**
 * Cómo se nombra el período de atrás.
 *
 * Se dice con el número de días y no con el nombre del recorte —"el mes
 * pasado"— porque lo que se compara son los MISMOS días hacia atrás: un mes
 * empezado el día 12 se compara contra 12 días, no contra un mes entero. Decir
 * "el mes pasado" ahí sería mentir con una palabra corta.
 */
export function comoSeLlamaLoAnterior(dias: number): string {
  if (dias <= 0) return '—';
  if (dias === 1) return 'el día anterior';
  return `los ${String(dias)} días anteriores`;
}

/* ==========================================================================
   2. CUÁNTO PESA CADA PARTE.
   ========================================================================== */

/**
 * La parte sobre el total, en porcentaje entero.
 *
 * "Efectivo ₡402 600" no dice si el negocio vive del efectivo o del SINPE;
 * "53%" sí, y es el número que decide si hay que ir al banco.
 */
export function participacion(parte: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((parte / total) * 100);
}

/* ==========================================================================
   3. LA FORMA DEL PERÍODO.
   ========================================================================== */

export interface Columna {
  dia: string;
  /** El número del mes, que es lo único que entra abajo de una columna. */
  numero: string;
  /** 'lun', 'mar'… Sobre siete columnas, el valle y el pico se leen solos. */
  semana: string;
  total: number;
  ordenes: number;
  /** Qué tan alta va, de 0 a 100, contra el mejor día del rango. */
  alto: number;
  /** El pico. Se marca porque es la única columna que alguien va a buscar. */
  mejor: boolean;
  /** Todo junto, para el `title` y para quien use lector de pantalla. */
  comoSeLee: string;
}

/**
 * LO MÍNIMO QUE SE DIBUJA CUANDO HUBO ALGO.
 *
 * Un martes de ₡1 200 al lado de un sábado de ₡200 000 da 0.6%, o sea una
 * columna de cero píxeles: idéntica a un día cerrado. Y esas dos cosas no son
 * la misma — "vendimos poquísimo" y "no abrimos" llevan a decisiones
 * distintas. Con el piso, un día con ventas SIEMPRE se ve.
 */
export const ALTO_MINIMO = 3;

export function columnas(serie: readonly DiaDelReporte[]): Columna[] {
  const mayor = serie.reduce((m, d) => Math.max(m, d.total), 0);

  return serie.map((d) => {
    const proporcion = mayor === 0 ? 0 : Math.round((d.total / mayor) * 100);
    return {
      dia: d.dia,
      numero: String(Number(d.dia.slice(8, 10))),
      semana: queDiaCayo(d.dia),
      total: d.total,
      ordenes: d.ordenes,
      alto: d.total <= 0 ? 0 : Math.max(proporcion, ALTO_MINIMO),
      mejor: mayor > 0 && d.total === mayor,
      comoSeLee: `${comoSeLeeElDia(d.dia)}: ${
        d.ordenes === 0 ? 'sin ventas' : `${String(d.ordenes)} órdenes`
      }`
    };
  });
}
