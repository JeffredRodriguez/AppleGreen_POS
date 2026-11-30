import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bajarSiFalta, GRACIA_MS, cualesSobran, pareceWebp, rutaLocal } from './almacen.js';
import type { FotoDelBucket } from './almacen.js';

/**
 * LAS FOTOS, sin red y sin disco (TESTING capa 4).
 *
 * Las tres funciones que se prueban aca son las tres que pueden hacer daño:
 * una decide QUE SE BORRA del bucket, otra decide DONDE SE ESCRIBE en el disco
 * de la PC, y la tercera es lo unico que separa un webp de cualquier otra cosa
 * con la etiqueta de un webp.
 */

const LLAVE = 'products/01930000-5555-7000-8000-000000000001.webp';
const OTRA = 'products/01930000-5555-7000-8000-000000000002.webp';

const foto = (llave: string, creadaEn: number): FotoDelBucket => ({ llave, creadaEn });

/** Un webp de verdad empieza con RIFF y trae WEBP en el octavo byte. */
const webp = (): Uint8Array => {
  const bytes = new Uint8Array(12);
  for (const [i, c] of [...'RIFF'].entries()) bytes[i] = c.charCodeAt(0);
  for (const [i, c] of [...'WEBP'].entries()) bytes[8 + i] = c.charCodeAt(0);
  return bytes;
};

describe('cuales sobran en el bucket', () => {
  const ahora = 1_700_000_000_000;
  const vieja = ahora - GRACIA_MS - 1;

  it('sobra la que ninguna fila nombra', () => {
    expect(cualesSobran([foto(LLAVE, vieja)], [OTRA], ahora)).toEqual([LLAVE]);
  });

  it('no sobra la que si esta en uso', () => {
    expect(cualesSobran([foto(LLAVE, vieja)], [LLAVE], ahora)).toEqual([]);
  });

  /**
   * FALLA CERRADA, y es la regla que evita borrar el menu entero. `null` es
   * "no se pudo preguntar", que NO es lo mismo que "no la usa nadie" — la
   * misma distincion que hace `sePuedeCerrar` con el arqueo.
   */
  it('si no se pudo preguntar, no sobra ninguna', () => {
    expect(cualesSobran([foto(LLAVE, vieja), foto(OTRA, vieja)], null, ahora)).toEqual([]);
  });

  /**
   * Entre el POST a Storage y el UPDATE de la fila pasan segundos: sin gracia,
   * la recoleccion borraria la foto que alguien acaba de subir.
   */
  it('una foto recien subida no sobra aunque nadie la nombre todavia', () => {
    expect(cualesSobran([foto(LLAVE, ahora - 5_000)], [], ahora)).toEqual([]);
  });

  it('pasada la gracia, ya sobra', () => {
    expect(cualesSobran([foto(LLAVE, vieja)], [], ahora)).toEqual([LLAVE]);
  });

  it('justo en el borde de la gracia ya cuenta', () => {
    expect(cualesSobran([foto(LLAVE, ahora - GRACIA_MS)], [], ahora)).toEqual([LLAVE]);
  });

  it('un bucket vacio no da trabajo', () => {
    expect(cualesSobran([], [LLAVE], ahora)).toEqual([]);
  });
});

describe('de la llave al archivo del disco', () => {
  /**
   * ESTO ES SEGURIDAD. La llave viene de una columna que baja del servidor, o
   * sea de afuera, y se convierte en un nombre de archivo.
   */
  it('rechaza cualquier cosa con .. adentro', () => {
    expect(rutaLocal('C:/cache', 'products/../../sesion.dat')).toBeNull();
    expect(rutaLocal('C:/cache', '../fuera.webp')).toBeNull();
  });

  it('rechaza una carpeta que no es products/', () => {
    expect(rutaLocal('C:/cache', 'otra/01930000-5555-7000-8000-000000000001.webp')).toBeNull();
  });

  it('acepta una llave con forma buena y se queda con el nombre', () => {
    const ruta = rutaLocal('C:/cache', LLAVE);
    expect(ruta).not.toBeNull();
    expect(ruta).toContain('01930000-5555-7000-8000-000000000001.webp');
    expect(ruta).not.toContain('products');
  });
});

describe('descarga de fotos png del bucket nuevo', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('resuelve una URL firmada al objeto privado sin reenviar su token', async () => {
    const carpeta = await mkdtemp(join(tmpdir(), 'agk-fotos-'));
    const respuesta = new Uint8Array([1, 2, 3]);
    const pedir = vi.fn(async () => new Response(respuesta));
    vi.stubGlobal('fetch', pedir);

    try {
      const bajada = await bajarSiFalta(
        { supabaseUrl: 'https://hmxpdvvppopwhdgvlprg.supabase.co', anonKey: 'anon' },
        'sesion',
        carpeta,
        'https://hmxpdvvppopwhdgvlprg.supabase.co/storage/v1/object/sign/products/3.png?token=secreto'
      );

      expect(bajada).toBe(true);
      expect(pedir).toHaveBeenCalledWith(
        'https://hmxpdvvppopwhdgvlprg.supabase.co/storage/v1/object/products/3.png',
        { headers: { apikey: 'anon', Authorization: 'Bearer sesion' } }
      );
      expect(await readFile(join(carpeta, '3.png'))).toEqual(Buffer.from(respuesta));
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  });
});

describe('si parece un webp', () => {
  it('acepta los bytes de un webp', () => {
    expect(pareceWebp(webp())).toBe(true);
  });

  /** Un png con el Content-Type cambiado a mano: Storage mira la etiqueta. */
  it('rechaza cualquier otra cosa', () => {
    expect(pareceWebp(new Uint8Array(12))).toBe(false);
  });

  it('rechaza algo demasiado corto para saberlo', () => {
    expect(pareceWebp(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBe(false);
  });
});
