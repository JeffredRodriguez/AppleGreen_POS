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

/** Lo que contesto la nube, ya reducido a los tres casos que cambian la decision. */
export type RespuestaRed =
  | { tipo: 'ok'; datos: RespuestaAuthPin }
  | { tipo: 'rechazo'; codigo: number }
  | { tipo: 'sin-red' };

/** Lo que la PC sabe. Se pide una sola vez y se pasa entero, para no consultar dos veces. */
export interface LoQueSabeLaPC {
  quien: { empleadoId: string; nombre: string; rol: 'owner' | 'employee' } | null;
  hayFoto: boolean;
}

/**
 * LA DECISION, SIN EFECTOS.
 *
 * Separada del resto a proposito: mientras vivio dentro de `entrar()` no se
 * podia probar, porque ese archivo importa `electron` de forma transitiva. Y la
 * regla mas delicada del login es justamente esta — que un rechazo de la nube
 * NO caiga a local— , asi que dejarla sin test era dejar sin red lo unico que
 * de verdad hay que sostener.
 */
export function decidir(red: RespuestaRed, local: LoQueSabeLaPC): ResultadoEntrada {
  if (red.tipo === 'ok') {
    const { empleado } = red.datos;
    return { ok: true, via: 'red', nombre: empleado.nombre, rol: empleado.rol };
  }

  if (red.tipo === 'rechazo') {
    // NO se cae a local. La nube contesto: caer a local seria decirle que si a
    // un PIN que el servidor ya rechazo — por ejemplo el de alguien que acaban
    // de desactivar en Ajustes, y cuya foto local todavia lo tiene activo.
    return {
      ok: false,
      error: red.codigo === 429 ? 'demasiados-intentos' : 'pin-incorrecto'
    };
  }

  if (local.quien !== null) {
    return { ok: true, via: 'local', nombre: local.quien.nombre, rol: local.quien.rol };
  }

  // Se distinguen porque la pantalla SI puede hacer algo distinto: con "PIN
  // incorrecto" se vuelve a intentar; con "esta PC nunca se conecto" no, y
  // decirle a alguien que su PIN esta mal cuando el problema es otro lo manda a
  // probar PIN que tampoco van a entrar.
  return { ok: false, error: local.hayFoto ? 'pin-incorrecto' : 'sin-datos-locales' };
}

async function pedirSesion(
  url: string,
  anon: string,
  pin: string
): Promise<RespuestaRed> {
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

  const red = await pedirSesion(url, anon, pin);

  // Lo local solo se consulta si hizo falta: con la nube contestando, mirar la
  // foto seria trabajo que no cambia ninguna respuesta.
  const local: LoQueSabeLaPC =
    red.tipo === 'sin-red'
      ? {
          quien: await entrarSinRed(pin, cacheDeEmpleados),
          hayFoto: (await cacheDeEmpleados.activos()).length > 0
        }
      : { quien: null, hayFoto: false };

  const resultado = decidir(red, local);

  // Los efectos van DESPUES de decidir, y solo si la nube dijo que si: una
  // entrada local no tiene sesion que guardar ni foto que refrescar.
  if (resultado.ok && red.tipo === 'ok') {
    const { empleado, session } = red.datos;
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
  }

  return resultado;
}

export function salir(): void {
  borrarSesion();
}
