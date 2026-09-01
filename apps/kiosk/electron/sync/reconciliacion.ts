/**
 * LA RECONCILIACION DIARIA — README 5.19.
 *
 * > La pieza que casi nadie construye, y la que responde la pregunta que
 * > importa. Todas las decisiones anteriores buscan que no se pierda una venta.
 * > Ninguna *demuestra* que no se perdió. La reconciliación sí.
 *
 * Sin esto, la respuesta a "¿estás seguro de que no se perdió nada?" es
 * "creemos que no". Con esto es "sí, y acá está la comparación".
 *
 * Seis renglones, y los seis del README:
 *
 *   cantidad de ordenes    local == servidor
 *   suma de totales        local == servidor
 *   cantidad de pagos      local == servidor
 *   elementos en cola      0
 *   buzon de rechazos      vacio         (5.11)
 *   ordenes sin turno      0             (5.6)
 *
 * ────────────────────────────────────────────────────────────────────────────
 * SE COMPARA ORDEN POR ORDEN, NO SOLO LA SUMA.
 *
 * TESTING lo pide con todas las letras —"los totales difieren → lo reporta
 * aunque la cantidad coincida"— y es el fallo mas dificil de ver a ojo: dos
 * conjuntos del mismo tamano con distinta suma significa que un MONTO se
 * guardo mal, no que falte una venta. Comparando por id ademas queda dicho
 * CUAL, que es lo unico accionable.
 *
 * LA COLA NO VACIA NO ES UNA PERDIDA. Si todavia hay escrituras esperando, que
 * el servidor tenga menos es lo esperado y no una alarma. Por eso hay tres
 * veredictos y no un booleano: confundir "todavia no subio" con "se perdio"
 * gasta la credibilidad del aviso, y despues nadie lo mira.
 * ────────────────────────────────────────────────────────────────────────────
 */
import type { AbstractPowerSyncDatabase } from '@powersync/node';
import { totalDelRango } from './cierreDiferido.js';
import type { CierreEnEspera } from './cierreDiferido.js';
import { cierreEnEspera } from './cierreDiferido.js';

export interface DestinoRest {
  supabaseUrl: string;
  anonKey: string;
}

export interface OrdenComparable {
  id: string;
  total: number;
}

export interface LadoDelDia {
  ordenes: readonly OrdenComparable[];
  /** Cuantos pagos tiene ese lado para el dia. */
  pagos: number;
}

export interface ContextoLocal {
  /** Escrituras que todavia no subieron. */
  enLaCola: number;
  /** Rechazos permanentes sin resolver (README 5.11). */
  enElBuzon: number;
  /** Ordenes del dia que no quedaron en ningun turno (README 5.6, regla 4). */
  sinTurno: readonly string[];
}

/**
 * `en-camino` es el veredicto que evita el aviso que miente: hay diferencias,
 * y hay escrituras esperando que las explican. No es un visto, pero tampoco es
 * "se perdio una venta".
 */
export type Veredicto = 'cuadra' | 'en-camino' | 'no-cuadra';

export interface Reconciliacion {
  dia: string;
  veredicto: Veredicto;
  ordenes: { local: number; servidor: number };
  totales: { local: number; servidor: number };
  pagos: { local: number; servidor: number };
  /** Ventas que estan en esta PC y NO en el servidor. Por id, para reenviarlas. */
  faltanEnElServidor: readonly string[];
  /** Al reves: estan arriba y no bajaron todavia. */
  faltanEnLocal: readonly string[];
  /** El mismo id con distinto monto de cada lado. Un monto se guardo mal. */
  totalesDistintos: readonly { id: string; local: number; servidor: number }[];
  enLaCola: number;
  enElBuzon: number;
  sinTurno: readonly string[];
  /** Si un cierre de caja esta frenando la cola, y por que (README 5.6). */
  cierreEsperando: CierreEnEspera | null;
}

const sumaDe = (ordenes: readonly OrdenComparable[]): number =>
  ordenes.reduce((s, o) => s + o.total, 0);

/**
 * LA COMPARACION, pura. Entra lo que hay de cada lado, sale el informe.
 *
 * No consulta nada: por eso se puede probar cada caso borde con un `expect`, y
 * por eso el informe es siempre el mismo objeto sin importar de donde salieron
 * los numeros.
 */
export function comparar(
  dia: string,
  local: LadoDelDia,
  servidor: LadoDelDia,
  contexto: ContextoLocal,
  esperando: CierreEnEspera | null = null
): Reconciliacion {
  const enElServidor = new Map(servidor.ordenes.map((o) => [o.id, o.total]));
  const enLocal = new Map(local.ordenes.map((o) => [o.id, o.total]));

  const faltanEnElServidor = local.ordenes
    .filter((o) => !enElServidor.has(o.id))
    .map((o) => o.id);

  const faltanEnLocal = servidor.ordenes.filter((o) => !enLocal.has(o.id)).map((o) => o.id);

  // El caso dificil: el id esta de los dos lados y el monto no coincide.
  const totalesDistintos = local.ordenes
    .filter((o) => enElServidor.has(o.id) && enElServidor.get(o.id) !== o.total)
    .map((o) => ({ id: o.id, local: o.total, servidor: enElServidor.get(o.id) as number }));

  const hayDiferencia =
    faltanEnElServidor.length > 0 ||
    faltanEnLocal.length > 0 ||
    totalesDistintos.length > 0 ||
    local.pagos !== servidor.pagos;

  const hayPendientes = contexto.enLaCola > 0;
  const limpio =
    !hayDiferencia &&
    !hayPendientes &&
    contexto.enElBuzon === 0 &&
    contexto.sinTurno.length === 0;

  return {
    dia,
    // Con la cola llena no se afirma nada: puede estar todo bien y a medio
    // subir. El orden de estas dos ramas es el que evita el aviso que miente.
    veredicto: limpio ? 'cuadra' : hayPendientes ? 'en-camino' : 'no-cuadra',
    ordenes: { local: local.ordenes.length, servidor: servidor.ordenes.length },
    totales: { local: sumaDe(local.ordenes), servidor: sumaDe(servidor.ordenes) },
    pagos: { local: local.pagos, servidor: servidor.pagos },
    faltanEnElServidor,
    faltanEnLocal,
    totalesDistintos,
    enLaCola: contexto.enLaCola,
    enElBuzon: contexto.enElBuzon,
    sinTurno: contexto.sinTurno,
    cierreEsperando: esperando
  };
}

