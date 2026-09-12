import { diaCalendarioDe } from '@agk/core';
import type { Recordatorio } from '@agk/core';

/**
 * LOS CUATRO AVISOS DE UN RECORDATORIO (TESTING capa 3).
 *
 * Todo lo que decide algo —cuántos avisos van, cuál toca ahora, si algo se
 * venció— vive acá y no adentro de un componente. Es la misma costura que
 * `carrito.ts` y `turno.ts`, y por la misma razón: un error de estos no se ve
 * como un error, se ve como un alquiler que nadie pagó.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE CUENTA EN DÍAS DE CALENDARIO, NO EN HORAS.
 *
 * "Faltan tres días" para un pago del 22 a las 12 tiene que ser cierto el 19
 * entero, desde que se abre la caja — no a partir de las 12 del 19. Con
 * aritmética de milisegundos el aviso de los tres días saltaría a mediodía, que
 * es cuando hay gente en el mostrador y nadie lo va a leer.
 *
 * Y son días del calendario DEL NEGOCIO: `diaCalendarioDe` los lee en la zona
 * de Costa Rica. Restar instantes en UTC corre la cuenta seis horas, y un
 * recordatorio de las 8 de la noche cambiaría de día solo.
 * ────────────────────────────────────────────────────────────────────────────
 */

/**
 * Cuántos días antes avisa cada uno, de más lejos a más cerca. El `0` es el
 * mismo día: se avisa a la mañana, no cuando ya pasó la hora.
 */
export const AVISOS: readonly number[] = [7, 3, 1, 0];

/**
 * Cuántos días de calendario faltan. Negativo si ya pasó.
 *
 * `null` cuando la fecha no se puede leer: una fila rota no puede convertirse
 * en un "faltan NaN días" ni en un aviso que salta todos los días.
 */
