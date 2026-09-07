import { z } from 'zod';

/**
 * El puente, del lado del renderer.
 *
 * Todo lo que cruza el IPC se valida con Zod (README 11). No es paranoia: el
 * main y el renderer se empaquetan juntos pero se actualizan como un solo
 * archivo, y una version vieja del renderer sobreviviendo a un recargado
 * mientras el main cambio de forma es exactamente el caso que un `as` no
 * detecta y un parse si.
 *
 * Y funciona sin Electron: `pnpm app` corre esto en un navegador, donde
 * `window.agk` no existe. Lo que falta se devuelve como ausente, no explota.
 */

const Version = z.string().min(1);

/**
 * Lo que el main sabe del reloj. `corrido` es una decision suya y no una cuenta
 * que se rehaga aca: el umbral vive en un solo lugar (README 5.5), y dos copias
 * de un umbral se desincronizan.
 */
const Reloj = z.object({
  offsetMs: z.number().int(),
  medidoEn: z.string().min(1),
  corrido: z.boolean()
});

export type EstadoDelReloj = z.infer<typeof Reloj>;

/**
 * EL INFORME DE LA RECONCILIACION (README 5.19).
 *
 * Se valida entero y no se confia en la forma: es lo que cruza el IPC, y el
 * main y el renderer se actualizan como un solo archivo pero no necesariamente
 * a la vez —un recargado del renderer sobre un main viejo es real—.
 */
const Par = z.object({ local: z.number().int(), servidor: z.number().int() });

const Informe = z.object({
  dia: z.string().min(1),
  veredicto: z.enum(['cuadra', 'en-camino', 'no-cuadra']),
  ordenes: Par,
  totales: Par,
  pagos: Par,
  faltanEnElServidor: z.array(z.string()),
  faltanEnLocal: z.array(z.string()),
  totalesDistintos: z.array(
    z.object({ id: z.string(), local: z.number().int(), servidor: z.number().int() })
  ),
  enLaCola: z.number().int(),
  enElBuzon: z.number().int(),
  sinTurno: z.array(z.string()),
  cierreEsperando: z
    .object({ turnoId: z.string(), faltan: z.array(z.string()), desde: z.string() })
    .nullable()
});

const ResultadoReconciliacion = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), informe: Informe }),
  z.object({
    ok: z.literal(false),
    motivo: z.enum(['sin-replica', 'sin-sesion', 'sin-configuracion', 'no-se-pudo'])
  })
]);

export type Informe = z.infer<typeof Informe>;
export type ResultadoReconciliacion = z.infer<typeof ResultadoReconciliacion>;

/* ==========================================================================
   EL BUZON (README 5.11).

   La reconciliación dice CUÁNTAS cosas hay rechazadas. Eso alcanza para saber
   que algo pasa y no alcanza para nada más: sin ver cuáles son ni poder
   tocarlas, el número queda ahí y a la semana nadie lo mira. Estas tres
   funciones son la otra mitad — la que hace que el buzón tenga salida.
   ========================================================================== */

const ElementoDelBuzon = z.object({
  /** El id de la FILA del buzón, no el de la orden. Es con el que se descarta. */
  id: z.string().min(1),
  /** `rechazo:orders:PUT`. La pantalla lo traduce; acá viaja crudo. */
  kind: z.string(),
  /** El id de la orden (o de lo que sea) que quedó sin subir. */
  targetId: z.string(),
  motivo: z.string(),
  /** La carga guardada. Sin ella no se puede reenviar, y eso cambia qué se ofrece. */
  rpc: z.object({ funcion: z.string(), payload: z.unknown() }).optional()
});

export type ElementoDelBuzon = z.infer<typeof ElementoDelBuzon>;

const SinPoder = z.enum(['sin-sesion', 'sin-configuracion', 'no-se-pudo']);

const ResultadoDelBuzon = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), elementos: z.array(ElementoDelBuzon) }),
  z.object({ ok: z.literal(false), motivo: SinPoder })
]);

const ResultadoDeVaciar = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    resumen: z.object({
      /** Ya estaban arriba: sólo había que darlos por cerrados. */
      yaEstaban: z.number().int(),
      /** Se reenviaron y entraron. */
      reenviados: z.number().int(),
      /** Siguen sin poder subir, con lo que dijo el servidor esta vez. */
      siguenTrabados: z.array(z.object({ id: z.string(), motivo: z.string() }))
    })
  }),
  z.object({ ok: z.literal(false), motivo: SinPoder })
]);

const ResultadoDeDescartar = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), motivo: z.enum([...SinPoder.options, 'sin-motivo']) })
]);

