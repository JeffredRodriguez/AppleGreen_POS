/**
 * COMO SE DICE UN DESFASE DE RELOJ EN VOZ ALTA.
 *
 * El main manda milisegundos, que es lo correcto para guardar y comparar, y lo
 * peor posible para leer. "1214000 ms" no le dice nada a nadie parado en la
 * caja; "20 minutos adelantada" se entiende y se puede arreglar.
 *
 * Vive aparte del componente para poder probar los bordes con un expect: la
 * pluralizacion y el salto de unidad son exactamente el tipo de detalle que se
 * rompe sin que nadie lo note, porque el aviso casi nunca aparece.
 */

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

const plural = (n: number, uno: string, varios: string): string =>
  `${n} ${n === 1 ? uno : varios}`;

/**
 * La unidad la decide el numero YA REDONDEADO, no el crudo.
 *
 * Redondeando despues de elegir, 1 h 59 min 50 s cae en la rama de minutos y
 * sale como "120 minutos", que nadie escribe. Eligiendo despues de redondear
 * sale "2 horas".
 */
function cantidad(ms: number): string {
  const minutos = Math.round(ms / MINUTO);
  if (minutos < 120) return plural(minutos, 'minuto', 'minutos');

  const horas = Math.round(ms / HORA);
  // El corte va en 24 y no en 48: con 48, la rama de dias empezaria en "2 dias"
  // y el singular "1 dia" no podria salir nunca. Un texto que no puede
  // aparecer no esta probado, esta ausente.
  if (horas < 24) return plural(horas, 'hora', 'horas');

  // Los dias existen por un caso real: una PC con la pila del CMOS muerta no
  // arranca veinte minutos corrida, arranca en otro anio (README 5.5).
  return plural(Math.round(ms / DIA), 'día', 'días');
}

/**
 * Cuanto y para que lado, sin la palabra "reloj": la arma quien lo muestra.
 *
 * Solo tiene sentido por encima de la tolerancia (dos minutos), que es lo unico
 * que el main marca como corrido. Por debajo devuelve una frase valida, pero no
 * hay nada que avisar.
 */
export function describirDesfase(offsetMs: number): string {
  // Positivo es "el reloj local adelanta", que es como lo define clockOffset.ts.
  return `${cantidad(Math.abs(offsetMs))} ${offsetMs < 0 ? 'atrasada' : 'adelantada'}`;
}
