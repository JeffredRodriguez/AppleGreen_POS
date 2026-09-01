/**
 * LOS DATOS, DEL LADO DE LA PANTALLA.
 *
 * La otra mitad de `electron/datos/`. Lo que cruza el IPC se valida con Zod
 * (README 11), igual que la version y el reloj: el main y el renderer se
 * publican como un solo archivo pero no se recargan a la vez, y un renderer
 * viejo hablando con un main nuevo es un caso real.
 *
 * FUNCIONA SIN ELECTRON. `pnpm app` y el banco corren esto en un navegador,
 * donde `window.agk` no existe: en vez de explotar, la consulta queda en
 * `sin-datos` con su motivo, y las pantallas muestran su vacio.
 */
import { useEffect, useState } from 'react';
import type { ZodType } from 'zod';

interface PuenteDeDatos {
  suscribir: (nombre: string) => Promise<unknown>;
  desuscribir: (nombre: string) => Promise<unknown>;
  alCambiar: (escuchar: (aviso: unknown) => void) => () => void;
  escribir: (operacion: unknown) => Promise<unknown>;
  subirFoto: (bytes: Uint8Array) => Promise<unknown>;
}

function puente(): PuenteDeDatos | undefined {
  const enGlobal = (globalThis as { agk?: unknown }).agk;
  if (typeof enGlobal !== 'object' || enGlobal === null) return undefined;
  if (typeof (enGlobal as PuenteDeDatos).suscribir !== 'function') return undefined;
  return enGlobal as PuenteDeDatos;
}

export type NombreDeConsulta = 'categorias' | 'productos';

/**
 * TRES ESTADOS Y NO DOS.
 *
 * "Cargando" y "no hay nada" tienen que verse distinto. Una lista vacia
 * mientras la base todavia abre es la clase de pantalla que hace que alguien
 * cargue el menu dos veces.
 */
export type Consulta<T> =
  | { estado: 'cargando' }
  | { estado: 'listo'; filas: T[] }
  | { estado: 'sin-datos'; motivo: string };

/** Lo que manda el main cuando algo cambio. */
interface Aviso {
  nombre?: unknown;
  filas?: unknown;
}

/**
 * Mira una consulta y se vuelve a pintar cuando cambia.
 *
 * El motor de sync baja el catalogo en segundo plano; sin esto, la pantalla
 * mostraria lo que habia al abrirla y el producto que otra PC acaba de crear
 * no aparece hasta que alguien navegue a otro lado y vuelva.
 */
export function useConsulta<T>(nombre: NombreDeConsulta, fila: ZodType<T>): Consulta<T> {
  const [consulta, setConsulta] = useState<Consulta<T>>({ estado: 'cargando' });

  useEffect(() => {
    const p = puente();
    if (p === undefined) {
      setConsulta({ estado: 'sin-datos', motivo: 'No hay proceso principal detrás.' });
      return undefined;
    }

    let vivo = true;

    const leer = (filas: unknown): T[] =>
      (Array.isArray(filas) ? filas : []).flatMap((cruda) => {
        const leida = fila.safeParse(cruda);
        if (leida.success) return [leida.data];
        console.error('[datos] el proceso principal mando una fila inesperada', leida.error);
        return [];
      });

    // El oyente se enchufa ANTES de pedir la suscripcion: al reves, un cambio
    // que llegue entre las dos lineas se pierde y la pantalla queda vieja
    // hasta el proximo.
    const desenchufar = p.alCambiar((aviso) => {
      if (!vivo) return;
      const { nombre: cual, filas } = (aviso ?? {}) as Aviso;
      if (cual !== nombre) return;
      setConsulta({ estado: 'listo', filas: leer(filas) });
    });

    void p
      .suscribir(nombre)
      .then((respuesta) => {
        if (!vivo) return;
        const r = respuesta as { ok?: unknown; filas?: unknown; motivo?: unknown };
        if (r.ok !== true) {
          setConsulta({
            estado: 'sin-datos',
            motivo:
              r.motivo === 'sin-replica'
                ? 'La base local todavía no abrió.'
                : 'No se pudo consultar el catálogo.'
          });
          return;
        }
        setConsulta({ estado: 'listo', filas: leer(r.filas) });
      })
      .catch((causa: unknown) => {
        console.error('[datos] no se pudo suscribir a', nombre, causa);
        if (vivo) setConsulta({ estado: 'sin-datos', motivo: 'No se pudo consultar el catálogo.' });
      });

    return () => {
      vivo = false;
      desenchufar();
      void p.desuscribir(nombre);
    };
  }, [nombre, fila]);

  return consulta;
}

export type ResultadoDeEscritura = { ok: true } | { ok: false; motivo: string };

/**
 * Escribe una operacion del catalogo.
 *
 * Nunca lanza: devuelve el motivo. Una pantalla que tiene que envolver cada
 * guardado en un try/catch termina con la mitad de los errores en la consola y
 * la otra mitad en ningun lado.
 */
export async function escribir(operacion: unknown): Promise<ResultadoDeEscritura> {
  const p = puente();
  if (p === undefined) return { ok: false, motivo: 'No hay proceso principal detrás.' };

  try {
    const r = (await p.escribir(operacion)) as { ok?: unknown; motivo?: unknown };
    if (r.ok === true) return { ok: true };
    return { ok: false, motivo: typeof r.motivo === 'string' ? r.motivo : 'No se pudo guardar.' };
  } catch (causa) {
    console.error('[datos] fallo la escritura', causa);
    return { ok: false, motivo: 'No se pudo guardar.' };
  }
}

export type ResultadoDeFoto = { ok: true; llave: string } | { ok: false; motivo: string };

/** Manda los bytes de un webp ya recortado. Devuelve su llave en el bucket. */
export async function subirFoto(bytes: Uint8Array): Promise<ResultadoDeFoto> {
  const p = puente();
  if (p === undefined) return { ok: false, motivo: 'No hay proceso principal detrás.' };

  try {
    const r = (await p.subirFoto(bytes)) as { ok?: unknown; llave?: unknown; motivo?: unknown };
    if (r.ok === true && typeof r.llave === 'string') return { ok: true, llave: r.llave };
    return {
      ok: false,
      motivo: typeof r.motivo === 'string' ? r.motivo : 'No se pudo subir la foto.'
    };
  } catch (causa) {
    console.error('[fotos] fallo la subida', causa);
    return { ok: false, motivo: 'No se pudo subir la foto.' };
  }
}

/**
 * La direccion con la que se ve una foto bajada.
 *
 * `products/xxx.webp` -> `agk-img://fotos/xxx.webp`. El esquema lo sirve el
 * proceso principal desde la carpeta de cache, asi que esto funciona sin red
 * (electron/imagenes/puente.ts).
 *
 * `null` cuando el producto no tiene foto, que es distinto de una foto que no
 * cargo: la pantalla dibuja su hueco en vez de una imagen rota.
 */
export function urlDeFoto(llave: string | null): string | null {
  if (llave === null) return null;
  const archivo = llave.split('/').pop();
  if (archivo === undefined || archivo === '') return null;
  return `agk-img://fotos/${archivo}`;
}
