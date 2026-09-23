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
 * QUE EL USUARIO DE GOTRUE SEA EL EMPLEADO, Y NO UN DESCONOCIDO CON SU CORREO.
 *
 * ──────────────────────────────────────────────────────────────────────────
 * EL BUG QUE ESTO ARREGLA, Y POR QUE NO SE VEIA.
 *
 * `generateLink({ type: 'magiclink' })` CREA EL USUARIO si no existe — y le
 * pone un uuid nuevo, no el del empleado. O sea que a todo el que se dio de
 * alta desde Ajustes, GoTrue le fabrico un usuario ajeno: mismo correo, otro
 * id.
 *
 * Y el login funcionaba. Devolvia 200, con su sesion y todo. Lo que NO
 * funcionaba era todo lo demas: `custom_access_token_hook` busca al empleado
 * por `user_id`, no lo encuentra, y BORRA los claims `employee_id` y
 * `employee_role`. Con esos claims vacios, `es_empleado()` es falso y las 32
 * policies dicen que no. Esa persona entra, y despues no puede leer el
 * catalogo ni escribir una orden: cada venta suya termina en el buzon con un
 * 403 «la orden dice ser de otro empleado».
 *
 * La regla del proyecto es "un empleado ES un usuario: employees.id =
 * auth.users.id" (migracion 20260831231009). Esto la hace cumplir: el usuario
 * se crea a proposito, con el id del empleado, ANTES de pedir el enlace.
 *
 * REPARA LO YA ROTO. Si el correo lo tiene un usuario ajeno —de los que dejo
 * `generateLink`—, se borra y se crea el bueno. Ese usuario no es de nadie: no
 * tiene claims, no tiene datos colgando y nada lo referencia; lo unico que
 * hacia era ocupar el correo del empleado de verdad.
 * ──────────────────────────────────────────────────────────────────────────
 */
/**
 * Lo poco que se le pide al cliente de admin, escrito a mano.
 *
 * Es la superficie que usa `asegurarLaIdentidad` y nada mas: asi se lee de un
 * vistazo con que permisos trabaja esta funcion, que es justo lo que importa
 * en el unico archivo del proyecto que corre con `service_role`.
 */
interface AdminDeAuth {
  auth: {
    admin: {
      getUserById: (id: string) => Promise<{ data: { user: unknown } | null }>;
      createUser: (
        atributos: { id: string; email: string; email_confirm: boolean }
      ) => Promise<{ error: unknown }>;
      deleteUser: (id: string) => Promise<{ error: unknown }>;
      listUsers: (
        pagina: { page: number; perPage: number }
      ) => Promise<{ data: { users: { id: string; email?: string }[] } | null; error: unknown }>;
    };
  };
}

async function asegurarLaIdentidad(admin: AdminDeAuth, id: string): Promise<boolean> {
  const correo = correoDe(id);

  const { data: porId } = await admin.auth.admin.getUserById(id);
  if (porId?.user) return true;

  const creado = await admin.auth.admin.createUser({
    id,
    email: correo,
    // Sin esto queda pendiente de confirmar, y un usuario sin confirmar no es
    // lo que espera el verifyOtp de mas abajo.
    email_confirm: true
  });
  if (!creado.error) return true;

  const ajeno = await quienTieneEseCorreo(admin, correo);
  if (ajeno === null || ajeno === id) return false;

  const borrado = await admin.auth.admin.deleteUser(ajeno);
  if (borrado.error) return false;

  const segundo = await admin.auth.admin.createUser({
    id,
    email: correo,
    email_confirm: true
  });
  return !segundo.error;
}

/**
 * El id del usuario que tiene ese correo, si hay alguno.
 *
 * Se pagina a mano porque la API de admin no busca por correo. Solo se llega
 * aca cuando `createUser` choco, o sea una vez por empleado roto y nunca mas:
 * el camino normal es el `getUserById` de arriba.
 */
async function quienTieneEseCorreo(admin: AdminDeAuth, correo: string): Promise<string | null> {
  const POR_PAGINA = 200;
  for (let pagina = 1; pagina <= 10; pagina++) {
    const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: POR_PAGINA });
    const usuarios: { id: string; email?: string }[] = data?.users ?? [];
    if (error || usuarios.length === 0) return null;
    const encontrado = usuarios.find((u) => u.email === correo);
    if (encontrado) return encontrado.id;
    if (usuarios.length < POR_PAGINA) return null;
  }
  return null;
}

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
  // PRIMERO LA IDENTIDAD. Sin esto, `generateLink` crea el usuario por su
  // cuenta y le pone un uuid que no es el del empleado — ver arriba.
  if (!(await asegurarLaIdentidad(admin, quien.id))) {
    return json({ error: 'sesion' }, 500);
  }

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
