/**
 * LA REPLICA LOCAL: donde vive y cuando se enciende.
 *
 * El archivo SQLite va en `userData`, junto a la sesion. No en una carpeta
 * temporal ni al lado del ejecutable: en Windows el directorio de instalacion
 * suele ser de solo lectura para el usuario que atiende la caja, y un POS que
 * no puede escribir su base no arranca.
 *
 * CUANDO. Se conecta al ENTRAR y se desconecta al SALIR, no al arrancar el
 * proceso: sin sesion no hay token, y sin token el motor solo acumula intentos
 * fallidos. Ademas, mientras nadie entro no hay nada que subir.
 *
 * `synchronous = FULL` es del criterio 5 del spike —el apagon a media
 * escritura— y el SPIKE.md documenta el tropiezo: el SDK abre un POOL, y los
 * pragmas de SQLite son POR CONEXION. Un `PRAGMA synchronous = FULL` suelto se
 * va a una conexion de lectura cualquiera y no cambia nada donde importa, y NO
 * LANZA NINGUN ERROR: la consulta responde bien y el pragma se aplico de
 * verdad… en la conexion equivocada.
 *
 * El lugar correcto es `initializeConnection`, que el SDK llama al abrir CADA
 * conexion del pool. Este comentario existia desde F2 describiendo eso; el
 * codigo pasaba solo el nombre del archivo y corria en NORMAL. Es exactamente
 * el fallo que el spike habia dejado escrito con todas las letras:
 *
 * > Regla que sale de aca, y va a F1: ningun pragma se da por puesto. Se lee de
 * > vuelta y se afirma en un test.
 *
 * Ese test es `pragmas.test.ts`, y lee los tres de vuelta.
 */
import { join } from 'node:path';
import { app } from 'electron';
import { PowerSyncDatabase } from '@powersync/node';
import { AppSchema } from '@agk/db';
import { ConectorDeSync } from './conector.js';
import {
  descartarDelBuzon,
  guardarEnBuzon,
  loQueEstaEnElBuzon,
  vaciarLoQueSePueda
} from './buzon.js';
import type { ElementoDelBuzon, ResultadoDelReenvio } from './buzon.js';
import { esperarAQueSuba } from './esperarLaCola.js';
import { reconciliar } from './reconciliacion.js';
import type { Reconciliacion } from './reconciliacion.js';
import { respaldar } from './respaldo.js';
import { arrancarElRelojDiario, correrSiToca, pararElRelojDiario } from './trabajoDiario.js';
import { sesionUtilizable } from '../auth/refrescar.js';
import { offsetConocido } from '../clockOffset.js';
import { businessDayOf } from '@agk/core';
import { recogerLasFotosSueltas } from '../imagenes/puente.js';

const ARCHIVO = 'replica.db';

/**
 * Los pragmas del README 5.18, aplicados en CADA conexion del pool.
 *
 * `journal_mode = wal` no esta aca: lo pone el SDK, es del ARCHIVO y no de la
 * conexion, y se verifica igual en el test. Los otros dos si son por conexion.
 *
 * `foreign_keys = ON` puede sorprender —el schema local de PowerSync no tiene
 * claves foraneas— y va igual: no cuesta nada, y el dia que alguien cree una
 * tabla propia al lado de la replica va a estar puesto.
 */
export async function PRAGMAS_DE_DURABILIDAD(conexion: {
  execute: (sql: string) => Promise<unknown>;
}): Promise<void> {
  await conexion.execute('PRAGMA synchronous = FULL');
  await conexion.execute('PRAGMA foreign_keys = ON');
}

let replica: PowerSyncDatabase | null = null;

export interface EntornoSync {
  supabaseUrl: string;
  anonKey: string;
  powersyncUrl: string;
}

function leerEntorno(): EntornoSync | null {
  const supabaseUrl = process.env['SUPABASE_URL'] ?? '';
  const anonKey = process.env['SUPABASE_ANON_KEY'] ?? '';
  const powersyncUrl = process.env['POWERSYNC_URL'] ?? '';
  if (supabaseUrl === '' || anonKey === '' || powersyncUrl === '') return null;
  return { supabaseUrl, anonKey, powersyncUrl };
}

