import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * EL .ico DEL INSTALADOR, ARMADO A MANO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE NO LO CONVIERTE electron-builder.
 *
 * Sabe hacerlo —le das un PNG de 256 y arma el .ico solo— y en esta maquina
 * falla:
 *
 *     Error: WebAssembly.Memory(): could not allocate memory
 *
 * Su conversor es un binario WASM que pide un bloque grande de memoria de una
 * sola vez. Cuando no lo consigue, el build entero se cae DESPUES de haber
 * empaquetado todo, que es el peor momento posible para fallar.
 *
 * Un .ico no es un formato complicado: es una tabla de contenidos de seis
 * bytes, una entrada de dieciseis por imagen, y las imagenes pegadas atras.
 * Desde Windows Vista esas imagenes pueden ser PNG tal cual, sin convertir
 * nada. O sea que el paso que fallaba se puede reemplazar por esto, sin
 * dependencias y sin sorpresas.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * UNA SOLA IMAGEN, la de 256. Windows la escala solo para el icono chico de la
 * barra de tareas, y una marca de un color plano aguanta bien ese escalado.
 * Meter 16/32/48 dibujados aparte se veria mejor y necesita un editor, no un
 * script: cuando alguien los dibuje, se agregan como entradas de esta misma
 * tabla.
 *
 * Se corre a mano cuando cambie la marca: `node scripts/hacer-icono.mjs`.
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));
const entrada = `${aqui}../apps/kiosk/build/icon.png`;
const salida = `${aqui}../apps/kiosk/build/icon.ico`;

const png = readFileSync(entrada);

// La cabecera de un PNG: 8 bytes de firma, y despues el IHDR con el tamaño.
const ancho = png.readUInt32BE(16);
const alto = png.readUInt32BE(20);
if (ancho !== 256 || alto !== 256) {
  throw new Error(`el icono tiene que ser de 256x256 y es de ${ancho}x${alto}`);
}

const ICONDIR = Buffer.alloc(6);
ICONDIR.writeUInt16LE(0, 0); // reservado
ICONDIR.writeUInt16LE(1, 2); // 1 = icono (2 seria cursor)
ICONDIR.writeUInt16LE(1, 4); // cuantas imagenes

const ENTRADA = Buffer.alloc(16);
// 0 significa 256: el campo es de UN byte, asi que 256 no entra. Es la
// convencion del formato, no un truco.
ENTRADA.writeUInt8(0, 0); // ancho
ENTRADA.writeUInt8(0, 1); // alto
ENTRADA.writeUInt8(0, 2); // colores de la paleta: 0 = sin paleta
ENTRADA.writeUInt8(0, 3); // reservado
ENTRADA.writeUInt16LE(1, 4); // planos
ENTRADA.writeUInt16LE(32, 6); // bits por pixel
ENTRADA.writeUInt32LE(png.length, 8); // cuanto ocupa
ENTRADA.writeUInt32LE(6 + 16, 12); // donde empieza

writeFileSync(salida, Buffer.concat([ICONDIR, ENTRADA, png]));
console.log(`icono escrito: ${salida} (${String(png.length)} bytes)`);