export type ResultadoDelBuzon = z.infer<typeof ResultadoDelBuzon>;
export type ResultadoDeVaciar = z.infer<typeof ResultadoDeVaciar>;
export type ResultadoDeDescartar = z.infer<typeof ResultadoDeDescartar>;

/**
 * LO QUE EL MAIN SABE DE LAS ACTUALIZACIONES (README 5.9).
 *
 * Se valida entero aunque llegue varias veces por segundo mientras baja: es lo
 * mas barato de este puente —un objeto plano de doce campos— y es justo el que
 * mas veces cruza, o sea el que mas oportunidades tiene de llegar de otra
 * forma cuando el main cambie.
 */
const Actualizaciones = z.object({
  estado: z.enum([
    'unsupported',
    'idle',
    'checking',
    'up-to-date',
    'available',
    'downloading',
    'ready',
    'error'
  ]),
  versionActual: z.string(),
  version: z.string().nullable(),
  notas: z.string().nullable(),
  publicadaEn: z.string().nullable(),
  bytes: z.number().nullable(),
  porcentaje: z.number(),
  bajados: z.number(),
  total: z.number(),
  bytesPorSegundo: z.number(),
  motivo: z
    .enum(['network', 'no_releases', 'unauthorized', 'not_configured', 'unknown'])
    .nullable(),
  buscadoEn: z.number().nullable()
});

export type Actualizaciones = z.infer<typeof Actualizaciones>;

interface Puente {
  version: () => Promise<unknown>;
  reloj: () => Promise<unknown>;
  reconciliar: () => Promise<unknown>;
  verElBuzon: () => Promise<unknown>;
  reintentarElBuzon: () => Promise<unknown>;
  descartarDelBuzon: (id: string, porque: string) => Promise<unknown>;
  actualizaciones: () => Promise<unknown>;
  buscarActualizacion: () => Promise<unknown>;
  descargarActualizacion: () => Promise<unknown>;
  instalarActualizacion: () => Promise<unknown>;
  alCambiarLaActualizacion: (escuchar: (estado: unknown) => void) => () => void;
}

function puente(): Puente | undefined {
  const enGlobal = (globalThis as { agk?: unknown }).agk;
  if (typeof enGlobal !== 'object' || enGlobal === null) return undefined;
  if (typeof (enGlobal as Puente).version !== 'function') return undefined;
  return enGlobal as Puente;
}

/** La version de la app, o `undefined` si no hay proceso principal detras. */
export async function versionDeLaApp(): Promise<string | undefined> {
  const p = puente();
  if (p === undefined) return undefined;
  const leido = Version.safeParse(await p.version());
  if (!leido.success) {
    console.error('[puente] app:version devolvió algo que no es una versión', leido.error);
    return undefined;
  }
  return leido.data;
}

/**
 * Si la hora de esta PC esta corrida, o `undefined` si no se puede saber.
 *
 * `undefined` cubre dos casos que para la pantalla son el mismo: no hay proceso
 * principal detras (`pnpm app`), o esta PC nunca se conecto y por lo tanto
 * nunca se pudo medir. En los dos, lo correcto es no decir nada — un aviso que
 * no se puede sostener es peor que ninguno.
 */
export async function estadoDelReloj(): Promise<EstadoDelReloj | undefined> {
  const p = puente();
  if (p === undefined || typeof p.reloj !== 'function') return undefined;
  const crudo = await p.reloj();
  if (crudo === null) return undefined;
  const leido = Reloj.safeParse(crudo);
  if (!leido.success) {
    console.error('[reloj] el proceso principal devolvió algo inesperado', leido.error);
    return undefined;
  }
  return leido.data;
}

/**
 * Compara la replica contra el servidor, o `undefined` si no hay con que.
 *
 * `undefined` es "no hay proceso principal detras" (`pnpm app`). Todo lo demas
 * —sin sesion, sin replica, sin poder preguntar— vuelve como un motivo, porque
 * son cosas distintas que la pantalla dice distinto.
 */
export async function reconciliarElDia(): Promise<ResultadoReconciliacion | undefined> {
  const p = puente();
  if (p === undefined || typeof p.reconciliar !== 'function') return undefined;
  const leido = ResultadoReconciliacion.safeParse(await p.reconciliar());
  if (!leido.success) {
    console.error('[reconciliacion] el proceso principal devolvió algo inesperado', leido.error);
    return undefined;
  }
  return leido.data;
}

/* ==========================================================================
   EL BUZON, DEL LADO DE LA PANTALLA.

   Las tres devuelven `undefined` cuando no hay proceso principal detrás
   (`pnpm app`), igual que la reconciliación. Todo lo demás vuelve como un
   motivo, porque "no hay sesión" y "el servidor no contestó" se dicen distinto
   y se arreglan distinto.
   ========================================================================== */