/** Lo que sabe esta PC del dia. */
export async function leerLocal(
  db: AbstractPowerSyncDatabase,
  dia: string
): Promise<LadoDelDia & ContextoLocal> {
  const ordenes = await db.getAll<OrdenComparable>(
    'SELECT id, total FROM orders WHERE business_day = ?',
    [dia]
  );
  const pagos = await db.getAll<{ n: number }>(
    `SELECT count(*) AS n FROM order_payments p
       JOIN orders o ON o.id = p.order_id
      WHERE o.business_day = ?`,
    [dia]
  );
  // ps_crud es la cola del motor: una tabla de SQLite, no memoria del proceso.
  // Por eso un cierre diferido sobrevive al reinicio, y por eso se puede contar.
  const cola = await db.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud');
  // `applied_at` es lo que separa un rechazo que sigue vivo de uno que ya se
  // reenvio a mano. Sin esa distincion el buzon nunca se vaciaria y el informe
  // diria "no cuadra" para siempre.
  const buzon = await db.getAll<{ n: number }>(
    'SELECT count(*) AS n FROM sync_operations WHERE rejected_at IS NOT NULL AND applied_at IS NULL'
  );
  const sinTurno = await db.getAll<{ id: string }>(
    'SELECT id FROM orders WHERE business_day = ? AND shift_id IS NULL',
    [dia]
  );

  return {
    ordenes,
    pagos: pagos[0]?.n ?? 0,
    enLaCola: cola[0]?.n ?? 0,
    enElBuzon: buzon[0]?.n ?? 0,
    sinTurno: sinTurno.map((o) => o.id)
  };
}

/** Cuantas filas se piden como maximo; ver el mismo tope en cierreDiferido.ts. */
export const TOPE_DE_FILAS = 5000;

/**
 * Lo que tiene el servidor del dia. Lanza si no se puede saber.
 *
 * LANZA en vez de devolver ceros, y es deliberado: un cero por no haber podido
 * preguntar se leeria como "el servidor no tiene ninguna orden del dia", que es
 * la peor conclusion posible. Quien llama decide que hacer con el error; lo que
 * no puede pasar es que se convierta en un informe.
 */
export async function leerServidor(
  destino: DestinoRest,
  token: string,
  dia: string
): Promise<LadoDelDia> {
  const cabeceras = {
    apikey: destino.anonKey,
    Authorization: `Bearer ${token}`,
    Prefer: 'count=exact'
  };

  const rOrdenes = await fetch(
    `${destino.supabaseUrl}/rest/v1/orders?business_day=eq.${dia}` +
      `&select=id,total&limit=${TOPE_DE_FILAS}`,
    { headers: cabeceras }
  );
  if (!rOrdenes.ok) {
    throw new Error(`no se pudieron leer las ordenes del servidor: ${rOrdenes.status}`);
  }
  const total = totalDelRango(rOrdenes.headers.get('content-range'));
  const ordenes = (await rOrdenes.json()) as OrdenComparable[];
  if (total === null || total > ordenes.length) {
    // Una lista truncada se leeria como cientos de ordenes faltantes.
    throw new Error(`la lista de ordenes vino incompleta: ${total} de ${ordenes.length}`);
  }

  // Los pagos se cuentan con el filtro embebido: no hace falta traerlos, solo
  // saber cuantos son. `!inner` hace que el filtro por dia sea del JOIN y no un
  // adorno — sin eso PostgREST devuelve todos los pagos con el objeto anidado
  // en null, y el conteo seria el de la tabla entera.
  const rPagos = await fetch(
    `${destino.supabaseUrl}/rest/v1/order_payments` +
      `?select=id,orders!inner(business_day)&orders.business_day=eq.${dia}&limit=1`,
    { headers: cabeceras }
  );
  if (!rPagos.ok) {
    throw new Error(`no se pudieron contar los pagos del servidor: ${rPagos.status}`);
  }
  const pagos = totalDelRango(rPagos.headers.get('content-range'));
  if (pagos === null) throw new Error('el servidor no devolvio el conteo de pagos');

  return { ordenes, pagos };
}

/** Los dos lados y la comparacion, de una. */
export async function reconciliar(
  db: AbstractPowerSyncDatabase,
  destino: DestinoRest,
  token: string,
  dia: string
): Promise<Reconciliacion> {
  const { ordenes, pagos, enLaCola, enElBuzon, sinTurno } = await leerLocal(db, dia);
  const servidor = await leerServidor(destino, token, dia);
  return comparar(
    dia,
    { ordenes, pagos },
    servidor,
    { enLaCola, enElBuzon, sinTurno },
    cierreEnEspera()
  );
}
