/**
 * QUÉ ESPERA LA CORTINA DE ARRANQUE, Y HASTA CUÁNDO.
 *
 * La forma viene del demo, que mostraba su splash **tres segundos exactos** con
 * un `setTimeout`. Eso está bien para una intro de marca y mal para lo que la
 * cortina hace de verdad: tapar el arranque. Tres segundos fijos son tres
 * segundos aunque la app ya estuviera lista al medio segundo, y son POCOS el
 * día que algo tarde — que es justo el día en que la pantalla sí importaba.
 *
 * Acá la cortina se va cuando la app está lista de verdad, con dos límites:
 *
 * - UN PISO, para que no parpadee. Un arranque de 300 ms con una cortina que
 *   aparece y desaparece se ve como un error de dibujo, no como una marca.
 * - UN TECHO, y es el más importante de los dos. Esto es un POS: si algo del
 *   arranque no llega —una fuente que no resuelve, el proceso principal que no
 *   contesta— la app **igual tiene que abrir**. Una cortina que espera para
 *   siempre es una caja registradora que no vende, y el negocio no puede
 *   quedarse sin cobrar porque no cargó una tipografía.
 *
 * La lógica vive acá, separada del componente, porque es lo único de esta
 * pantalla que puede estar mal sin verse mal: una cortina que se va antes o que
 * se queda de más se ve igual de linda en una captura.
 */

/**
 * LO QUE SE ESPERA. Tres cosas, y las tres son de verdad — nada de un paso
 * inventado para que la barra tenga con qué llenarse.
 *
 * - `letras`: las fuentes de la app. Sin esperarlas, la primera pantalla se
 *   dibuja con Segoe UI y salta a la tipografía real en la cara de alguien.
 * - `marca`: el logo, decodificado. Es lo más grande de esta pantalla; que
 *   aparezca tarde es lo único que se nota acá.
 * - `maquina`: que el proceso principal conteste. Es lo que separa "la ventana
 *   se abrió" de "la app está enchufada" — y en el navegador (`pnpm app`) no
 *   hay proceso principal, así que contesta enseguida y no cuelga nada.
 */
export const PASOS_DEL_ARRANQUE = ['letras', 'marca', 'maquina'] as const;
export type PasoDelArranque = (typeof PASOS_DEL_ARRANQUE)[number];

/** Cómo se dice cada paso cuando hay que nombrarlo en un aviso. */
export const COMO_SE_DICE_EL_PASO: Record<PasoDelArranque, string> = {
  letras: 'las fuentes',
  marca: 'el logo',
  maquina: 'el proceso principal'
};

/**
 * EL PISO. Debajo de esto la cortina parpadea en vez de aparecer.
 *
 * No es tiempo regalado: es lo que dura la entrada del logo más el renglón del
 * nombre. Con menos, la animación se corta a la mitad y se ve peor que sin
 * animación.
 */
export const PISO_MS = 1000;

/**
 * EL TECHO. La app abre igual, con lo que haya cargado.
 *
 * Cinco segundos es mucho más de lo que el arranque tarda —se mide en cientos
 * de milisegundos— y por eso mismo sirve: llegar acá significa que algo se
 * colgó, no que la PC es lenta. Se avisa por consola con qué faltó, que es lo
 * único que va a quedar cuando alguien diga "a veces tarda en abrir".
 */
export const TOPE_MS = 5000;

/** Sin repetidos: marcar dos veces el mismo paso no adelanta la barra. */
const cuantosDistintos = (hechos: readonly PasoDelArranque[]): number =>
  PASOS_DEL_ARRANQUE.filter((p) => hechos.includes(p)).length;

/**
 * CUÁNTO DEL ARRANQUE ESTÁ HECHO, de 0 a 1.
 *
 * Es la barra, y avanza por PASOS TERMINADOS y no por reloj. La diferencia se
 * nota el día que algo tarda: una barra por reloj llega al final y se queda
 * ahí, mintiendo; esta se queda donde de verdad se quedó.
 */
export function progresoDelArranque(hechos: readonly PasoDelArranque[]): number {
  return cuantosDistintos(hechos) / PASOS_DEL_ARRANQUE.length;
}

/**
 * CUÁNTO FALTA PARA QUE LA CORTINA SE PUEDA IR, en milisegundos.
 *
 * `null` mientras quede trabajo: no hay cuánto esperar todavía, y quien llama
 * no tiene que programar nada. Cuando ya no falta nada, lo que queda del piso —
 * cero si el arranque tardó más que el piso, que es lo normal en una PC lenta.
 */
export function esperaHastaIrse(
  hechos: readonly PasoDelArranque[],
  transcurrido: number
): number | null {
  if (cuantosDistintos(hechos) < PASOS_DEL_ARRANQUE.length) return null;
  return Math.max(0, PISO_MS - transcurrido);
}

/** Lo que no llegó cuando se venció el techo. Vacío = abrió porque estaba lista. */
export function loQueNoLlego(hechos: readonly PasoDelArranque[]): PasoDelArranque[] {
  return PASOS_DEL_ARRANQUE.filter((p) => !hechos.includes(p));
}
