/**
 * LAS FOTOS DEL MENU: subirlas, guardarlas y volver a encontrarlas sin red.
 *
 * README 8 (F3): "el catalogo real del negocio cargado y visible OFFLINE, con
 * imagenes". Las dos mitades de esa frase se separan aca:
 *
 *   subir     necesita internet, y no se disimula;
 *   ver       nunca lo necesita, porque el archivo esta en el disco.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE NO SE USA LA COLA DE ADJUNTOS DEL SDK.
 *
 * El README 5.3 dice que PowerSync resuelve "la cache de imagenes via
 * attachment queue". Mirandola de cerca, resuelve menos de lo que parece:
 *
 *   - esta marcada `@alpha` y `@experimental`, con un "may change without a
 *     major version bump" en su propio tipo. Un POS que no puede fallar no se
 *     apoya en eso;
 *   - pide una tabla `attachments` en el schema local, que `check-parity`
 *     compararia contra Prisma y no encontraria;
 *   - y los dos adaptadores —el del disco y el del servidor— los escribimos
 *     nosotros igual. Lo unico que aporta es la maquina de estados.
 *
 * Lo de aca son ~120 lineas sin estado que probar: si el archivo esta, se usa;
 * si no, se baja. Cuando la cola salga de alpha, este archivo es lo que se
 * reemplaza.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { RUTA_DE_FOTO, uuidV7 } from '@agk/core';

/** El bucket de la migracion `el_catalogo_y_sus_fotos`. Privado. */
export const BUCKET = 'menu';

/**
 * El mismo limite que el bucket, comprobado ANTES de mandar los bytes.
 *
 * Del otro lado Storage devuelve un 413 despues de subir el archivo entero;
 * aca se corta antes de gastar la conexion del negocio, que en Bagaces no
 * sobra.
 */
export const MAXIMO_BYTES = 2 * 1024 * 1024;

export interface DestinoDeFotos {
  supabaseUrl: string;
  anonKey: string;
}

/**
 * DE LA LLAVE DEL BUCKET AL ARCHIVO EN EL DISCO.
 *
 * `products/<uuid>.webp` -> `<carpeta>/<uuid>.webp`.
 *
 * Se queda con el ultimo tramo y nada mas. Es lo que hace imposible que una
 * ruta con `..` escriba fuera de la carpeta de cache: no se "limpia" la ruta
 * —limpiar es donde viven los bugs de este tipo— sino que se descarta todo lo
 * que no sea el nombre del archivo.
 *
 * Y ademas se comprueba la forma. Dos frenos para lo mismo, a proposito: este
 * valor viene de una columna que baja del servidor, o sea de afuera.
 */
export function rutaLocal(carpeta: string, llave: string): string | null {
  if (!RUTA_DE_FOTO.test(llave)) return null;

  const archivo = basename(llave);
  const completa = resolve(carpeta, archivo);

  // El cinturon del cinturon: si por lo que sea la ruta armada no cae adentro
  // de la carpeta, no se devuelve. Una comprobacion que nunca deberia fallar
  // cuesta una linea y convierte un descuido futuro en un `null`.
  if (!completa.startsWith(resolve(carpeta) + sep)) return null;

  return completa;
}

/** Si ya esta bajada. */
export async function yaEstaEnElDisco(carpeta: string, llave: string): Promise<boolean> {
  const ruta = rutaLocal(carpeta, llave);
  if (ruta === null) return false;
  try {
    return (await stat(ruta)).size > 0;
  } catch {
    return false;
  }
}

export type ResultadoDeSubida =
  | { ok: true; llave: string }
  | { ok: false; motivo: string };

/**
 * Sube una foto y devuelve su llave.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UNA LLAVE NUEVA POR CADA FOTO, aunque sea del mismo producto.
 *
 * Reusar `products/<id del producto>.webp` seria mas ordenado y romperia el
 * offline: las otras PC ya tienen ESA llave bajada, y como el nombre no
 * cambia, se quedarian con la foto vieja para siempre sin nada que les avise.
 *
 * Con una llave nueva, `image_url` cambia; y una columna que cambia SI viaja
 * por el motor de sync. El costo es que la anterior queda huerfana en el
 * bucket —no hay policy de DELETE, a proposito—, y son ~30 KB.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Y se sube ANTES de escribir la fila. El orden importa: al reves, una subida
 * que falla deja un producto apuntando a una foto que no existe, y eso se ve
 * en la pantalla de todo el mundo. Asi, lo peor que queda es un objeto sin
 * dueño, que no se ve en ninguna parte.
 */