export function diasQueFaltan(cuando: string, ahora: Date): number | null {
  const dia = diaCalendarioDe(cuando);
  const hoy = diaCalendarioDe(ahora.toISOString());
  if (dia === '' || hoy === '') return null;

  // Las dos fechas se vuelven medianoche UTC del MISMO calendario, así que la
  // resta es exacta: no hay husos ni horarios de verano en el medio.
  const a = Date.parse(`${hoy}T00:00:00.000Z`);
  const b = Date.parse(`${dia}T00:00:00.000Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/** Si el momento ya pasó y nadie lo dio por hecho. */
export function estaVencido(r: Recordatorio, ahora: Date): boolean {
  if (r.eliminado || r.hechoEn !== null) return false;
  const momento = Date.parse(r.cuando);
  return !Number.isNaN(momento) && ahora.getTime() >= momento;
}

/**
 * CUÁNTOS AVISOS LE TOCAN AHORA A ESTE RECORDATORIO, de 0 a 4.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * VUELVE A CERO CUANDO LLEGA LA HORA, y es lo que se pidió con esas palabras.
 *
 * La insignia es una cuenta atrás: crece a medida que la fecha se acerca —uno a
 * los siete días, dos a los tres, tres el día antes, cuatro el mismo día— y se
 * descuenta entera en el momento programado. Lo que la insignia dice es "esto
 * se viene", y a las 12 del 22 ya no se viene: llegó.
 *
 * Lo que NO se pierde es el recordatorio. Uno que pasó su hora y nadie marcó
 * queda **vencido** en la lista, con su marca roja, hasta que alguien lo toque.
 * Son dos cosas distintas: la insignia avisa, la lista recuerda.
 * ────────────────────────────────────────────────────────────────────────────
 */
export function avisosCumplidos(r: Recordatorio, ahora: Date): number {
  // Lo eliminado baja igual —el filtro vive acá y no en el SQL— y un
  // recordatorio que alguien sacó de la lista no puede seguir avisando.
  if (r.eliminado || r.hechoEn !== null) return 0;
  const momento = Date.parse(r.cuando);
  if (Number.isNaN(momento) || ahora.getTime() >= momento) return 0;

  const faltan = diasQueFaltan(r.cuando, ahora);
  if (faltan === null) return 0;
  return AVISOS.filter((cuantos) => faltan <= cuantos).length;
}

/** El número de la insignia: todo lo que se viene, sumado. */
export function laInsignia(recordatorios: readonly Recordatorio[], ahora: Date): number {
  return recordatorios.reduce((suma, r) => suma + avisosCumplidos(r, ahora), 0);
}

export interface AvisoPendiente {
  recordatorio: Recordatorio;
  /** A cuántos avisos hay que subir el contador después de mostrarlo. */
  avisado: number;
  /** Días de calendario que faltan, para el texto. */
  faltan: number;
}

/**
 * LO QUE FALTA AVISAR, y no lo que "toca".
 *
 * `avisado` es cuántos avisos ya se mostraron y vive en la fila, así que
 * sobrevive a cerrar la app. Si la máquina estuvo apagada una semana, esto
 * devuelve UN aviso con el número de hoy —no tres seguidos—: lo que hace falta
 * es enterarse, no ponerse al día con lo que ya no sirve.
 */
export function loQueFaltaAvisar(
  recordatorios: readonly Recordatorio[],
  ahora: Date
): AvisoPendiente[] {
  return recordatorios.flatMap((recordatorio) => {
    const avisado = avisosCumplidos(recordatorio, ahora);
    if (avisado <= recordatorio.avisado) return [];
    const faltan = diasQueFaltan(recordatorio.cuando, ahora);
    if (faltan === null) return [];
    return [{ recordatorio, avisado, faltan }];
  });
}

/**
 * CUÁNTO FALTA, EN PALABRAS.
 *
 * "En 3 días" y no "22/09/2026 12:00": la fecha exacta también está en la fila,
 * y lo que se lee de un vistazo es la distancia. Nunca un número negativo —eso
 * obliga a traducir— sino la palabra que dice qué pasó.
 */
export function comoFalta(dias: number): string {
  if (dias >= 2) return `En ${String(dias)} días`;
  if (dias === 1) return 'Mañana';
  if (dias === 0) return 'Hoy';
  if (dias === -1) return 'Fue ayer';
  return `Hace ${String(-dias)} días`;
}

/** Qué tan cerca está, para pintarlo. Lo vencido manda sobre todo lo demás. */
export type Urgencia = 'vencido' | 'hoy' | 'cerca' | 'lejos';

export function urgencia(r: Recordatorio, ahora: Date): Urgencia {
  if (estaVencido(r, ahora)) return 'vencido';
  const faltan = diasQueFaltan(r.cuando, ahora);
  if (faltan === null) return 'lejos';
  if (faltan <= 0) return 'hoy';
  if (faltan <= 3) return 'cerca';
  return 'lejos';
}

export interface LaLista {
  /** Lo que falta hacer, del más próximo al más lejano. */
  pendientes: Recordatorio[];
  /** Lo ya hecho, de lo último a lo primero. */
  hechos: Recordatorio[];
}

/**
 * LA LISTA PARTIDA EN DOS.
 *
 * Los pendientes suben del más próximo al más lejano, que es el orden en que se
 * atienden. Los hechos bajan al revés —lo último arriba— porque ahí lo que se
 * busca es "¿ya pagué el agua?", y la respuesta es siempre reciente.
 */
export function armarLaLista(recordatorios: readonly Recordatorio[]): LaLista {
  const porFecha = (a: Recordatorio, b: Recordatorio): number =>
    a.cuando < b.cuando ? -1 : a.cuando > b.cuando ? 1 : a.id < b.id ? -1 : 1;

  // LO ELIMINADO SE QUEDA AFUERA ACÁ, y es el único lugar donde se filtra. La
  // consulta lo baja a propósito: la regla del proyecto es que el SQL no
  // esconde nada borrado (lo cuida `consultas.test.ts`).
  const vivos = recordatorios.filter((r) => !r.eliminado);
  return {
    pendientes: vivos.filter((r) => r.hechoEn === null).sort(porFecha),
    hechos: vivos.filter((r) => r.hechoEn !== null).sort((a, b) => porFecha(b, a))
  };
}
