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
import { baseLista } from '../sync/replica.js';
import {
  bajarSiFalta,
  carpetaDeFotos,
  ponerAlDiaLasFotos,
  rutaLocal,
  subirFoto
} from './almacen.js';
import type { DestinoDeFotos } from './almacen.js';

export const ESQUEMA = 'agk-img';

/** El host fijo del esquema. `agk-img://fotos/<uuid>.webp`. */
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
          'Content-Type': 'image/webp',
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
 */
export async function mantenerLasFotosAlDia(): Promise<void> {
  const base = await baseLista();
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
}
