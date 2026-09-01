/**
 * auth-pin — LA PUERTA.
 *
 * Recibe seis digitos y nada mas. La pantalla de entrada NO pregunta quien sos
 * (README 5.8): no hay lista de usuarios ni campo de nombre, asi que esta
 * funcion es la que resuelve el PIN a una persona y le devuelve su sesion.
 *
 * ES LA UNICA FUNCION SIN verify_jwt, y no puede ser de otra forma: el login
 * ocurre antes de que exista un JWT. Por eso lleva freno propio.
 *
 * El `hash.ts` de al lado NO se edita: lo pone el deploy leyendo
 * packages/core/src/auth/hash.ts, para que el hash que se calcula aca y el que
 * calcula Electron sin red sean literalmente el mismo codigo. Ver
 * scripts/deploy-auth-pin.mjs.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { quienTienePin } from './hash.ts';

/** Diez fallos en cinco minutos y esa IP descansa. */
const FALLOS_PERMITIDOS = 10;
const VENTANA = '5 minutes';

const LARGO_PIN = 6;
const ES_PIN = /^[0-9]{6}$/;

/** El correo del empleado. No se usa para escribirle: es su identificador en GoTrue. */
const correoDe = (id: string) => `${id}@kiosk.apple-green.local`;

/**
 * La base devuelve `pin_hash`; quienTienePin pide `pinHash`. Se traduce
 * explicito y no con un cast: un cast habria compilado y devuelto siempre
 * "PIN incorrecto", con todo lo demas funcionando — el peor tipo de bug.
 */
interface Empleado {
  id: string;
  nombre: string;
  rol: 'owner' | 'employee';
  pinHash: string;
}

/**
 * CORS, con lista blanca y no con `*`.
 *
 * Hace falta porque quien llama es un navegador: el renderer de Electron. En
 * desarrollo su origen es localhost; empaquetado, la pagina se sirve por
 * file:// y el navegador manda `Origin: null`.
 *
 * No se abre a todo el mundo. Con `*`, una pagina cualquiera podria probar PIN
 * desde el navegador de un visitante — usando SU direccion IP, que es
 * justamente contra lo que cuenta el freno. Nadie mas que la app tiene motivo
 * para llamar aca.
 */
function origenPermitido(origen: string | null): string | null {
  if (origen === null || origen === 'null') return 'null';
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origen)) return origen;
  return null;
}

