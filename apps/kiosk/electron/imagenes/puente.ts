/**
 * LAS FOTOS, ENCHUFADAS: un esquema propio para verlas y un canal para subirlas.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE UN ESQUEMA `agk-img://` Y NO `file://`.
 *
 * La politica de contenido de esta app es `default-src 'self'` (main/index.ts),
 * y eso deja fuera a `file://` — con razon: permitirlo abriria el disco entero
 * al proceso que carga codigo de la red. Las otras dos salidas son peores:
 *
 *   - mandar los bytes por IPC y armar un blob por producto obliga a la
 *     pantalla a administrar y liberar URLs a mano, y una lista de cincuenta
 *     productos las crea y las tira en cada render;
 *   - un `data:` por foto mete ~40 KB de base64 en el HTML de cada tarjeta.
 *
 * Con un esquema propio, `<img src="agk-img://fotos/xxx.webp">` funciona como
 * cualquier imagen: el navegador la cachea, la reusa y la olvida solo. Y lo
 * que el esquema puede servir es UNA carpeta y nada mas.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { readFile } from 'node:fs/promises';
import { app, ipcMain, protocol } from 'electron';
import { sesionUtilizable } from '../auth/refrescar.js';
import type { BaseQueSeMira } from './almacen.js';
import {
  bajarSiFalta,
  carpetaDeFotos,
  ponerAlDiaLasFotos,
  recolectarFotos,
  rutaLocal,
  subirFoto
} from './almacen.js';
import type { DestinoDeFotos } from './almacen.js';

export const ESQUEMA = 'agk-img';

/** El host fijo del esquema. */
const HOST = 'fotos';

/**
 * Hay que declararlo ANTES de `app.whenReady()`, o el esquema queda sin los
 * privilegios y el navegador lo trata como un origen opaco: la imagen no
 * carga y la consola dice que el esquema no es seguro.
 */
export function declararElEsquemaDeFotos(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ESQUEMA,
      privileges: {
        // `standard` para que la URL se parsee con host y ruta; `secure` para
        // que no cuente como contenido mixto adentro de la pagina.
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true
      }
    }
  ]);
}

function destino(): DestinoDeFotos | null {
  const supabaseUrl = process.env['SUPABASE_URL'] ?? '';
  const anonKey = process.env['SUPABASE_ANON_KEY'] ?? '';
  if (supabaseUrl === '' || anonKey === '') return null;
  return { supabaseUrl, anonKey };
}

/**
 * Sirve la carpeta de fotos y nada mas.
 *
 * `rutaLocal` es quien decide: reconstruye el nombre desde cero y comprueba
 * que caiga adentro de la carpeta. Una peticion a
 * `agk-img://fotos/../../sesion.dat` no encuentra por donde salir, porque de
 * la ruta pedida solo sobrevive el ultimo tramo.
 */
export function abrirElEsquemaDeFotos(): void {
  const carpeta = carpetaDeFotos(app.getPath('userData'));

  protocol.handle(ESQUEMA, async (peticion) => {
    const url = new URL(peticion.url);
    if (url.host !== HOST) return new Response('no', { status: 404 });

    const archivo = rutaLocal(carpeta, `products${url.pathname}`);
    if (archivo === null) return new Response('no', { status: 404 });

    try {
      const bytes = await readFile(archivo);
      return new Response(bytes, {
        headers: {
          'Content-Type': archivo.endsWith('.png') ? 'image/png' : 'image/webp',
          // Es un archivo inmutable: su nombre lleva un uuid distinto por cada
          // foto, asi que nunca cambia de contenido.
          'Cache-Control': 'public, max-age=31536000, immutable'
        }
      });
    } catch {
      // Todavia no bajo. Es un estado normal, no un error: la foto llega
      // cuando haya red, y mientras tanto la tarjeta muestra su hueco.
      return new Response('todavia no', { status: 404 });
    }
  });
}

/* ==========================================================================
   SUBIR.
   ========================================================================== */