/** La base, abierta pero no necesariamente conectada. Para las consultas. */
export function baseLocal(): PowerSyncDatabase | null {
  return replica;
}

/**
 * LA MISMA BASE, PERO ESPERANDO A QUE TERMINE DE ABRIR.
 *
 * `encenderSync` se dispara al entrar y NO se espera —la pantalla no tiene por
 * que mirar una ruedita mientras arranca el motor—, asi que hay unos
 * milisegundos en los que la sesion ya existe y la replica todavia no. La
 * primera pantalla con datos cae justo ahi: `baseLocal()` devolveria null y el
 * catalogo saldria vacio, como si el negocio no tuviera productos.
 *
 * Un catalogo vacio es peor que una espera, porque parece un dato.
 */
export async function baseLista(): Promise<PowerSyncDatabase | null> {
  if (arranque !== null) await arranque;
  return replica;
}

/**
 * Enciende la sincronizacion. Idempotente: llamarla dos veces no abre dos
 * bases.
 *
 * Devuelve si la REPLICA QUEDO ABIERTA, no si quedo conectada. Es la
 * distincion que importa: la interfaz siempre lee de la replica local
 * (README 6), asi que con la base abierta se puede vender aunque la nube no
 * responda. Que la conexion falle se anota en el log y nada mas.
 *
 * No lanza si falla: la app tiene que poder vender sin sync. Ese es el punto
 * entero de la arquitectura offline — si esto tumbara el login, un problema de
 * la nube cerraria la caja.
 */
export function encenderSync(): Promise<boolean> {
  // La promesa se guarda, no solo el resultado: dos llamadas seguidas —entrar
  // dos veces rapido, o entrar y que una pantalla pida datos— tienen que
  // esperar el MISMO arranque y no empezar otro.
  arranque ??= abrirYConectar();
  return arranque;
}

let arranque: Promise<boolean> | null = null;

async function abrirYConectar(): Promise<boolean> {
  if (replica !== null) return true;

  const entorno = leerEntorno();
  if (entorno === null) {
    console.error('[sync] falta configuracion: no se enciende la replica');
    return false;
  }

  // --- 1. ABRIR. Es lo unico que la app necesita para poder vender. --------
  try {
    replica = new PowerSyncDatabase({
      schema: AppSchema,
      database: {
        dbFilename: join(app.getPath('userData'), ARCHIVO),
        initializeConnection: PRAGMAS_DE_DURABILIDAD
      }
    });
  } catch (causa) {
    // Esto si es grave: sin base local no hay catalogo, no hay hashes de PIN y
    // no hay donde escribir una orden.
    console.error('[sync] no se pudo ABRIR la replica local', causa);
    replica = null;
    // Y se olvida el arranque fallido: el proximo intento tiene que volver a
    // intentar de verdad, no devolver el `false` de hace una hora.
    arranque = null;
    return false;
  }

  // El reloj diario arranca con la base ABIERTA y no con la conexion, y esa
  // distincion importa: es justo cuando la nube no responde que un respaldo
  // local vale mas. Se para al cerrar la app, no al salir de la sesion — el
  // respaldo es de la maquina, no del turno.
  arrancarElRelojDiario(trabajoDeCadaDia);

  // --- 2. CONECTAR. Si falla, se vende igual. -----------------------------
  const conector = new ConectorDeSync(entorno, async (rechazos) => {
    // El buzon necesita un token propio: se pide aca y no se guarda, para que
    // sea siempre el vigente.
    const sesion = await sesionUtilizable(entorno.supabaseUrl, entorno.anonKey);
    if (sesion === null) return;
    await guardarEnBuzon(
      { supabaseUrl: entorno.supabaseUrl, anonKey: entorno.anonKey },
      sesion.accessToken,
      rechazos
    );
  });

  try {
    await replica.connect(conector);
    console.log('[sync] replica conectada');
  } catch (causa) {
    // La replica QUEDA ABIERTA. Antes esto la ponia en null, o sea que un
    // problema de la nube dejaba a la app sin base local — exactamente lo
    // contrario de lo que dice el comentario de arriba, y lo contrario de la
    // arquitectura offline entera.
    console.error('[sync] la replica quedo abierta pero sin conectar', causa);
  }

  return true;
}