/** Lo que sigue rechazado y sin resolver. */
export async function verElBuzon(): Promise<ResultadoDelBuzon | undefined> {
  const p = puente();
  if (p === undefined || typeof p.verElBuzon !== 'function') return undefined;
  const leido = ResultadoDelBuzon.safeParse(await p.verElBuzon());
  if (!leido.success) {
    console.error('[buzon] el proceso principal devolvió algo inesperado', leido.error);
    return undefined;
  }
  return leido.data;
}

/** Reintenta lo que se pueda. No descarta nada: eso lo decide una persona. */
export async function reintentarElBuzon(): Promise<ResultadoDeVaciar | undefined> {
  const p = puente();
  if (p === undefined || typeof p.reintentarElBuzon !== 'function') return undefined;
  const leido = ResultadoDeVaciar.safeParse(await p.reintentarElBuzon());
  if (!leido.success) {
    console.error('[buzon] el proceso principal devolvió algo inesperado', leido.error);
    return undefined;
  }
  return leido.data;
}

/**
 * Da una por perdida, con el motivo escrito.
 *
 * El motivo lo vuelve a exigir el main: que la pantalla lo pida no basta, y
 * este archivo existe justamente porque un renderer puede quedar hablando con
 * un main de otra versión.
 */
export async function descartarDelBuzon(
  id: string,
  porque: string
): Promise<ResultadoDeDescartar | undefined> {
  const p = puente();
  if (p === undefined || typeof p.descartarDelBuzon !== 'function') return undefined;
  const leido = ResultadoDeDescartar.safeParse(await p.descartarDelBuzon(id, porque));
  if (!leido.success) {
    console.error('[buzon] el proceso principal devolvió algo inesperado', leido.error);
    return undefined;
  }
  return leido.data;
}

/* ==========================================================================
   LAS ACTUALIZACIONES.

   Cuatro funciones y ni una mas. La pantalla no elige version, ni URL, ni
   momento: pide, y despues lee el estado. Todo lo que decide —si corresponde
   buscar, si ya hay algo bajado, cuando se instala— vive en el main.
   ========================================================================== */

/** El estado ahora mismo, o `undefined` si no hay proceso principal detras. */
export async function estadoDeLaActualizacion(): Promise<Actualizaciones | undefined> {
  const p = puente();
  if (p === undefined || typeof p.actualizaciones !== 'function') return undefined;
  const leido = Actualizaciones.safeParse(await p.actualizaciones());
  if (!leido.success) {
    console.error('[updater] el proceso principal devolvió algo inesperado', leido.error);
    return undefined;
  }
  return leido.data;
}

/**
 * Enterarse del avance sin preguntar. Devuelve como dejar de escuchar.
 *
 * Una fila que no se puede leer se DESCARTA y no se avisa: acá lo que llega es
 * el mismo estado otra vez, cinco veces por segundo, y una pantalla que se
 * rompe por un avance mal formado sería peor que una que se queda con el
 * anterior. Es la diferencia con `useConsulta`, donde una fila descartada es
 * una venta que no se ve.
 */
export function alCambiarLaActualizacion(
  escuchar: (estado: Actualizaciones) => void
): () => void {
  const p = puente();
  if (p === undefined || typeof p.alCambiarLaActualizacion !== 'function') return () => undefined;
  return p.alCambiarLaActualizacion((crudo) => {
    const leido = Actualizaciones.safeParse(crudo);
    if (leido.success) escuchar(leido.data);
    else console.error('[updater] llegó un estado inesperado', leido.error);
  });
}

/**
 * Un verbo del updater, si el main de enfrente lo tiene.
 *
 * La comprobación por verbo y no una sola por el puente entero: este archivo
 * existe porque un renderer nuevo puede quedar hablando con un main viejo, y
 * ese main viejo tiene `version` —lo que mira `puente()`— y no tiene esto. Un
 * `?.` sobre una propiedad ausente no alcanza: `p.buscar()` con `buscar`
 * indefinido es un TypeError, no un undefined.
 */
async function pedir(verbo: 'buscarActualizacion' | 'descargarActualizacion' | 'instalarActualizacion'): Promise<void> {
  const p = puente();
  if (p === undefined || typeof p[verbo] !== 'function') return;
  await p[verbo]();
}

/** Buscar, bajar, instalar. Los tres son pedidos: el main decide. */
export async function buscarActualizacion(): Promise<void> {
  await pedir('buscarActualizacion');
}

export async function descargarActualizacion(): Promise<void> {
  await pedir('descargarActualizacion');
}

/**
 * Cierra la app e instala. NO devuelve nada útil: si funciona, este proceso
 * deja de existir antes de que la promesa se resuelva.
 */
export async function instalarActualizacion(): Promise<void> {
  await pedir('instalarActualizacion');
}