export type ResultadoDeFoto =
  | { ok: true; llave: string }
  | { ok: false; motivo: string };

export function abrirElPuenteDeFotos(): void {
  ipcMain.handle('fotos:subir', async (_evento, bytes: unknown): Promise<ResultadoDeFoto> => {
    if (!(bytes instanceof Uint8Array)) {
      return { ok: false, motivo: 'Eso no son los bytes de una imagen.' };
    }

    const a = destino();
    if (a === null) return { ok: false, motivo: 'Falta la configuración del servidor.' };

    // SUBIR NECESITA INTERNET, y se dice con esas palabras. Guardar la foto en
    // local y reintentarla despues seria una cola de adjuntos entera; el
    // producto se puede crear sin foto y ponersela cuando vuelva la red, que
    // es lo que hace el dueño una vez, cargando el menu.
    const sesion = await sesionUtilizable(a.supabaseUrl, a.anonKey);
    if (sesion === null) {
      return { ok: false, motivo: 'Para subir la foto hace falta internet.' };
    }

    const subida = await subirFoto(a, sesion.accessToken, bytes);
    if (!subida.ok) return subida;

    // Se deja bajada de una vez: la PC que la subio no tiene por que volver a
    // pedirsela al servidor para verla.
    await bajarSiFalta(
      a,
      sesion.accessToken,
      carpetaDeFotos(app.getPath('userData')),
      subida.llave
    );

    return subida;
  });
}

/* ==========================================================================
   Y MANTENER LA CACHE AL DIA, SOLA.
   ========================================================================== */

/** El freno: una bajada del catalogo toca muchas filas seguidas. */
const FRENO_MS = 1000;

let mirando: AbortController | null = null;

/**
 * Baja las fotos que falten, y vuelve a hacerlo cada vez que el catalogo
 * cambia.
 *
 * Vive del lado del main y no de la pantalla a proposito: las fotos tienen que
 * estar en el disco ANTES de que alguien abra el catalogo sin red. Si la
 * descarga dependiera de que la pantalla se muestre, la PC que paso el dia en
 * "Tomar orden" llegaria al corte sin ninguna.
 *
 * LA BASE SE RECIBE, no se importa. Este modulo no puede depender de
 * `sync/replica.ts` porque el trabajo diario de alla ya depende de aca: seria
 * un ciclo, y depcruise lo rechaza con razon —es exactamente el enredo que la
 * regla existe para evitar (README 3)—. Quien las junta es `main/index.ts`.
 */
export async function mantenerLasFotosAlDia(base: BaseQueSeMira | null): Promise<void> {
  const a = destino();
  if (base === null || a === null) return;

  mirando?.abort();
  mirando = new AbortController();

  const carpeta = carpetaDeFotos(app.getPath('userData'));
  const SQL = 'SELECT image_url FROM products WHERE image_url IS NOT NULL';

  let corriendo = false;
  const ponerAlDia = async (filas: readonly { image_url: string | null }[]): Promise<void> => {
    if (corriendo) return; // una vuelta por vez: bajar es lento y la red es una
    corriendo = true;
    try {
      const sesion = await sesionUtilizable(a.supabaseUrl, a.anonKey);
      if (sesion === null) return; // sin red no hay nada que hacer, y no es un error

      const llaves = filas.map((f) => f.image_url).filter((l): l is string => l !== null);
      const r = await ponerAlDiaLasFotos(a, sesion.accessToken, carpeta, llaves);
      if (r.bajadas > 0 || r.fallaron > 0) {
        console.log('[fotos] al dia:', r.bajadas, 'bajadas,', r.fallaron, 'sin poder bajar');
      }
    } finally {
      corriendo = false;
    }
  };

  base.watch(
    SQL,
    [],
    {
      onResult: (resultado) => {
        void ponerAlDia(resultado.array as { image_url: string | null }[]);
      },
      onError: (causa) => console.error('[fotos] fallo el vigilante del catalogo', causa)
    },
    { signal: mirando.signal, throttleMs: FRENO_MS }
  );
}