/**
 * ESPERAR A QUE LA COLA TERMINE, CON LA BASE DE VERDAD PUESTA.
 *
 * Los dos finales pasan por aca —salir de la sesion y cerrar la app— porque el
 * motivo es el mismo: lo ultimo que se escribio se sube ahora o se queda
 * esperando a que alguien vuelva a entrar, y para el alta de un empleado eso no
 * es "despues", es "no puede entrar".
 *
 * Cuanto se espera, y si vale la pena esperar, lo decide `esperarLaCola.ts`,
 * que es puro y se puede romper a proposito. Aca solo se le pasan los cuatro
 * cables que tocan PowerSync y el reloj.
 */
async function dejarSubirLoQueFalta(base: PowerSyncDatabase, cuando: string): Promise<void> {
  try {
    const fin = await esperarAQueSuba({
      cuantasFaltan: async () => (await base.getUploadQueueStats()).count,
      hayConexion: () => base.currentStatus.connected,
      dormir: (ms) => new Promise((listo) => setTimeout(listo, ms)),
      ahora: () => Date.now()
    });
    if (!fin.vacia) {
      // No es un error del que haya que recuperarse: sube en la proxima
      // entrada. Queda escrito porque es la explicacion de por que alguien
      // recien dado de alta todavia no puede entrar.
      console.error('[sync]', cuando, 'con', fin.quedaron, 'escritura(s) sin subir');
    }
  } catch (causa) {
    console.error('[sync] no se pudo esperar a la cola', causa);
  }
}

/**
 * Apaga la sincronizacion al salir de la sesion.
 *
 * SE DESCONECTA, NO SE BORRA. `disconnectAndClear()` tirarìa la replica
 * entera, y con ella el catalogo y los hashes de PIN — o sea que salir de la
 * sesion dejaria a la PC sin poder entrar sin red. Los datos son del negocio,
 * no de quien estaba en el turno.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Y PRIMERO SE ESPERA A QUE LA COLA TERMINE DE SUBIR.
 *
 * Desconectar de golpe deja adentro lo ultimo que se escribio, y para casi
 * todo eso da igual: sube en la proxima entrada. Para UNA cosa no da igual, y
 * es el alta de un empleado — porque el login lo resuelve el SERVIDOR, asi que
 * alguien recien dado de alta no puede entrar hasta que su fila llegue alla.
 * Dar de alta, salir, y que esa persona no pueda entrar "hasta dentro de un
 * rato" era exactamente esto.
 *
 * Poco y solo si hay conexion: ver `esperarLaCola.ts`.
 * ────────────────────────────────────────────────────────────────────────────
 */
export async function apagarSync(): Promise<void> {
  // El reloj diario NO se para aca. El respaldo es de la maquina y no del
  // turno: una PC que queda toda la noche en la pantalla del PIN tiene que
  // respaldar igual cuando cambie el dia de negocio.
  if (replica === null) return;
  const base = replica;

  await dejarSubirLoQueFalta(base, 'se sale de la sesion');

  try {
    await base.disconnect();
    console.log('[sync] replica desconectada');
  } catch (causa) {
    console.error('[sync] no se pudo desconectar limpio', causa);
  }
}

/** Al cerrar la app: desconectar Y cerrar el archivo. */
export async function cerrarReplica(): Promise<void> {
  pararElRelojDiario();
  if (replica === null) return;

  // LO MISMO QUE AL SALIR, y por lo mismo: apagar la PC despues de dar de alta
  // a alguien dejaba su fila adentro del archivo local. `before-quit` ya frena
  // el cierre y espera a esto, asi que los tres segundos caben.
  await dejarSubirLoQueFalta(replica, 'se cierra la app');

  try {
    await replica.disconnect();
    await replica.close();
  } catch (causa) {
    console.error('[sync] no se pudo cerrar la replica', causa);
  } finally {
    replica = null;
    arranque = null;
  }
}

