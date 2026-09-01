/**
 * EL CIERRE DE CAJA ESPERA A SUS VENTAS.
 *
 * README 5.6, y lo llama "la trampa que ya pisó el demo":
 *
 * > el cierre de caja depende de que las ventas del turno hayan llegado al
 * > servidor. La cola se vacía por antigüedad, no por tipo. (...) Hay que
 * > reimplementarlo en uploadHandlers.ts. **Ningún motor de sync conoce esta
 * > dependencia de negocio.**
 *
 * POR QUE IMPORTA, concretamente: `close_shift` calcula `expected_amount` con
 * las ordenes que existen EN EL SERVIDOR. Si falta una, el arqueo se cierra con
 * un numero mas bajo del que debia, la diferencia sale negativa, y queda
 * escrito para siempre —lista corta n.o 15: un turno cerrado no cambia de
 * numero nunca mas—. Nadie va a poder explicar despues de donde salio.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE COMPARAN CONJUNTOS DE IDS, NO CANTIDADES. Y hay una razon dura.
 *
 * La primera version contaba de los dos lados y comparaba los numeros. Es mas
 * barato y esta MAL, porque `open_shift` adopta las ordenes huerfanas del dia
 * del lado del SERVIDOR (README 5.6). O sea que el servidor puede tener ordenes
 * del turno que la replica todavia no asocia a ese turno, y entonces:
 *
 *   servidor = {A adoptada, B}      -> 2
 *   local    = {B, C sin subir}     -> 2
 *
 * Los numeros empatan, el cierre sale, y C —una venta cobrada— no entra en el
 * arqueo. Comparar conjuntos no tiene ese agujero: lo que hay que garantizar es
 * que TODO lo local este arriba, y que el servidor tenga de mas es normal.
 *
 * Y de paso queda la respuesta que la reconciliacion diaria necesita: no
 * "faltan 3" sino CUALES tres, por id (README 5.19).
 * ────────────────────────────────────────────────────────────────────────────
 */
import type { AbstractPowerSyncDatabase } from '@powersync/node';

export interface DestinoDelConteo {
  supabaseUrl: string;
  anonKey: string;
}

/**
 * Que ordenes del turno no llegaron todavia.
 *
 * `null` significa "no se pudo preguntar", que NO es lo mismo que "no falta
 * ninguna". Se distinguen porque de eso depende si se cierra la caja.
 */
export function loQueFalta(
  locales: readonly string[],
  enElServidor: readonly string[] | null
): string[] | null {
  if (enElServidor === null) return null;
  const arriba = new Set(enElServidor);
  return locales.filter((id) => !arriba.has(id));
}

/**
 * LA DECISION, y falla cerrada.
 *
 * `null` es "no se pudo comprobar", y ahi NO se cierra. Cerrar sin poder
 * comprobar seria firmar un arqueo a ciegas; esperar no cuesta nada, porque sin
 * red el cierre tampoco iba a poder subir.
 */
export function sePuedeCerrar(faltan: readonly string[] | null): boolean {
  return faltan !== null && faltan.length === 0;
}

/**
 * El total que PostgREST devuelve en `content-range`, o `null`.
 *
 * Tres formas posibles: `0-24/123` cuando hay filas, `* / 0` cuando no hay
 * ninguna, y `0-24/*` cuando no se pidio el conteo. La ultima devuelve null —
 * no saber no es lo mismo que cero, y confundirlas cerraria el turno como si
 * el servidor no tuviera ninguna orden.
 */
export function totalDelRango(cabecera: string | null): number | null {
  if (cabecera === null) return null;
  const despues = cabecera.split('/')[1];
  if (despues === undefined || despues.trim() === '*') return null;
  const total = Number.parseInt(despues.trim(), 10);
  return Number.isFinite(total) ? total : null;
}

/** Los ids de las ordenes del turno en la replica: las que subieron y las que no. */
export async function ordenesLocalesDelTurno(
  db: AbstractPowerSyncDatabase,
  turnoId: string
): Promise<string[]> {
  const filas = await db.getAll<{ id: string }>('SELECT id FROM orders WHERE shift_id = ?', [
    turnoId
  ]);
  return filas.map((f) => f.id);
}

/**
 * Cuantas filas se piden como maximo. Un turno de este negocio son ~100
 * ordenes; el tope existe para que una respuesta truncada se DETECTE, no para
 * limitar nada real.
 */
export const TOPE_DE_FILAS = 5000;

/**
 * Los ids que el servidor tiene para el turno. `null` si no se pudo preguntar.
 *
 * Se pide ademas el conteo exacto para poder darse cuenta de si la respuesta
 * vino truncada. Una lista cortada a la mitad se leeria como "faltan 2400
 * ordenes" y frenaria la cola para siempre por un limite de paginacion, que es
 * la clase de fallo que despues nadie encuentra.
 */
export async function ordenesEnElServidor(
  destino: DestinoDelConteo,
  token: string,
  turnoId: string
): Promise<string[] | null> {
  try {
    const respuesta = await fetch(
      `${destino.supabaseUrl}/rest/v1/orders?shift_id=eq.${turnoId}` +
        `&select=id&limit=${TOPE_DE_FILAS}`,
      {
        headers: {
          apikey: destino.anonKey,
          Authorization: `Bearer ${token}`,
          Prefer: 'count=exact'
        }
      }
    );
    if (!respuesta.ok) {
      console.error('[caja] no se pudieron leer las ordenes del turno', respuesta.status);
      return null;
    }

    const total = totalDelRango(respuesta.headers.get('content-range'));
    const filas = (await respuesta.json()) as { id: string }[];

    if (total === null || total > filas.length) {
      console.error('[caja] la lista de ordenes del turno vino incompleta:', total, filas.length);
      return null;
    }

    return filas.map((f) => f.id);
  } catch (causa) {
    console.error('[caja] no se pudieron leer las ordenes del turno', causa);
    return null;
  }
}

/**
 * POR QUE ESTA FRENADA LA COLA.
 *
 * Diferir un cierre en PowerSync significa no completar su transaccion, y la
 * cola es estrictamente ordenada: todo lo que viene detras espera tambien. Eso
 * es correcto mientras la espera dure segundos —las ventas ya estaban subiendo—
 * y es un problema si dura para siempre, que pasa cuando una orden del turno
 * quedo en el buzon y no va a llegar nunca sola.
 *
 * Una cola frenada sin explicacion es la peor version de eso. Asi que se
 * anota, con los ids: la reconciliacion diaria (5.19) y el panel de Ajustes
 * leen de aca para poder decir "el cierre del turno X espera estas dos ventas"
 * —y ofrecer reenviarlas— en vez de "hay 43 elementos pendientes".
 */
export interface CierreEnEspera {
  turnoId: string;
  /** Las ordenes del turno que no estan en el servidor, por id. */
  faltan: readonly string[];
  /** Desde cuando espera, ISO. */
  desde: string;
}

let enEspera: CierreEnEspera | null = null;

export function anotarEspera(turnoId: string, faltan: readonly string[]): void {
  // La marca de tiempo es la del PRIMER intento, no la del ultimo: lo que
  // interesa saber es hace cuanto que esto no avanza.
  if (enEspera?.turnoId === turnoId) {
    enEspera = { ...enEspera, faltan };
    return;
  }
  enEspera = { turnoId, faltan, desde: new Date().toISOString() };
}

export function borrarEspera(): void {
  enEspera = null;
}

/** El cierre que esta esperando, o `null` si no hay ninguno. */
export function cierreEnEspera(): CierreEnEspera | null {
  return enEspera;
}
