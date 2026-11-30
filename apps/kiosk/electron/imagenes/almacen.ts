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
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { normalizarReferenciaDeFoto, RUTA_DE_FOTO, uuidV7 } from '@agk/core';

/** El bucket de la migracion `el_catalogo_y_sus_fotos`. Privado. */
export const BUCKET = 'menu';

const bucketDeFoto = (llave: string): string => (llave.endsWith('.png') ? 'products' : BUCKET);

/**
 * El mismo limite que el bucket, comprobado ANTES de mandar los bytes.
 *
 * Del otro lado Storage devuelve un 413 despues de subir el archivo entero;
 * aca se corta antes de gastar la conexion del negocio, que en Bagaces no
 * sobra.
 */
export const MAXIMO_BYTES = 2 * 1024 * 1024;

/**
 * Lo minimo que hace falta de la replica para mirar el catalogo.
 *
 * Escrito aca y no importado del SDK para que este modulo no dependa de
 * `sync/replica.ts`: el trabajo diario de alla ya depende de estas fotos, y
 * las dos direcciones juntas serian un ciclo.
 */
export interface BaseQueSeMira {
  watch: (
    sql: string,
    parametros: unknown[],
    manejador: { onResult: (r: { array: unknown[] }) => void; onError?: (e: Error) => void },
    opciones?: { signal?: AbortSignal; throttleMs?: number }
  ) => void;
}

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
  const normalizada = normalizarReferenciaDeFoto(llave);
  if (normalizada === null) {
    console.error('[fotos] referencia no compatible, no se baja');
    return false;
  }

  const ruta = rutaLocal(carpeta, normalizada);
  if (ruta === null) {
    console.error('[fotos] referencia no compatible, no se baja');
    return false;
  }
  if (await yaEstaEnElDisco(carpeta, normalizada)) return true;

  try {
    await mkdir(carpeta, { recursive: true });

    const bucket = bucketDeFoto(normalizada);
    const objeto = normalizada.slice('products/'.length);
    const respuesta = await fetch(
      `${destino.supabaseUrl}/storage/v1/object/${bucket}/${encodeURIComponent(objeto)}`,
      { headers: { apikey: destino.anonKey, Authorization: `Bearer ${token}` } }
    );
    if (!respuesta.ok) {
      console.error('[fotos] no se pudo bajar', normalizada, respuesta.status);
      return false;
    }

    const bytes = new Uint8Array(await respuesta.arrayBuffer());
    if (bytes.length === 0) return false;

    const parcial = `${ruta}.parcial`;
    await writeFile(parcial, bytes);
    await rename(parcial, ruta);
    return true;
  } catch (causa) {
    console.error('[fotos] fallo bajando', normalizada, causa);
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
  const normalizadas: string[] = [];
  let fallaron = 0;
  for (const llave of new Set(llaves)) {
    const normalizada = normalizarReferenciaDeFoto(llave);
    if (normalizada === null) {
      console.error('[fotos] referencia no compatible, no se baja');
      fallaron += 1;
    } else {
      normalizadas.push(normalizada);
    }
  }

  for (const llave of new Set(normalizadas)) {
    if (await yaEstaEnElDisco(carpeta, llave)) continue;
    if (await bajarSiFalta(destino, token, carpeta, llave)) bajadas += 1;
    else fallaron += 1;
  }

  return { bajadas, fallaron };
}

/* ==========================================================================
   LA RECOLECCION: sacar del bucket lo que ya no usa nadie.

   El plan de Supabase da poco almacenamiento, asi que una foto reemplazada no
   puede quedarse ocupando espacio para siempre. Pero tampoco se borra a
   ciegas: se PREGUNTA PRIMERO cuales llaves existen todavia en las columnas
   `image_url` DEL SERVIDOR, y se borra lo que no aparece en ninguna.

   Esa vuelta de mas es lo que lo hace seguro con el offline. Un borrado
   inmediato al cambiar la foto tendria este agujero: el UPDATE de la fila
   viaja por la cola, y si se quedara ahi —o si terminara en el buzon— el
   servidor seguiria apuntando a la llave vieja que acabamos de borrar, y la
   foto desapareceria en TODAS las PC. Preguntando primero, mientras la fila
   diga la llave vieja, la llave vieja se queda.

   Y de paso limpia lo que un borrado inmediato nunca veria: la foto que
   alguien subio y despues cancelo el formulario.
   ========================================================================== */

/**
 * Cuantas llaves se piden por vuelta. La API de Storage pagina, y sin
 * paginacion una lista de mas de 100 se leeria como "las otras no las usa
 * nadie" — que es como se borra un catalogo entero.
 */
const POR_PAGINA = 100;

/** Tope de vueltas. Con ~50 productos sobra; existe para no girar sin fin. */
const PAGINAS_MAXIMAS = 50;

/**
 * EL PERIODO DE GRACIA.
 *
 * Una foto recien subida todavia no tiene fila que la nombre: entre el POST a
 * Storage y el UPDATE de `products` pasan segundos, y en el medio la
 * recoleccion la veria huerfana. Una hora es holgado y no cuesta nada — lo
 * que se demora en borrarse son 30 KB.
 */
export const GRACIA_MS = 60 * 60_000;

export interface FotoDelBucket {
  llave: string;
  creadaEn: number;
}