/**
 * LA RECONCILIACION DEL DIA, con todo lo que necesita para correr.
 *
 * README 5.19: "Una vez al día, y a pedido desde Ajustes". Esta es la parte
 * "a pedido"; el disparo diario llega con el respaldo nocturno (5.18), que es
 * el otro trabajo que tiene que correr solo.
 *
 * EL DIA SE CALCULA CON EL RELOJ CORREGIDO. Si la PC tiene la hora corrida, el
 * dia de negocio que calcularia con su propio reloj podria ser el equivocado, y
 * entonces la comparacion se haria contra el dia que no es —y saldria vacia de
 * los dos lados, que es la forma mas convincente de que un informe mienta—.
 * `offsetConocido()` es cuanto ADELANTA el reloj local, asi que restarlo da la
 * hora del servidor (README 5.5).
 */
export type ResultadoReconciliacion =
  | { ok: true; informe: Reconciliacion }
  | { ok: false; motivo: 'sin-replica' | 'sin-sesion' | 'sin-configuracion' | 'no-se-pudo' };

export async function reconciliarElDia(
  dia: string = diaDeNegocioAhora()
): Promise<ResultadoReconciliacion> {
  if (replica === null) return { ok: false, motivo: 'sin-replica' };

  const entorno = leerEntorno();
  if (entorno === null) return { ok: false, motivo: 'sin-configuracion' };

  const sesion = await sesionUtilizable(entorno.supabaseUrl, entorno.anonKey);
  if (sesion === null) return { ok: false, motivo: 'sin-sesion' };

  try {
    const informe = await reconciliar(
      replica,
      { supabaseUrl: entorno.supabaseUrl, anonKey: entorno.anonKey },
      sesion.accessToken,
      dia
    );
    return { ok: true, informe };
  } catch (causa) {
    // `leerServidor` lanza en vez de devolver ceros: un cero por no haber
    // podido preguntar se leeria como "el servidor no tiene ninguna orden del
    // dia", que es la peor conclusion posible. Aca se convierte en un motivo.
    console.error('[reconciliacion] no se pudo comparar', causa);
    return { ok: false, motivo: 'no-se-pudo' };
  }
}

/* ==========================================================================
   EL BUZON, DEL LADO DEL MAIN.

   `buzon.ts` ya sabe leer, reenviar y descartar; lo unico que falta es lo que
   falta siempre en este archivo: la sesion y la configuracion. Van aca por la
   misma razon que la reconciliacion — el renderer no tiene token ni URL, y
   darselos seria darle la llave al unico proceso que carga codigo de la red.

   Los tres devuelven la misma union que `reconciliarElDia`: `ok: false` con un
   motivo, nunca una lista vacia que se lea como "el buzon esta limpio". Un
   buzon que parece vacio porque venció la sesion es exactamente la mentira que
   esta pantalla existe para no contar.
   ========================================================================== */

type SinPoder = { ok: false; motivo: 'sin-sesion' | 'sin-configuracion' | 'no-se-pudo' };

/** La configuracion y el token, o el motivo por el que no hay. */
async function conQueHablar(): Promise<
  { ok: true; destino: { supabaseUrl: string; anonKey: string }; token: string } | SinPoder
> {
  const entorno = leerEntorno();
  if (entorno === null) return { ok: false, motivo: 'sin-configuracion' };

  const sesion = await sesionUtilizable(entorno.supabaseUrl, entorno.anonKey);
  if (sesion === null) return { ok: false, motivo: 'sin-sesion' };

  return {
    ok: true,
    destino: { supabaseUrl: entorno.supabaseUrl, anonKey: entorno.anonKey },
    token: sesion.accessToken
  };
}

export type ResultadoDelBuzon =
  | { ok: true; elementos: ElementoDelBuzon[] }
  | SinPoder;

/** Lo que sigue rechazado y sin resolver (README 5.11). */
export async function verElBuzon(): Promise<ResultadoDelBuzon> {
  const con = await conQueHablar();
  if (!con.ok) return con;

  try {
    return { ok: true, elementos: await loQueEstaEnElBuzon(con.destino, con.token) };
  } catch (causa) {
    console.error('[buzon] no se pudo leer', causa);
    return { ok: false, motivo: 'no-se-pudo' };
  }
}

export type ResultadoDeVaciar = { ok: true; resumen: ResultadoDelReenvio } | SinPoder;