export function pararLasFotos(): void {
  mirando?.abort();
  mirando = null;
  if (recogerDespues !== null) {
    clearTimeout(recogerDespues);
    recogerDespues = null;
  }
}

/* ==========================================================================
   Y SACAR DEL BUCKET LO QUE YA NO USA NADIE.
   ========================================================================== */

/**
 * Las llaves que el SERVIDOR dice que estan en uso, o `null` si no se pudo
 * preguntar.
 *
 * Del servidor y no de la replica: con la replica bastaria un catalogo que
 * todavia no bajo entero para que la recoleccion decidiera que ninguna foto se
 * usa. Ademas incluye las de los productos BORRADOS —no filtra por
 * `deleted_at`—, porque restaurar un producto tiene que devolverle su foto.
 */
async function llavesEnUso(
  destino: DestinoDeFotos,
  token: string
): Promise<string[] | null> {
  try {
    const respuesta = await fetch(
      `${destino.supabaseUrl}/rest/v1/products?select=image_url&image_url=not.is.null&limit=5000`,
      { headers: { apikey: destino.anonKey, Authorization: `Bearer ${token}` } }
    );
    if (!respuesta.ok) {
      console.error('[fotos] no se pudo leer que fotos estan en uso', respuesta.status);
      return null;
    }
    const filas = (await respuesta.json()) as { image_url: string | null }[];
    return filas.map((f) => f.image_url).filter((l): l is string => l !== null);
  } catch (causa) {
    console.error('[fotos] fallo preguntando que fotos estan en uso', causa);
    return null;
  }
}

/**
 * Borra del bucket las fotos que ninguna fila nombra.
 *
 * Nunca lanza y falla cerrada: si no se puede preguntar, no se borra nada.
 */
export async function recogerLasFotosSueltas(): Promise<void> {
  const a = destino();
  if (a === null) return;

  const sesion = await sesionUtilizable(a.supabaseUrl, a.anonKey);
  if (sesion === null) return; // sin red no hay nada que recolectar

  const r = await recolectarFotos(
    a,
    sesion.accessToken,
    carpetaDeFotos(app.getPath('userData')),
    await llavesEnUso(a, sesion.accessToken)
  );

  if (r.borradas > 0 || r.fallaron > 0) {
    console.log('[fotos] recoleccion:', r.borradas, 'borradas de', r.miradas, '—', r.fallaron, 'sin poder borrar');
  }
}

/**
 * CUANTO SE ESPERA DESPUES DE CAMBIAR UNA FOTO.
 *
 * La recoleccion pregunta al servidor cuales llaves siguen en uso, y el UPDATE
 * de `image_url` viaja por la cola de sync: recolectar en el mismo instante
 * veria la llave VIEJA todavia referenciada y no borraria nada. Medio minuto
 * alcanza para que la cola suba una fila con conexion normal.
 *
 * Si no alcanzo —porque no habia red— no se pierde: la proxima foto que se
 * cambie, o el trabajo de cada dia, la recoge igual.
 */
const ESPERA_ANTES_DE_RECOGER_MS = 30_000;

let recogerDespues: ReturnType<typeof setTimeout> | null = null;

/**
 * Programa una recoleccion despues de que alguien toque una foto.
 *
 * Se reprograma en cada llamada: cargar el menu entero cambiando diez fotos
 * seguidas hace UNA recoleccion al final, no diez.
 */
export function recogerLasFotosDespues(): void {
  if (recogerDespues !== null) clearTimeout(recogerDespues);
  recogerDespues = setTimeout(() => {
    recogerDespues = null;
    void recogerLasFotosSueltas();
  }, ESPERA_ANTES_DE_RECOGER_MS);
  // Que este temporizador no sea lo que mantiene viva la app al cerrarla.
  recogerDespues.unref?.();
}
