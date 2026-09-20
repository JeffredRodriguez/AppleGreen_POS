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
import { z } from 'zod';
import type { ZodType } from 'zod';

interface PuenteDeDatos {
  suscribir: (nombre: string, parametros?: readonly unknown[]) => Promise<unknown>;
  desuscribir: (nombre: string, parametros?: readonly unknown[]) => Promise<unknown>;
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

/**
 * Los nombres que el proceso principal acepta. Se escriben otra vez aca —y no
 * se importan de `electron/datos/consultas.ts`— porque el renderer no puede
 * ver el codigo del main: son dos procesos distintos y el preload es la unica
 * costura.
 *
 * ES UN ARREGLO Y NO SOLO UN TIPO, y esa es la parte que importa. El tipo hace
 * que una pantalla no pueda pedir un nombre que no este en ESTA lista, pero no
 * dice nada del otro lado: un nombre escrito aca y no en `CONSULTAS` compila
 * perfecto y falla al abrir la pantalla, con un 'consulta-desconocida' que
 * nadie ve hasta que alguien entra. Con el arreglo, un test compara los dos
 * conjuntos —la misma costura que `VIEWS` y `AREAS`— y el desajuste rompe el
 * build.
 */
export const NOMBRES_DE_CONSULTA = [
  'categorias',
  'productos',
  'gruposDeVariantes',
  'variantes',
  'ordenesDelDia',
  'cuentasAbiertas',
  'ticketDeLaOrden',
  'historialDeLaOrden',
  'promociones',
  'ventasPorDia',
  'pagosPorMetodo',
  'productosVendidos',
  'ventasPorEmpleado',
  'descuentosPorMotivo',
  'turnoAbierto',
  'turnosCerrados',
  'movimientosDelTurno',
  'efectivoDelTurno',
  'huerfanasDelDia',
  'empleados',
  'recordatorios'
] as const;

export type NombreDeConsulta = (typeof NOMBRES_DE_CONSULTA)[number];

/**
 * LO QUE DEVUELVE UNA CONSULTA QUE CUENTA O SUMA.
 *
 * `SELECT count(*)` y `SELECT sum(...)` devuelven UNA fila con UN numero, y del
 * otro lado del puente ya viene desenvuelto. Vive acá y no en cada pantalla
 * porque es una forma del puente, no de ninguna vista.
 */
export const UN_NUMERO = z.number().int();

/** El mismo arreglo siempre: uno nuevo por render reiniciaria el efecto. */
const SIN_PARAMETROS: readonly unknown[] = [];

export interface OpcionesDeConsulta {
  /**
   * NO PREGUNTAR TODAVIA.
   *
   * Para lo que se monta ANTES de que haya con que contestar: el cromo existe
   * desde la pantalla del PIN, y ahi la replica ni siquiera se encendio —se
   * enciende al entrar—. Sin esto, esa consulta gasta sus quince intentos
   * contra una base que nadie pidio abrir, se rinde, y despues del login ya no
   * vuelve a preguntar: el efecto no tiene por que correr de nuevo.
   */
  pausada?: boolean;
}

const SIN_OPCIONES: OpcionesDeConsulta = {};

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

/**
 * CUANTAS VECES SE VUELVE A PREGUNTAR POR LA REPLICA, Y CADA CUANTO.
 *
 * Seis segundos en total. Abrir la replica es abrir un SQLite y aplicarle los
 * pragmas, asi que en la practica contesta al primer o segundo intento; el
 * resto del margen es para una PC lenta con el disco ocupado.
 */
export const REINTENTOS_POR_REPLICA = 15;
export const ESPERA_ENTRE_INTENTOS_MS = 400;

export type Seguimiento = { que: 'reintentar' } | { que: 'rendirse'; motivo: string };

/**
 * QUE HACER CUANDO EL MAIN CONTESTA QUE NO.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * 'sin-replica' NO ES UN ERROR: ES UN "TODAVIA NO".
 *
 * La replica se abre al ENTRAR y abrirla tarda, asi que hay un hueco en el que
 * la sesion ya existe y la base no. Una consulta que cae ahi recibia
 * 'sin-replica' y se quedaba asi PARA SIEMPRE: el efecto no se vuelve a correr
 * solo, y de este lado no llega ninguna señal de que la base ya abrio. La
 * unica forma de enterarse es volver a preguntar.
 *
 * Los otros motivos no se reintentan, y esa mitad importa igual: una consulta
 * que no existe o un parametro invalido son bugs del programa, no estados
 * pasajeros. Repetirlos quince veces los esconde en vez de mostrarlos.
 * ──────────────────────────────────────────────────────────────────────────
 */
export function comoSeguir(motivo: unknown, intento: number): Seguimiento {
  if (motivo === 'sin-replica') {
    if (intento < REINTENTOS_POR_REPLICA) return { que: 'reintentar' };
    return { que: 'rendirse', motivo: 'La base local todavía no abrió.' };
  }
  return { que: 'rendirse', motivo: 'No se pudo hacer esa consulta.' };
}

/** Lo que manda el main cuando algo cambio. */
interface Aviso {
  nombre?: unknown;
  parametros?: unknown;
  filas?: unknown;
}

/**
 * Mira una consulta y se vuelve a pintar cuando cambia.
 *
 * El motor de sync baja el catalogo en segundo plano; sin esto, la pantalla
 * mostraria lo que habia al abrirla y el producto que otra PC acaba de crear
 * no aparece hasta que alguien navegue a otro lado y vuelva.
 */
export function useConsulta<T>(
  nombre: NombreDeConsulta,
  /*
   * `ZodType<T, T>` —entrada IGUAL a salida— y no `ZodType<T>`, que es el
   * candado que impide repetir el peor bug que tuvo este puente.
   *
   * ────────────────────────────────────────────────────────────────────────
   * LA MISMA FILA SE VALIDA DOS VECES, EN DOS PROCESOS, CON DOS SCHEMAS.
   *
   * El main la lee de SQLite y la valida con el schema de la FILA, que además
   * la transforma al dominio: `{ device_id, seq }` entra y `{ numero }` sale.
   * Lo que cruza el IPC es esa salida, y acá se vuelve a validar — porque lo
   * que cruza una frontera se valida (README 11).
   *
   * Pasarle acá el schema de la fila parece lo natural y es exactamente lo que
   * no funciona: espera `device_id`, recibe `numero`, y descarta TODAS las
   * filas. La pantalla queda vacía, sin ningún error visible, con un mensaje
   * en la consola que nadie mira. El tablero de órdenes estuvo así desde F4, y
   * la caja decía "cerrada" con la caja abierta.
   *
   * Un schema con `transform` tiene entrada distinta de la salida, así que ya
   * no compila. Uno de dominio —o uno de fila que no transforma nada, como los
   * de los reportes— sí.
   * ────────────────────────────────────────────────────────────────────────
   */
  fila: ZodType<T, T>,
  parametros: readonly unknown[] = SIN_PARAMETROS,
  opciones: OpcionesDeConsulta = SIN_OPCIONES
): Consulta<T> {
  const [consulta, setConsulta] = useState<Consulta<T>>({ estado: 'cargando' });
  /** Cuantas veces ya se volvio a preguntar por la replica (`comoSeguir`). */
  const [intento, setIntento] = useState(0);
  const pausada = opciones.pausada ?? false;

  /*
   * LOS PARAMETROS ENTRAN AL EFECTO COMO TEXTO.
   *
   * Un arreglo nuevo en cada render —`['2026-09-02']` escrito en el JSX— es una
   * dependencia distinta cada vez, y el efecto se desuscribiria y volveria a
   * suscribirse en bucle. Comparados por su serializacion, dos listas con los
   * mismos valores son la misma.
   */
  const firma = JSON.stringify(parametros);

  useEffect(() => {
    if (pausada) {
      // 'cargando' y no 'sin-datos': no se intento nada, asi que no hay nada
      // que decir. El objeto de antes se reusa para no repintar por gusto.
      setConsulta((antes) => (antes.estado === 'cargando' ? antes : { estado: 'cargando' }));
      // Y la cuenta vuelve a cero: al despausar se empieza de nuevo, no con
      // los intentos gastados de la sesion anterior.
      setIntento(0);
      return undefined;
    }

    const p = puente();
    if (p === undefined) {
      setConsulta({ estado: 'sin-datos', motivo: 'No hay proceso principal detrás.' });
      return undefined;
    }

    let vivo = true;
    /** El reintento programado, si quedo uno. Se cancela al desmontar. */
    let devuelta: ReturnType<typeof globalThis.setTimeout> | undefined;

    /**
     * UNA FILA DESCARTADA ACA NO ES UN DATO RARO: ES UN BUG, Y SE VE.
     *
     * Del otro lado, `leerFilas` descarta la fila rota y sigue a proposito —un
     * producto con una columna extraña no puede dejar el catalogo en blanco—.
     * Acá es al reves: lo que llega ya lo validó el main, asi que si este
     * schema lo rechaza es que los dos no dicen lo mismo. Y eso, callado,
     * produce lo peor: una pantalla vacia, sin error, con la base llena.
     *
     * Paso dos veces. Se prefiere una pantalla que dice que algo anda mal.
     */
    const leer = (filas: unknown): T[] | string => {
      const crudas = Array.isArray(filas) ? filas : [];
      const buenas: T[] = [];
      for (const cruda of crudas) {
        const leida = fila.safeParse(cruda);
        if (!leida.success) {
          console.error('[datos] el proceso principal mando una fila inesperada', leida.error);
          return `Los datos de '${nombre}' no tienen la forma que esta pantalla espera.`;
        }
        buenas.push(leida.data);
      }
      return buenas;
    };

    const poner = (filas: unknown): void => {
      const leidas = leer(filas);
      setConsulta(
        typeof leidas === 'string'
          ? { estado: 'sin-datos', motivo: leidas }
          : { estado: 'listo', filas: leidas }
      );
    };

    // El oyente se enchufa ANTES de pedir la suscripcion: al reves, un cambio
    // que llegue entre las dos lineas se pierde y la pantalla queda vieja
    // hasta el proximo.
    const desenchufar = p.alCambiar((aviso) => {
      if (!vivo) return;
      const { nombre: cual, parametros: suyos, filas } = (aviso ?? {}) as Aviso;
      // El nombre no alcanza: dos pantallas pueden estar mirando la MISMA
      // consulta con distinto argumento —el ticket de dos ordenes— y sin
      // comparar los parametros cada una se quedaria con las filas de la otra.
      if (cual !== nombre || JSON.stringify(suyos ?? []) !== firma) return;
      poner(filas);
    });

    void p
      .suscribir(nombre, JSON.parse(firma) as unknown[])
      .then((respuesta) => {
        if (!vivo) return;
        const r = respuesta as { ok?: unknown; filas?: unknown; motivo?: unknown };
        if (r.ok !== true) {
          const sigue = comoSeguir(r.motivo, intento);
          if (sigue.que === 'reintentar') {
            // Se queda en 'cargando' mientras tanto: lo cierto es que todavia
            // no hay datos, no que no los haya.
            devuelta = globalThis.setTimeout(() => {
              if (vivo) setIntento((n) => n + 1);
            }, ESPERA_ENTRE_INTENTOS_MS);
            return;
          }
          setConsulta({ estado: 'sin-datos', motivo: sigue.motivo });
          return;
        }
        poner(r.filas);
      })
      .catch((causa: unknown) => {
        console.error('[datos] no se pudo suscribir a', nombre, causa);
        if (vivo) setConsulta({ estado: 'sin-datos', motivo: 'No se pudo hacer esa consulta.' });
      });

    return () => {
      vivo = false;
      if (devuelta !== undefined) globalThis.clearTimeout(devuelta);
      desenchufar();
      void p.desuscribir(nombre, JSON.parse(firma) as unknown[]);
    };
  }, [nombre, fila, firma, pausada, intento]);

  return consulta;
}

/**
 * `numero` solo viene al cobrar: es el numero VISIBLE de la orden —`K1-042`—,
 * y lo asigna el proceso principal adentro de la transaccion que la escribe.
 * Sin el, el mostrador no tiene como decir a quien llamar.
 */
export type ResultadoDeEscritura =
  | { ok: true; numero?: string }
  | { ok: false; motivo: string };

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
    const r = (await p.escribir(operacion)) as {
      ok?: unknown;
      motivo?: unknown;
      numero?: unknown;
    };
    if (r.ok === true) {
      return typeof r.numero === 'string' ? { ok: true, numero: r.numero } : { ok: true };
    }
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

/* ==========================================================================
   LA IMPRESION.

   Cuatro verbos y ninguno es "imprimir esta orden nueva": eso lo dispara el
   proceso principal cuando la venta queda escrita. Si la pantalla pudiera
   pedirlo, un ticket podria salir sin que exista la orden detras.
   ========================================================================== */

interface PuenteDeImpresion {
  estadoDeImpresion: () => Promise<unknown>;
  elegirImpresora: (tipo: string) => Promise<unknown>;
  reimprimir: (ordenId: string) => Promise<unknown>;
  abrirLosTickets: () => Promise<unknown>;
}

function impresion(): PuenteDeImpresion | undefined {
  const enGlobal = (globalThis as { agk?: unknown }).agk;
  if (typeof enGlobal !== 'object' || enGlobal === null) return undefined;
  if (typeof (enGlobal as PuenteDeImpresion).estadoDeImpresion !== 'function') return undefined;
  return enGlobal as PuenteDeImpresion;
}

export interface EstadoDeImpresion {
  tipo: string;
  nombre: string;
  esperando: number;
  carpeta: string;
  /** Las que ve el sistema. Vacío significa que no hay ninguna instalada. */
  impresoras: string[];
}

/** `undefined` en el navegador: el banco no imprime. */
export async function estadoDeImpresion(): Promise<EstadoDeImpresion | undefined> {
  const p = impresion();
  if (p === undefined) return undefined;
  try {
    const r = (await p.estadoDeImpresion()) as Partial<EstadoDeImpresion>;
    return {
      tipo: typeof r.tipo === 'string' ? r.tipo : 'ninguna',
      nombre: typeof r.nombre === 'string' ? r.nombre : 'Sin impresora',
      esperando: typeof r.esperando === 'number' ? r.esperando : 0,
      carpeta: typeof r.carpeta === 'string' ? r.carpeta : '',
      impresoras: Array.isArray(r.impresoras)
        ? r.impresoras.filter((i): i is string => typeof i === 'string')
        : []
    };
  } catch (causa) {
    console.error('[impresion] no se pudo leer el estado', causa);
    return undefined;
  }
}

export async function elegirImpresora(tipo: string): Promise<ResultadoDeEscritura> {
  const p = impresion();
  if (p === undefined) return { ok: false, motivo: 'No hay proceso principal detrás.' };
  try {
    const r = (await p.elegirImpresora(tipo)) as { ok?: unknown; motivo?: unknown };
    if (r.ok === true) return { ok: true };
    return {
      ok: false,
      motivo: typeof r.motivo === 'string' ? r.motivo : 'No se pudo cambiar la impresora.'
    };
  } catch (causa) {
    console.error('[impresion] no se pudo elegir', causa);
    return { ok: false, motivo: 'No se pudo cambiar la impresora.' };
  }
}

/** Vuelve a mandar el ticket GUARDADO con la orden, no uno recalculado. */
export async function reimprimir(ordenId: string): Promise<ResultadoDeEscritura> {
  const p = impresion();
  if (p === undefined) return { ok: false, motivo: 'La impresión necesita la aplicación.' };
  try {
    const r = (await p.reimprimir(ordenId)) as { ok?: unknown; motivo?: unknown };
    if (r.ok === true) return { ok: true };
    return {
      ok: false,
      motivo: typeof r.motivo === 'string' ? r.motivo : 'No se pudo reimprimir.'
    };
  } catch (causa) {
    console.error('[impresion] no se pudo reimprimir', causa);
    return { ok: false, motivo: 'No se pudo reimprimir.' };
  }
}

export function abrirLosTickets(): void {
  void impresion()?.abrirLosTickets();
}