const cabecerasCors = (origen: string | null): Record<string, string> => {
  const permitido = origenPermitido(origen);
  if (permitido === null) return {};
  return {
    'Access-Control-Allow-Origin': permitido,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
};

Deno.serve(async (req: Request) => {
  const cors = cabecerasCors(req.headers.get('Origin'));

  const json = (cuerpo: unknown, status: number) =>
    new Response(JSON.stringify(cuerpo), {
      status,
      headers: { 'Content-Type': 'application/json', ...cors }
    });

  // El preflight va ANTES del chequeo de metodo: un OPTIONS que devuelve 405 es
  // exactamente lo que hacia que el navegador ni intentara el POST.
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  if (req.method !== 'POST') return json({ error: 'metodo' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const servicio = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !servicio || !anon) return json({ error: 'configuracion' }, 500);

  const admin = createClient(url, servicio, { auth: { persistSession: false } });

  // El primero de x-forwarded-for: los siguientes los puede poner quien llama.
  const ip = (req.headers.get('x-forwarded-for') ?? 'desconocida').split(',')[0].trim();

  let pin = '';
  try {
    const cuerpo = await req.json();
    pin = typeof cuerpo?.pin === 'string' ? cuerpo.pin : '';
  } catch {
    return json({ error: 'cuerpo' }, 400);
  }

  // Se revisa la FORMA antes de tocar la base: seis digitos. Un cuerpo raro no
  // merece una consulta ni 650 ms de CPU.
  if (pin.length !== LARGO_PIN || !ES_PIN.test(pin)) {
    return json({ error: 'pin' }, 400);
  }

  // --- El freno -------------------------------------------------------------
  const { data: fallos } = await admin.rpc('fallos_recientes', {
    p_ip: ip,
    p_ventana: VENTANA
  });

  if (typeof fallos === 'number' && fallos >= FALLOS_PERMITIDOS) {
    // 429 y no 401: al que esta probando se le dice que pare, y al empleado de
    // verdad se le puede mostrar "espera un momento" en vez de "PIN incorrecto",
    // que lo mandaria a probar otro PIN suyo que tampoco va a entrar.
    return json({ error: 'demasiados-intentos' }, 429);
  }

  // --- Quien tiene ese PIN --------------------------------------------------
  // Solo los activos: desactivar a alguien en Ajustes tiene que cerrarle la
  // puerta, y el soft delete tiene que valer lo mismo que un borrado.
  const { data: empleados, error } = await admin
    .from('employees')
    .select('id, name, role, pin_hash')
    .eq('is_active', true)
    .is('deleted_at', null);

  if (error) return json({ error: 'base' }, 500);

  const lista: Empleado[] = (empleados ?? []).map((e: Record<string, string>) => ({
    id: e.id,
    nombre: e.name,
    rol: e.role as 'owner' | 'employee',
    pinHash: e.pin_hash
  }));

  const quien = await quienTienePin<Empleado>(pin, lista);

  await admin.from('auth_attempts').insert({ ip, ok: quien !== null });

  if (quien === null) {
    // Sin decir si el PIN existe, ni cuantos empleados hay, ni nada.
    return json({ error: 'pin-incorrecto' }, 401);
  }

  // --- La sesion ------------------------------------------------------------
  // El PIN NO es la contrasena del usuario de GoTrue: seis digitos serian una
  // contrasena pesima, y ademas quedarian sujetos a las reglas de contrasena de
  // Supabase. Se emite un enlace de un solo uso con service_role y se canjea en
  // el acto, que es el camino que Supabase documenta para auth propia.
  //
  // ──────────────────────────────────────────────────────────────────────────
  // CARRERA CONOCIDA, con su mecanismo medido en los logs de auth:
  //
  //   error: "One-time token not found", error_code: "otp_expired", path: /verify
  //
  // GoTrue guarda UN solo token de un solo uso POR USUARIO. Dos logins del
  // MISMO empleado que se solapen se pisan el token entre si: el segundo
  // generateLink invalida el del primero, y el verifyOtp del primero falla.
  //
  // Cuando pasa de verdad: el mismo empleado entrando en el mostrador y en el
  // kiosko de autoservicio con segundos de diferencia. Raro, y el sintoma es
  // "PIN incorrecto, proba de nuevo" — recuperable, sin perdida de datos.
  //
  // EL ARREGLO DE FONDO no es un reintento: reintentar dentro de una carrera
  // sigue siendo una carrera, con mas confianza y el mismo agujero. Es dejar de
  // usar tokens de un solo uso y darle a cada usuario de GoTrue una contrasena
  // derivada de un secreto del servidor —HMAC(secreto, employee_id)— para
  // entrar con signInWithPassword, que no tiene estado y no se pisa. Cuesta un
  // secreto nuevo que administrar y tocar el alta de empleados, asi que va con
  // Ajustes (F5) o con el endurecimiento de F6.
  // ──────────────────────────────────────────────────────────────────────────
  const { data: enlace, error: errorEnlace } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: correoDe(quien.id)
  });

  if (errorEnlace || !enlace?.properties?.hashed_token) {
    return json({ error: 'sesion' }, 500);
  }

  const publico = createClient(url, anon, { auth: { persistSession: false } });
  const { data: sesion, error: errorSesion } = await publico.auth.verifyOtp({
    token_hash: enlace.properties.hashed_token,
    type: 'email'
  });

  if (errorSesion || !sesion.session) return json({ error: 'sesion' }, 500);

  return json(
    {
      // El rol viaja tambien en el JWT, puesto por custom_access_token_hook.
      // Esto es para que la pantalla pueda saludar sin abrir el token.
      empleado: { id: quien.id, nombre: quien.nombre, rol: quien.rol },
      session: {
        access_token: sesion.session.access_token,
        refresh_token: sesion.session.refresh_token,
        expires_at: sesion.session.expires_at
      }
    },
    200
  );
});
