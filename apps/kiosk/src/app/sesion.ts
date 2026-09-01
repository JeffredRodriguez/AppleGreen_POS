/**
 * LA SESION, DEL LADO DE LA PANTALLA.
 *
 * Ya no hay costuron: el login verifica de verdad. Los seis digitos cruzan el
 * IPC, el proceso principal decide contra `auth-pin` o —si no hay red— contra
 * la foto local, y de vuelta llegan un nombre y un rol.
 *
 * EL TOKEN NUNCA LLEGA HASTA ACA. Se queda en el main, cifrado con safeStorage
 * (README 5.8). El renderer es lo unico que carga codigo de la red, y un
 * refresh token de larga vida no tiene nada que hacer en ese proceso.
 *
 * Los textos que ve el empleado se deciden aca y no en el main, que emite
 * clases de error (README 11).
 */
import { z } from 'zod';

export interface Sesion {
  nombre: string;
  rol: 'owner' | 'employee';
  /** Si se entro sin internet. La pantalla lo dice; no cambia lo que se puede hacer. */
  sinRed: boolean;
}

const Resultado = z.object({
  ok: z.boolean(),
  via: z.enum(['red', 'local']).optional(),
  nombre: z.string().optional(),
  rol: z.enum(['owner', 'employee']).optional(),
  error: z
    .enum(['pin-incorrecto', 'demasiados-intentos', 'sin-datos-locales', 'configuracion'])
    .optional()
});

/** El texto para el mostrador. Corto, y dice que hacer. */
const MENSAJE: Record<string, string> = {
  'pin-incorrecto': 'PIN incorrecto. Probá de nuevo.',
  'demasiados-intentos': 'Demasiados intentos. Esperá un momento.',
  'sin-datos-locales': 'Esta PC nunca se conectó. Necesita internet la primera vez.',
  configuracion: 'Falta configurar el servidor. Avisá a soporte.'
};

interface PuenteAuth {
  entrar: (pin: string) => Promise<unknown>;
  salir: () => Promise<unknown>;
}

function puenteAuth(): PuenteAuth | undefined {
  const enGlobal = (globalThis as { agk?: unknown }).agk;
  if (typeof enGlobal !== 'object' || enGlobal === null) return undefined;
  if (typeof (enGlobal as PuenteAuth).entrar !== 'function') return undefined;
  return enGlobal as PuenteAuth;
}

export class ErrorDeLogin extends Error {}

export async function entrarConPin(pin: string): Promise<Sesion> {
  const puente = puenteAuth();

  if (puente === undefined) {
    // `pnpm app` corre el renderer en un navegador, sin proceso principal
    // detras. No hay donde guardar una sesion ni con que verificar un PIN, asi
    // que NO se inventa una: antes esto devolvia "Sesion sin verificar" y
    // dejaba entrar con cualquier cosa, que es justo lo que hay que evitar
    // ahora que el login existe de verdad.
    throw new ErrorDeLogin('El login necesita la aplicación de escritorio. Usá pnpm dev.');
  }

  const leido = Resultado.safeParse(await puente.entrar(pin));
  if (!leido.success) {
    console.error('[auth] el proceso principal devolvió algo inesperado', leido.error);
    throw new ErrorDeLogin('No se pudo verificar el PIN.');
  }

  const r = leido.data;
  if (!r.ok || r.nombre === undefined || r.rol === undefined) {
    throw new ErrorDeLogin(MENSAJE[r.error ?? ''] ?? 'No se pudo verificar el PIN.');
  }

  return { nombre: r.nombre, rol: r.rol, sinRed: r.via === 'local' };
}

export async function salirDeLaSesion(): Promise<void> {
  await puenteAuth()?.salir();
}
