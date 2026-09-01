/**
 * EL LOGIN, DECIDIENDO ENTRE LA NUBE Y LA PC.
 *
 * Primero se intenta `auth-pin`, porque una sesion de verdad es lo unico que
 * deja sincronizar. Si la red no contesta A TIEMPO, se entra contra la foto
 * local y se sigue trabajando: el corte de internet no puede cerrar la caja.
 *
 * EL TIMEOUT ES LA PIEZA IMPORTANTE, y es lo que `navigator.onLine` no puede
 * resolver: con el wifi pegado al router y el internet caido mas adelante, el
 * navegador dice que hay red y el fetch se queda esperando. Un cajero con un
 * cliente enfrente no espera treinta segundos. Cuatro y se pasa a local.
 *
 * Que este archivo viva en el proceso principal no es un detalle: la sesion se
 * guarda con `safeStorage`, que solo existe aca, y ademas asi el fetch no pasa
 * por CORS ni por el sandbox del renderer.
 */
import { entrarSinRed } from './offlineAuth.js';
import { cacheDeEmpleados, guardarFoto } from './cacheDeEmpleados.js';
import { borrarSesion, guardarSesion } from './sessionStore.js';
import type { EmpleadoLocal } from './offlineAuth.js';

/** Cuatro segundos. Mas que eso, en un mostrador, es una app colgada. */
const MS_ESPERA_RED = 4000;

export interface ResultadoEntrada {
  ok: boolean;
  /** 'red' o 'local': la pantalla lo usa para avisar que se entro sin conexion. */
  via?: 'red' | 'local';
  nombre?: string;
  rol?: 'owner' | 'employee';
  /** Clase de error, nunca un texto de interfaz: eso lo decide el renderer. */
  error?: 'pin-incorrecto' | 'demasiados-intentos' | 'sin-datos-locales' | 'configuracion';
}

interface RespuestaAuthPin {
  empleado: { id: string; nombre: string; rol: 'owner' | 'employee' };
  session: { access_token: string; refresh_token: string; expires_at: number };
}

async function pedirSesion(
  url: string,
  anon: string,
  pin: string
): Promise<{ tipo: 'ok'; datos: RespuestaAuthPin } | { tipo: 'rechazo'; codigo: number } | { tipo: 'sin-red' }> {
  const corte = AbortSignal.timeout(MS_ESPERA_RED);
  try {
    const respuesta = await fetch(`${url}/functions/v1/auth-pin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
      signal: corte
    });

    if (respuesta.ok) return { tipo: 'ok', datos: (await respuesta.json()) as RespuestaAuthPin };
    // 401 y 429 son respuestas del servidor: la nube CONTESTO. No se cae a
    // local, porque local diria que si a un PIN que la nube ya rechazo.
    return { tipo: 'rechazo', codigo: respuesta.status };
  } catch {
    // Timeout, DNS, socket. Aca si no hubo nube.
    return { tipo: 'sin-red' };
  }
}

/** La foto se refresca en cada entrada con red, para que el corte encuentre datos frescos. */
async function refrescarFoto(url: string, anon: string, accessToken: string): Promise<void> {
  try {
    const respuesta = await fetch(
      `${url}/rest/v1/employees?select=id,name,role,pin_hash,is_active&deleted_at=is.null`,
      { headers: { apikey: anon, Authorization: `Bearer ${accessToken}` } }
    );
    if (!respuesta.ok) return;

    const filas = (await respuesta.json()) as {
      id: string;
      name: string;
      role: 'owner' | 'employee';
      pin_hash: string;
      is_active: boolean;
    }[];

    const foto: EmpleadoLocal[] = filas.map((f) => ({
      id: f.id,
      nombre: f.name,
      rol: f.role,
      pinHash: f.pin_hash,
      activo: f.is_active
    }));
    guardarFoto(foto);
  } catch (causa) {
    // Que falle la foto no puede tumbar un login que ya funciono. Lo unico que
    // se pierde es poder entrar sin red mas adelante, y eso se recupera en la
    // proxima entrada con red.
    console.error('[auth] no se pudo refrescar la foto de empleados', causa);
  }
}

export async function entrar(pin: string): Promise<ResultadoEntrada> {
  // Vacio y no undefined: electron.vite.config las inyecta en tiempo de build,
  // y una variable que falta llega como cadena vacia.
  const url = process.env['SUPABASE_URL'] ?? '';
  const anon = process.env['SUPABASE_ANON_KEY'] ?? '';
  if (url === '' || anon === '') return { ok: false, error: 'configuracion' };

  const intento = await pedirSesion(url, anon, pin);

  if (intento.tipo === 'ok') {
    const { empleado, session } = intento.datos;
    guardarSesion({
      empleadoId: empleado.id,
      nombre: empleado.nombre,
      rol: empleado.rol,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt: session.expires_at,
      guardadaEn: new Date().toISOString()
    });
    await refrescarFoto(url, anon, session.access_token);
    return { ok: true, via: 'red', nombre: empleado.nombre, rol: empleado.rol };
  }

  if (intento.tipo === 'rechazo') {
    return {
      ok: false,
      error: intento.codigo === 429 ? 'demasiados-intentos' : 'pin-incorrecto'
    };
  }

  // --- Sin red: contra lo que la PC sabe ------------------------------------
  const quien = await entrarSinRed(pin, cacheDeEmpleados);
  if (quien === null) {
    const hayFoto = (await cacheDeEmpleados.activos()).length > 0;
    // Se distinguen porque la pantalla SI puede hacer algo distinto: con "PIN
    // incorrecto" se vuelve a intentar; con "esta PC nunca se conecto" no, y
    // decirle a alguien que su PIN esta mal cuando el problema es otro lo manda
    // a probar PIN que tampoco van a entrar.
    return { ok: false, error: hayFoto ? 'pin-incorrecto' : 'sin-datos-locales' };
  }

  return { ok: true, via: 'local', nombre: quien.nombre, rol: quien.rol };
}

export function salir(): void {
  borrarSesion();
}
