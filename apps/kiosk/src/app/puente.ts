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

interface Puente {
  version: () => Promise<unknown>;
  reloj: () => Promise<unknown>;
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
