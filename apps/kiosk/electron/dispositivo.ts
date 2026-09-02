/**
 * QUIEN ES ESTA COMPUTADORA.
 *
 * El numero visible de una orden se arma con `device_id` + `seq` —"K1-042"— y
 * no existe una columna `number` (README 7). Asi que el id del dispositivo es
 * la mitad de un dato que el cliente lee en voz alta en el mostrador: tiene que
 * ser corto y tiene que ser estable.
 *
 * Vive en `dispositivo.json`, junto a la sesion y al reloj. Sin cifrar: es un
 * nombre, no un secreto, y tiene que poder leerse desde el zip de diagnostico
 * (5.14) — igual que `reloj.json`.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DOS PC CON EL MISMO ID: QUE PASA.
 *
 * El indice unico `(device_id, business_day, seq)` las frena. La segunda
 * maquina que use "K1" saca el mismo consecutivo, el servidor devuelve 23505,
 * y la orden termina en el buzon — visible en Ajustes y en la reconciliacion
 * diaria. Es un fallo RUIDOSO, no una venta perdida en silencio, y por eso el
 * valor por defecto puede ser el mismo para todas.
 *
 * Cuando llegue la segunda maquina (el kiosko de autoservicio), hay que darle
 * otro id ANTES de que tome la primera orden. Se cambia editando el archivo;
 * la pantalla para hacerlo llega con la gestion de Ajustes en F5.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

const ARCHIVO = 'dispositivo.json';

/** La primera de la casa. Corto, porque se lee en voz alta. */
export const POR_DEFECTO = 'K1';

/**
 * Que forma puede tener. Va al numero de orden y a una clave unica de
 * Postgres: un id con espacios o con cien caracteres ensucia las dos cosas.
 */
const FORMA = /^[A-Za-z0-9-]{1,8}$/;

export function esIdDeDispositivoValido(id: unknown): id is string {
  return typeof id === 'string' && FORMA.test(id);
}

let recordado: string | null = null;

/**
 * El id de esta PC. Lo crea la primera vez y despues lo lee del archivo.
 *
 * Nunca lanza: sin id no se puede vender, y quedarse sin vender por no poder
 * escribir un archivo de trece bytes seria absurdo. Si el disco no deja,
 * devuelve el valor por defecto y lo dice en el log.
 */
export function idDelDispositivo(): string {
  if (recordado !== null) return recordado;

  const ruta = join(app.getPath('userData'), ARCHIVO);

  try {
    const leido: unknown = JSON.parse(readFileSync(ruta, 'utf8'));
    const id = (leido as { id?: unknown }).id;
    if (esIdDeDispositivoValido(id)) {
      recordado = id;
      return id;
    }
    console.error('[dispositivo] el archivo tiene un id con forma rara; se usa el de fabrica');
  } catch {
    // No existe todavia: es el primer arranque de esta instalacion.
  }

  try {
    writeFileSync(ruta, JSON.stringify({ id: POR_DEFECTO }, null, 2), 'utf8');
  } catch (causa) {
    console.error('[dispositivo] no se pudo guardar el id', causa);
  }

  recordado = POR_DEFECTO;
  return POR_DEFECTO;
}

/** Solo para los tests: olvidar lo leido. */
export function olvidarElDispositivo(): void {
  recordado = null;
}

/**
 * EL NUMERO VISIBLE. `K1` + 42 -> `K1-042`.
 *
 * Tres digitos con ceros adelante para que los numeros del dia se ordenen y se
 * lean parejos en el papel. Pasado el 999 sigue creciendo en vez de truncar:
 * mil ordenes en un dia es imposible en este negocio, y truncar produciria dos
 * ordenes con el mismo numero, que es peor que un numero largo.
 */
export function numeroVisible(deviceId: string, seq: number): string {
  return `${deviceId}-${String(seq).padStart(3, '0')}`;
}
