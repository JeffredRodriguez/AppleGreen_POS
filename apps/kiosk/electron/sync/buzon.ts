/**
 * EL BUZON DE RECHAZOS.
 *
 * Lo que no se puede subir NO se reintenta en un bucle ni se descarta en
 * silencio (README 5.11). Las dos salidas faciles son malas:
 *
 *   - Descartar es perder una venta sin que nadie se entere.
 *   - Reintentar para siempre es una cola que nunca vacia y una reconciliacion
 *     que nunca cierra.
 *
 * El buzon es lo unico que deja el problema VISIBLE y REPARABLE: se conserva
 * entero, con la carga y con lo que dijo el servidor, aparece en Ajustes y en
 * la reconciliacion diaria, y se puede reintentar a mano despues de corregir
 * la causa.
 *
 * Va a `sync_operations`, que existe desde la primera migracion justamente
 * para esto — y que SI tiene policy de escritura, porque no es una tabla de
 * dinero: no lleva ningun monto.
 */
import { randomUUID } from 'node:crypto';
import type { Rechazo } from './agrupar.js';

export interface DestinoDelBuzon {
  supabaseUrl: string;
  anonKey: string;
}

/**
 * Guarda los rechazos. Nunca lanza.
 *
 * Que falle el buzon no puede tumbar la subida: seria perder tambien lo que SI
 * se podia subir. Si no se pudo escribir, queda en la consola y el elemento se
 * vuelve a rechazar la proxima vez — lo unico que se pierde es la visibilidad,
 * no el dato.
 */
export async function guardarEnBuzon(
  destino: DestinoDelBuzon,
  token: string,
  rechazos: readonly Rechazo[]
): Promise<void> {
  if (rechazos.length === 0) return;

  const filas = rechazos.map((r) => ({
    // Un id propio: el de la operacion rechazada puede repetirse si el mismo
    // elemento se rechaza dos veces, y perder el primer motivo esconde
    // justamente lo que hay que ver.
    id: randomUUID(),
    kind: `rechazo:${r.operacion.table}:${r.operacion.op}`,
    target_id: r.operacion.id,
    // Entero, con la carga: sin ella no hay como reintentar a mano.
    payload: {
      operacion: r.operacion,
      motivo: r.motivo,
      ...(r.rpc === undefined ? {} : { rpc: r.rpc })
    },
    attempts: 0,
    rejected_at: new Date().toISOString(),
    rejection: { motivo: r.motivo }
  }));

  try {
    const respuesta = await fetch(`${destino.supabaseUrl}/rest/v1/sync_operations`, {
      method: 'POST',
      headers: {
        apikey: destino.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify(filas)
    });

    if (!respuesta.ok) {
      console.error('[buzon] no se pudo guardar el rechazo', respuesta.status, await respuesta.text());
      return;
    }
    console.error(`[buzon] ${filas.length} elemento(s) al buzon:`, filas.map((f) => f.kind).join(', '));
  } catch (causa) {
    console.error('[buzon] no se pudo guardar el rechazo', causa);
  }
}


/* ==========================================================================
   Y LA OTRA MITAD: SACAR ALGO DEL BUZON.

   Un buzon en el que las cosas solo entran no es un buzon, es un cementerio.
   README 5.19: "la app dice exactamente cuales ordenes faltan, por id, y
   OFRECE REENVIARLAS". Esto es ese reenvio, y el `applied_at` que lo cierra.

   `applied_at` existe en `sync_operations` desde la primera migracion y estaba
   sin usar. Es lo que separa un rechazo que sigue vivo de uno que ya se
   resolvio — sin esa distincion el buzon nunca se vacia y la reconciliacion
   dice "no cuadra" para siempre.
   ========================================================================== */

export interface ElementoDelBuzon {
  id: string;
  kind: string;
  targetId: string;
  motivo: string;
  /** Lo que se iba a mandar, si el rechazo vino del servidor. */
  rpc?: { funcion: string; payload: unknown };
}

/** Lo que sigue rechazado y sin resolver. */
export async function loQueEstaEnElBuzon(
  destino: DestinoDelBuzon,
  token: string
): Promise<ElementoDelBuzon[]> {
  const respuesta = await fetch(
    `${destino.supabaseUrl}/rest/v1/sync_operations` +
      '?rejected_at=not.is.null&applied_at=is.null&select=id,kind,target_id,payload&limit=500',
    { headers: { apikey: destino.anonKey, Authorization: `Bearer ${token}` } }
  );
  if (!respuesta.ok) {
    console.error('[buzon] no se pudo leer el buzon', respuesta.status);
    return [];
  }
  const filas = (await respuesta.json()) as {
    id: string;
    kind: string;
    target_id: string;
    payload: { motivo?: string; rpc?: { funcion: string; payload: unknown } } | null;
  }[];

  return filas.map((f) => ({
    id: f.id,
    kind: f.kind,
    targetId: f.target_id,
    motivo: f.payload?.motivo ?? '',
    ...(f.payload?.rpc === undefined ? {} : { rpc: f.payload.rpc })
  }));
}

/**
 * Da por resuelto un elemento. Se llama SOLO despues de comprobar que el dato
 * ya esta en el servidor: marcarlo sin comprobar seria descartar una venta con
 * un paso extra.
 */
export async function marcarResuelto(
  destino: DestinoDelBuzon,
  token: string,
  id: string
): Promise<boolean> {
  const respuesta = await fetch(
    `${destino.supabaseUrl}/rest/v1/sync_operations?id=eq.${id}`,
    {
      method: 'PATCH',
      headers: {
        apikey: destino.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ applied_at: new Date().toISOString() })
    }
  );
  if (!respuesta.ok) {
    console.error('[buzon] no se pudo marcar como resuelto', id, respuesta.status);
    return false;
  }
  return true;
}

