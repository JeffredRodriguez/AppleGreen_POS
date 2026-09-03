import type { Actualizaciones } from './puente.js';

/**
 * LO QUE SE LEE DE UNA ACTUALIZACIÓN. Sin React, y por eso con test.
 *
 * El main manda números y códigos; los textos se deciden acá (README 5.9). No
 * es una preferencia de estilo: el motivo `unauthorized` significa "avisale a
 * quien instaló la app" y el `network` significa "esperá a que vuelva el
 * internet", y esa diferencia solo existe si alguien la escribe. Del lado del
 * main los cinco motivos se ven iguales: son un fallo.
 */

type Motivo = NonNullable<Actualizaciones['motivo']>;

/**
 * QUÉ HACER ANTE CADA FALLO — que es lo que la persona necesita, y no qué pasó.
 *
 * Es un `Record` completo y no un objeto suelto con `??`: agregar un motivo al
 * main y olvidarse de escribir su texto acá deja de compilar. Con el `??`, ese
 * olvido llega a la pantalla como "No se pudo", que es exactamente el mensaje
 * que esta tabla existe para no dar.
 */
export const PORQUE_FALLO: Record<Motivo, string> = {
  network: 'No se pudo llegar a internet. Se vuelve a intentar solo.',
  no_releases: 'Todavía no hay ninguna versión publicada. No hay nada que hacer.',
  unauthorized:
    'El permiso para buscar actualizaciones venció o fue revocado. Avisá a soporte.',
  not_configured:
    'Esta copia se instaló sin el permiso para buscar actualizaciones. Avisá a soporte.',
  unknown: 'No se pudo buscar. Se vuelve a intentar solo.'
};

/**
 * El tamaño en megas, con un decimal.
 *
 * Megas y no bytes ni "KB si es chico": el instalador de esta app pesa decenas
 * de megas y el diferencial unos pocos, así que una sola unidad cubre el rango
 * entero — y una unidad que cambia sola obliga a leer el sufijo antes que el
 * número, que es justo lo que un vistazo no hace.
 */
export function enMegas(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * "12.4 de 88.0 MB · 1.2 MB/s", o lo que se pueda decir con lo que llegó.
 *
 * La velocidad se omite cuando es cero, que es como llega el primer avance —y
 * un "0.0 MB/s" mientras la barra se mueve se lee como que algo está trabado.
 */
export function comoVaLaBajada(estado: Actualizaciones): string {
  const total = enMegas(estado.total);
  const bajado = (estado.bajados / (1024 * 1024)).toFixed(1);
  const cuanto = total === '' ? `${bajado} MB` : `${bajado} de ${total}`;
  if (estado.bytesPorSegundo <= 0) return cuanto;
  return `${cuanto} · ${(estado.bytesPorSegundo / (1024 * 1024)).toFixed(1)} MB/s`;
}

/**
 * Cuándo se buscó por última vez, en palabras.
 *
 * Contra `ahora` y no contra `Date.now()` adentro: es lo que hace la función
 * testeable sin congelar el reloj, y es la misma forma que usa el tablero.
 */
export function cuandoSeBusco(buscadoEn: number | null, ahora: number): string {
  if (buscadoEn === null) return 'Todavía no se buscó.';
  const minutos = Math.floor((ahora - buscadoEn) / 60_000);
  if (minutos < 1) return 'Se buscó recién.';
  if (minutos < 60) return `Se buscó hace ${String(minutos)} min.`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `Se buscó hace ${String(horas)} h.`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? 'Se buscó ayer.' : `Se buscó hace ${String(dias)} días.`;
}