export async function subirFoto(
  destino: DestinoDeFotos,
  token: string,
  bytes: Uint8Array
): Promise<ResultadoDeSubida> {
  if (bytes.length === 0) return { ok: false, motivo: 'La foto llegó vacía.' };
  if (bytes.length > MAXIMO_BYTES) {
    return { ok: false, motivo: 'La foto pesa más de 2 MB.' };
  }
  if (!pareceWebp(bytes)) {
    return { ok: false, motivo: 'Eso no es una imagen webp.' };
  }

  const llave = `products/${uuidV7()}.webp`;

  try {
    const respuesta = await fetch(`${destino.supabaseUrl}/storage/v1/object/${BUCKET}/${llave}`, {
      method: 'POST',
      headers: {
        apikey: destino.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'image/webp',
        // Un reintento sobre la misma llave vuelve con 409 sin esto. Pasa
        // cuando la respuesta se pierde pero la subida entro.
        'x-upsert': 'true'
      },
      // Sin cast: los tipos de `fetch` que trae Node aceptan un
      // `ArrayBufferView`, y un Uint8Array lo es.
      body: bytes
    });

    if (!respuesta.ok) {
      return {
        ok: false,
        motivo: `El servidor no aceptó la foto (${String(respuesta.status)}).`
      };
    }
    return { ok: true, llave };
  } catch (causa) {
    console.error('[fotos] no se pudo subir', causa);
    return { ok: false, motivo: 'No hay conexión para subir la foto.' };
  }
}

/**
 * Baja una foto al disco si no esta.
 *
 * Se escribe a un `.parcial` y despues se renombra, igual que el respaldo
 * nocturno: sin eso, una descarga cortada deja un archivo a medias que
 * `yaEstaEnElDisco` daria por bueno para siempre.
 */
export async function bajarSiFalta(
  destino: DestinoDeFotos,
  token: string,
  carpeta: string,
  llave: string
): Promise<boolean> {
  const ruta = rutaLocal(carpeta, llave);
  if (ruta === null) {
    console.error('[fotos] llave con forma rara, no se baja:', llave);
    return false;
  }
  if (await yaEstaEnElDisco(carpeta, llave)) return true;

  try {
    await mkdir(carpeta, { recursive: true });

    const respuesta = await fetch(`${destino.supabaseUrl}/storage/v1/object/${BUCKET}/${llave}`, {
      headers: { apikey: destino.anonKey, Authorization: `Bearer ${token}` }
    });
    if (!respuesta.ok) {
      console.error('[fotos] no se pudo bajar', llave, respuesta.status);
      return false;
    }

    const bytes = new Uint8Array(await respuesta.arrayBuffer());
    if (bytes.length === 0) return false;

    const parcial = `${ruta}.parcial`;
    await writeFile(parcial, bytes);
    await rename(parcial, ruta);
    return true;
  } catch (causa) {
    console.error('[fotos] fallo bajando', llave, causa);
    return false;
  }
}

/**
 * Pone al dia la cache: baja lo que falte de la lista.
 *
 * Nunca lanza. Que una foto no baje no puede impedir vender — un producto sin
 * imagen se vende igual, y el catalogo no depende de esto para existir.
 */
export async function ponerAlDiaLasFotos(
  destino: DestinoDeFotos,
  token: string,
  carpeta: string,
  llaves: readonly string[]
): Promise<{ bajadas: number; fallaron: number }> {
  let bajadas = 0;
  let fallaron = 0;

  for (const llave of new Set(llaves)) {
    if (await yaEstaEnElDisco(carpeta, llave)) continue;
    if (await bajarSiFalta(destino, token, carpeta, llave)) bajadas += 1;
    else fallaron += 1;
  }

  return { bajadas, fallaron };
}

/** Que hay bajado, para el zip de diagnostico y para los tests. */
export async function loQueEstaBajado(carpeta: string): Promise<string[]> {
  try {
    return (await readdir(carpeta)).filter((a) => a.endsWith('.webp'));
  } catch {
    return [];
  }
}

/**
 * Los cuatro bytes que hacen a un webp un webp: 'RIFF' al principio y 'WEBP' en
 * el octavo.
 *
 * No es una validacion de imagen —para eso hace falta decodificarla— sino el
 * freno barato contra mandar cualquier otra cosa con el `Content-Type` de un
 * webp. Storage rechaza por MIME declarado, no por contenido.
 */
export function pareceWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const texto = (desde: number): string =>
    String.fromCharCode(...bytes.slice(desde, desde + 4));
  return texto(0) === 'RIFF' && texto(8) === 'WEBP';
}

/** Para el log: dos fotos distintas con el mismo contenido se notan. */
export const huella = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 12);

/** Donde viven las fotos bajadas. Junto a la replica y a la sesion. */
export const CARPETA_DE_FOTOS = 'fotos';

export const carpetaDeFotos = (userData: string): string => join(userData, CARPETA_DE_FOTOS);