/** Si la fila que el elemento representa ya existe en el servidor. */
async function yaEstaArriba(
  destino: DestinoDelBuzon,
  token: string,
  tabla: string,
  id: string
): Promise<boolean> {
  const respuesta = await fetch(
    `${destino.supabaseUrl}/rest/v1/${tabla}?id=eq.${id}&select=id&limit=1`,
    { headers: { apikey: destino.anonKey, Authorization: `Bearer ${token}` } }
  );
  if (!respuesta.ok) return false;
  return ((await respuesta.json()) as unknown[]).length > 0;
}

export interface ResultadoDelReenvio {
  /** Los que ya estaban arriba y solo habia que dar por cerrados. */
  yaEstaban: number;
  /** Los que se reenviaron y entraron. */
  reenviados: number;
  /** Los que siguen sin poder subir, con su motivo. */
  siguenTrabados: { id: string; motivo: string }[];
}

/**
 * Vacia lo que se pueda vaciar del buzon.
 *
 * Dos caminos, y el orden importa:
 *
 *   1. Si el dato YA esta en el servidor —porque alguien lo arreglo a mano, o
 *      porque entro por otro lado— solo hay que cerrarlo.
 *   2. Si no esta y el elemento guardo su carga, se reenvia por su RPC. Los
 *      cuatro son idempotentes por el id del cliente, asi que un reenvio de
 *      algo que si estaba vuelve como `alreadyExisted` y tambien cierra.
 *
 * Lo que no tiene carga guardada no se puede reenviar y se reporta como
 * trabado. Es el estado en el que quedaron los rechazos anteriores a que el
 * conector empezara a guardarla.
 */
export async function vaciarLoQueSePueda(
  destino: DestinoDelBuzon,
  token: string
): Promise<ResultadoDelReenvio> {
  const salida: ResultadoDelReenvio = { yaEstaban: 0, reenviados: 0, siguenTrabados: [] };

  for (const elemento of await loQueEstaEnElBuzon(destino, token)) {
    // `rechazo:orders:PUT` -> `orders`
    const tabla = elemento.kind.split(':')[1] ?? '';

    if (tabla !== '' && (await yaEstaArriba(destino, token, tabla, elemento.targetId))) {
      if (await marcarResuelto(destino, token, elemento.id)) salida.yaEstaban += 1;
      continue;
    }

    if (elemento.rpc === undefined) {
      salida.siguenTrabados.push({
        id: elemento.targetId,
        motivo: 'no quedo guardada la carga: hay que rehacerlo a mano'
      });
      continue;
    }

    const respuesta = await fetch(
      `${destino.supabaseUrl}/rest/v1/rpc/${elemento.rpc.funcion}`,
      {
        method: 'POST',
        headers: {
          apikey: destino.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ payload: elemento.rpc.payload })
      }
    );

    if (!respuesta.ok) {
      salida.siguenTrabados.push({
        id: elemento.targetId,
        motivo: `${respuesta.status}: ${(await respuesta.text()).slice(0, 200)}`
      });
      continue;
    }

    if (await marcarResuelto(destino, token, elemento.id)) salida.reenviados += 1;
  }

  return salida;
}

/**
 * DESCARTAR A MANO, que es la unica salida legitima para lo irrecuperable.
 *
 * README 5.11: "nada se descarta jamas en SILENCIO". Descartar con ruido —una
 * persona, a proposito, con el motivo escrito— es otra cosa, y sin ella el
 * buzon es una puerta de una sola direccion: un solo rechazo que no se pueda
 * reenviar deja la reconciliacion en "no cuadra" para siempre, y a la semana
 * nadie mira el informe. Es la misma "cola que nunca vacia" del 5.11, movida de
 * lugar.
 *
 * NO SE LLAMA SOLA NUNCA. `vaciarLoQueSePueda` cierra unicamente lo que puede
 * demostrar que ya esta arriba; lo demas lo reporta como trabado y espera a que
 * alguien decida. Esta funcion es esa decision.
 *
 * El elemento no se borra: queda con su `applied_at`, su carga, el motivo del
 * rechazo original y ademas el motivo del descarte. Que el dueño pueda leer
 * dentro de seis meses por que aquella venta no esta es todo el punto.
 */
export async function descartarDelBuzon(
  destino: DestinoDelBuzon,
  token: string,
  id: string,
  porque: string
): Promise<boolean> {
  const respuesta = await fetch(
    `${destino.supabaseUrl}/rest/v1/sync_operations?id=eq.${id}`,
    {
      method: 'PATCH',
      headers: {
        apikey: destino.anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        applied_at: new Date().toISOString(),
        rejection: { descartado: true, porque, cuando: new Date().toISOString() }
      })
    }
  );
  if (!respuesta.ok) {
    console.error('[buzon] no se pudo descartar', id, respuesta.status);
    return false;
  }
  console.error(`[buzon] DESCARTADO a mano ${id}: ${porque}`);
  return true;
}