/**
 * Cuales sobran. PURA, que es lo importante: la decision de borrar se prueba
 * con un `expect` y no contra un bucket de verdad.
 *
 * `referenciadas` es `null` cuando no se pudo preguntar, y ahi NO sobra
 * ninguna. Falla cerrada, igual que `sePuedeCerrar` con el arqueo: no saber no
 * es lo mismo que "no la usa nadie", y confundirlos borra el menu.
 */
export function cualesSobran(
  enElBucket: readonly FotoDelBucket[],
  referenciadas: readonly string[] | null,
  ahora: number = Date.now(),
  gracia: number = GRACIA_MS
): string[] {
  if (referenciadas === null) return [];
  const enUso = new Set(referenciadas);
  return enElBucket
    .filter((f) => !enUso.has(f.llave))
    .filter((f) => ahora - f.creadaEn >= gracia)
    .map((f) => f.llave);
}

interface FilaDeStorage {
  name?: unknown;
  created_at?: unknown;
}

/** Lo que hay en el bucket, con su fecha. `null` si no se pudo listar. */
export async function listarFotos(
  destino: DestinoDeFotos,
  token: string
): Promise<FotoDelBucket[] | null> {
  const todas: FotoDelBucket[] = [];

  for (let pagina = 0; pagina < PAGINAS_MAXIMAS; pagina += 1) {
    let filas: FilaDeStorage[];
    try {
      const respuesta = await fetch(`${destino.supabaseUrl}/storage/v1/object/list/${BUCKET}`, {
        method: 'POST',
        headers: {
          apikey: destino.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          prefix: 'products',
          limit: POR_PAGINA,
          offset: pagina * POR_PAGINA,
          sortBy: { column: 'created_at', order: 'asc' }
        })
      });
      if (!respuesta.ok) {
        console.error('[fotos] no se pudo listar el bucket', respuesta.status);
        return null;
      }
      filas = (await respuesta.json()) as FilaDeStorage[];
    } catch (causa) {
      console.error('[fotos] fallo listando el bucket', causa);
      return null;
    }

    for (const fila of filas) {
      const nombre = typeof fila.name === 'string' ? fila.name : '';
      // El `.emptyFolderPlaceholder` que crea la consola de Supabase y
      // cualquier otra cosa que no tenga la forma de una foto nuestra: no se
      // tocan. Lo que este archivo puede borrar es exactamente lo que este
      // archivo sabe crear.
      const llave = `products/${nombre}`;
      if (!RUTA_DE_FOTO.test(llave)) continue;

      const creada = Date.parse(typeof fila.created_at === 'string' ? fila.created_at : '');
      todas.push({ llave, creadaEn: Number.isNaN(creada) ? Date.now() : creada });
    }

    if (filas.length < POR_PAGINA) return todas;
  }

  // Se acabaron las vueltas y todavia habia mas. Devolver lo leido diria que
  // el resto no lo usa nadie, asi que no se devuelve nada.
  console.error('[fotos] el bucket tiene mas paginas de las esperadas: no se recolecta');
  return null;
}

/** Borra una foto del bucket. Devuelve si el servidor la dio por borrada. */
export async function borrarFoto(
  destino: DestinoDeFotos,
  token: string,
  llave: string
): Promise<boolean> {
  if (!RUTA_DE_FOTO.test(llave)) return false;
  try {
    const respuesta = await fetch(
      `${destino.supabaseUrl}/storage/v1/object/${BUCKET}/${llave}`,
      {
        method: 'DELETE',
        headers: { apikey: destino.anonKey, Authorization: `Bearer ${token}` }
      }
    );
    if (!respuesta.ok) {
      console.error('[fotos] no se pudo borrar', llave, respuesta.status);
      return false;
    }
    return true;
  } catch (causa) {
    console.error('[fotos] fallo borrando', llave, causa);
    return false;
  }
}

export interface Recoleccion {
  miradas: number;
  borradas: number;
  fallaron: number;
}

/**
 * Recolecta: borra del bucket lo que ninguna fila nombra.
 *
 * `referenciadas` sale del SERVIDOR, no de la replica. Con la replica local
 * bastaria un catalogo que todavia no bajo entero para que la recoleccion
 * decidiera que ninguna foto se usa.
 *
 * Tambien borra la copia local de lo que saco: es una cache de algo que ya no
 * existe.
 */
export async function recolectarFotos(
  destino: DestinoDeFotos,
  token: string,
  carpeta: string,
  referenciadas: readonly string[] | null,
  ahora: number = Date.now()
): Promise<Recoleccion> {
  const enElBucket = await listarFotos(destino, token);
  if (enElBucket === null) return { miradas: 0, borradas: 0, fallaron: 0 };

  const sobran = cualesSobran(enElBucket, referenciadas, ahora);
  let borradas = 0;
  let fallaron = 0;

  for (const llave of sobran) {
    if (await borrarFoto(destino, token, llave)) {
      borradas += 1;
      const local = rutaLocal(carpeta, llave);
      if (local !== null) await rm(local, { force: true }).catch(() => undefined);
    } else {
      fallaron += 1;
    }
  }

  return { miradas: enElBucket.length, borradas, fallaron };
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

/** Donde viven las fotos bajadas. Junto a la replica y a la sesion. */
export const CARPETA_DE_FOTOS = 'fotos';

export const carpetaDeFotos = (userData: string): string => join(userData, CARPETA_DE_FOTOS);