/**
 * Reintenta lo que se pueda reintentar.
 *
 * Lo que ya esta arriba se cierra; lo que guardo su carga se reenvia por su
 * RPC —los cuatro son idempotentes por el id del cliente—; lo que no tiene
 * carga vuelve como trabado, con su motivo. Nada se descarta aca adentro.
 */
export async function reintentarElBuzon(): Promise<ResultadoDeVaciar> {
  const con = await conQueHablar();
  if (!con.ok) return con;

  try {
    return { ok: true, resumen: await vaciarLoQueSePueda(con.destino, con.token) };
  } catch (causa) {
    console.error('[buzon] no se pudo reintentar', causa);
    return { ok: false, motivo: 'no-se-pudo' };
  }
}

/**
 * DESCARTAR A MANO, con el motivo escrito.
 *
 * El motivo es OBLIGATORIO y se comprueba aca, no solo en la pantalla: sin el,
 * esto es "borrar" con un nombre mas largo. README 5.11 admite descartar con
 * ruido —una persona, a proposito, dejando dicho por que— y nada mas.
 */
export async function descartarDelBuzonPorId(
  id: string,
  porque: string
): Promise<{ ok: true } | SinPoder | { ok: false; motivo: 'sin-motivo' }> {
  if (porque.trim() === '') return { ok: false, motivo: 'sin-motivo' };

  const con = await conQueHablar();
  if (!con.ok) return con;

  try {
    const listo = await descartarDelBuzon(con.destino, con.token, id, porque.trim());
    return listo ? { ok: true } : { ok: false, motivo: 'no-se-pudo' };
  } catch (causa) {
    console.error('[buzon] no se pudo descartar', causa);
    return { ok: false, motivo: 'no-se-pudo' };
  }
}

/**
 * EL DIA DE NEGOCIO DE AHORA, con el reloj corregido.
 *
 * `offsetConocido()` es cuanto ADELANTA el reloj local, asi que restarlo da la
 * hora del servidor (README 5.5). Con una PC de hora corrida, calcular el dia
 * con su propio reloj nombraria mal el respaldo y compararia el dia que no es.
 */
function diaDeNegocioAhora(): string {
  return businessDayOf(new Date(Date.now() - (offsetConocido() ?? 0)));
}

/** Donde viven los respaldos. Junto a la sesion, en userData (README 5.18). */
const CARPETA_DE_RESPALDOS = 'backups';

/**
 * EL TRABAJO DE CADA DIA: respaldar y reconciliar.
 *
 * Corre la primera vez que la PC se enciende en un dia de negocio nuevo, no a
 * una hora fija — el porque esta escrito entero en trabajoDiario.ts, y se
 * resume en que a las 3 de la mañana la maquina esta apagada.
 */
async function trabajoDeCadaDia(): Promise<void> {
  const base = replica;
  if (base === null) return;

  const carpeta = app.getPath('userData');

  const resultado = await correrSiToca(carpeta, {
    hoy: diaDeNegocioAhora,

    respaldar: async (dia) => {
      const r = await respaldar(base, join(carpeta, CARPETA_DE_RESPALDOS), dia);
      if (r.ok) {
        console.log(
          '[diario] respaldo',
          r.archivo,
          r.espejo === undefined ? '(sin copia afuera)' : `y copia en ${r.espejo}`,
          `— ${String(r.borrados)} viejo(s) borrado(s)`
        );
      }
      return r.ok;
    },

    recogerFotos: recogerLasFotosSueltas,

    reconciliar: async (dia) => {
      // Se compara el dia que ACABA de cerrar. Queda en el log, que es de donde
      // sale el zip de diagnostico (5.14); la pantalla de Ajustes tiene su
      // propio boton para mirarlo en vivo.
      const informe = await reconciliarElDia(dia);
      if (!informe.ok) {
        console.error('[diario] no se pudo reconciliar', dia, informe.motivo);
        return;
      }
      const nivel = informe.informe.veredicto === 'cuadra' ? console.log : console.error;
      nivel('[diario] reconciliacion de', dia, '->', JSON.stringify(informe.informe));
    }
  });

  if (resultado === 'fallo-el-respaldo') {
    console.error('[diario] el respaldo fallo; se reintenta en el proximo ciclo');
  }
}
