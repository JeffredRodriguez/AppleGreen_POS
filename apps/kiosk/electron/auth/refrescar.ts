/**
 * MANTENER LA SESION VIVA.
 *
 * El access token dura SESENTA MINUTOS (medido). El motor de sync necesita uno
 * valido para subir cualquier cosa, asi que sin esto la app deja de sincronizar
 * una hora despues de entrar — y el sintoma seria una cola que crece sin que
 * nadie vea un error.
 *
 * Es el punto critico del README 5.8, escrito ahi con todas las letras:
 *
 * > Si vence durante el corte, al volver la red no sincroniza hasta que alguien
 * > vuelva a autenticarse — y si el dueno no esta, las ordenes del dia se
 * > quedan en la PC.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL REFRESH TOKEN SE ROTA. Verificado contra el servidor: cada refresco
 * devuelve uno NUEVO y consume el anterior. Si no se guarda el nuevo, el
 * siguiente refresco —despues de reiniciar la PC, por ejemplo— usa uno ya
 * gastado, falla, y hay que teclear el PIN otra vez. Justo lo que esto existe
 * para evitar.
 *
 * Por eso `refrescar` GUARDA antes de devolver, y no le deja esa
 * responsabilidad a quien llama.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { guardarSesion, leerSesion } from './sessionStore.js';
import type { SesionGuardada } from './sessionStore.js';

/**
 * Cinco minutos de margen.
 *
 * No se espera a que venza: entre que el motor pide credenciales y las usa
 * pasa tiempo, y un token que vence en el camino se ve como un 401 aleatorio.
 * El margen convierte un error intermitente en una renovacion tranquila.
 */
export const MARGEN_SEGUNDOS = 300;

/** Si conviene renovar ya. Pura, para poder probar los bordes. */
export function haceFaltaRefrescar(
  expiresAt: number,
  ahoraSegundos: number,
  margen: number = MARGEN_SEGUNDOS
): boolean {
  return expiresAt - margen <= ahoraSegundos;
}

interface RespuestaRefresco {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  expires_in?: number;
}

/**
 * Devuelve una sesion utilizable, renovando si hace falta, o `null`.
 *
 * `null` significa "hay que teclear el PIN": o no hay sesion guardada, o el
 * refresh token ya no sirve. NO se distingue de un fallo de red a proposito —
 * quien llama decide, y sin red el motor de sync no iba a poder subir nada de
 * todos modos.
 */
export async function sesionUtilizable(
  url: string,
  anon: string,
  ahoraSegundos: number = Math.floor(Date.now() / 1000)
): Promise<SesionGuardada | null> {
  const guardada = leerSesion();
  if (guardada === null) return null;

  if (!haceFaltaRefrescar(guardada.expiresAt, ahoraSegundos)) return guardada;

  let datos: RespuestaRefresco;
  try {
    const respuesta = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: guardada.refreshToken }),
      signal: AbortSignal.timeout(10000)
    });
    if (!respuesta.ok) {
      // El refresh token vencio o ya se uso. La sesion guardada no sirve mas, y
      // dejarla puesta solo haria que cada intento fallara igual.
      console.error('[auth] el refresh token fue rechazado', respuesta.status);
      return null;
    }
    datos = (await respuesta.json()) as RespuestaRefresco;
  } catch (causa) {
    // Sin red. La sesion guardada sigue siendo la mejor que hay: puede que su
    // token todavia sirva para algo, y de todas formas sin red no se sube nada.
    console.error('[auth] no se pudo refrescar la sesion', causa);
    return guardada;
  }

  if (datos.access_token === undefined || datos.refresh_token === undefined) return null;

  const renovada: SesionGuardada = {
    ...guardada,
    accessToken: datos.access_token,
    refreshToken: datos.refresh_token,
    expiresAt: datos.expires_at ?? ahoraSegundos + (datos.expires_in ?? 3600),
    guardadaEn: new Date().toISOString()
  };

  // GUARDAR ANTES DE DEVOLVER. El token viejo ya esta consumido: si el proceso
  // muriera entre devolver y guardar, la PC quedaria sin poder refrescar nunca.
  guardarSesion(renovada);
  return renovada;
}
