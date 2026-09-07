/**
 * EL ID QUE GENERA EL CLIENTE.
 *
 * README 7 y 5.17 lo dicen desde F1: los ids son UUID v7 hechos por el cliente,
 * y ese id ES la clave de idempotencia de todo INSERT — no cambia entre
 * reintentos, asi que reenviar una operacion cortada no duplica nada.
 *
 * Faltaba el generador. No se habia notado porque hasta F3 ninguna pantalla
 * creaba filas: las ordenes del banco de pruebas traen ids escritos a mano y el
 * buzon usa `randomUUID()`, que es v4 — legitimo, pero no ordenado.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE v7 Y NO v4, en una frase que se puede comprobar: los v7 salen
 * ORDENADOS POR TIEMPO. Como son la clave primaria, eso decide si los inserts
 * caen al final del indice o salpicados por todo el B-tree; y del lado del
 * cliente permite desempatar por id cuando dos filas comparten `created_at`
 * —que pasa, porque una rafaga de lineas de orden entra en el mismo
 * milisegundo.
 *
 * LA FORMA, de RFC 9562 §5.7:
 *
 *   48 bits  milisegundos desde epoch, big-endian
 *    4 bits  version, siempre 0111 (7)
 *   12 bits  azar
 *    2 bits  variante, siempre 10
 *   62 bits  azar
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Diez bytes de azar. Se inyecta para poder probar la forma sin adivinar. */
export type FuenteDeAzar = () => Uint8Array;

const azarDelSistema: FuenteDeAzar = () => {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
};

const hex = (n: number, digitos: number): string => n.toString(16).padStart(digitos, '0');

/**
 * Un UUID v7.
 *
 * `ahora` y `azar` se pasan en los tests y nunca en la app.
 *
 * El milisegundo se parte en dos mitades de 24 bits a proposito: un entero de
 * 48 bits NO cabe en las operaciones binarias de JavaScript, que truncan a 32 y
 * lo hacen en silencio. Dividir y sacar el resto trabaja en punto flotante, que
 * llega hasta 2^53 sin perder nada.
 */
export function uuidV7(ahora: number = Date.now(), azar: FuenteDeAzar = azarDelSistema): string {
  const ms = Math.floor(ahora);
  if (ms < 0) throw new Error('un id no puede nacer antes del epoch');

  const bytes = azar();
  if (bytes.length < 10) throw new Error('la fuente de azar devolvio menos de 10 bytes');

  const altos = Math.floor(ms / 0x1000000); // los 24 bits de arriba
  const bajos = ms % 0x1000000; // los 24 de abajo
  const tiempo = hex(altos, 6) + hex(bajos, 6);

  // 4 bits de version (0111) y 12 de azar.
  const versionYAzar = 0x7000 | ((((bytes[0] as number) << 8) | (bytes[1] as number)) & 0x0fff);
  // 2 bits de variante (10) y 14 de azar.
  const varianteYAzar = 0x8000 | ((((bytes[2] as number) << 8) | (bytes[3] as number)) & 0x3fff);

  const cola = [...bytes.slice(4, 10)].map((b) => hex(b, 2)).join('');

  return (
    `${tiempo.slice(0, 8)}-${tiempo.slice(8, 12)}-` +
    `${hex(versionYAzar, 4)}-${hex(varianteYAzar, 4)}-${cola}`
  );
}

/**
 * EL NUMERO VISIBLE DE UNA ORDEN. `K1` + 42 -> `42`.
 *
 * No hay columna `number` (README 7): el numero es `device_id` + `seq`, y esta
 * es la unica forma de armarlo. Lo lee en voz alta quien atiende y lo lleva
 * impreso el ticket, asi que las dos mitades del sistema tienen que producir
 * exactamente el mismo texto.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * ANTES ERA `K1-042`, Y SE DECIA MAL.
 *
 * Ese formato estaba pensado para el papel: el prefijo hacia unico el numero
 * entre maquinas, y los ceros alineaban la columna. Las dos cosas son ciertas
 * y ninguna importa en el mostrador, que es donde el numero se USA — alguien
 * lo grita por encima del ruido y alguien mas lo tiene que reconocer. "Ka uno
 * cero cuarenta y dos" son seis silabas de las que cinco no distinguen nada:
 * el prefijo es igual en todas las ordenes de esta maquina y los ceros no se
 * pronuncian. "Cuarenta y dos" es el numero.
 *
 * `seq` ya se reinicia cada DIA DE NEGOCIO —lo asigna `siguienteSeq` filtrando
 * por `device_id` y `business_day`—, asi que la cuenta empieza en 1 cada
 * mañana y no llega a numeros largos.
 *
 * LO QUE ESTO CUESTA, dicho claro: con una segunda caja, `K1` y `K2` sacan
 * cada una su "orden 1" el mismo dia y los dos papeles dicen lo mismo. Hoy hay
 * una sola maquina y el prefijo no distinguia nada; el dia que haya dos, esta
 * funcion es el unico lugar que hay que tocar —y por eso sigue recibiendo el
 * `deviceId` que hoy no usa.
 * ──────────────────────────────────────────────────────────────────────────
 */
export function numeroVisible(_deviceId: string, seq: number): string {
  return String(seq);
}
