import { join } from 'node:path';
import { BrowserWindow, app, crashReporter, ipcMain, session, shell } from 'electron';
import { entrar, salir } from '../auth/entrar.js';
import { borrarSesionSiSigue, leerSesion } from '../auth/sessionStore.js';
import { estadoDelReloj } from '../clockOffset.js';
import {
  apagarSync,
  baseLocal,
  cerrarReplica,
  descartarDelBuzonPorId,
  encenderSync,
  reconciliarElDia,
  reintentarElBuzon,
  verElBuzon
} from '../sync/replica.js';
import { abrirElPuenteDeDatos, cerrarElPuenteDeDatos } from '../datos/puente.js';
import { abrirElPuenteDeImpresion } from '../printing/puente.js';
import {
  abrirElPuenteDeActualizaciones,
  cerrarElPuenteDeActualizaciones
} from '../updater.js';
import {
  abrirElEsquemaDeFotos,
  abrirElPuenteDeFotos,
  declararElEsquemaDeFotos,
  mantenerLasFotosAlDia,
  pararLasFotos
} from '../imagenes/puente.js';
import iconoPng from '../../build/icon.png?asset';
import iconoIco from '../../build/icon.ico?asset';

/**
 * LA MARCA EN LA VENTANA.
 *
 * `build/icon.*` ya existia y ya es la marca: de ahi saca electron-builder el
 * icono que incrusta en el .exe. Pero eso solo viste al ARCHIVO — la ventana y
 * su boton en la barra de tareas se quedaban con el rombo de Electron, que es
 * lo que se ve todo el dia en desarrollo y lo que aparece si algun dia se
 * arranca sin instalador.
 *
 * El .ico en Windows y el .png en el resto: Electron no lee .ico fuera de
 * Windows, y ahi un icono roto es peor que ninguno.
 */
const elIcono = process.platform === 'win32' ? iconoIco : iconoPng;

/**
 * El proceso principal.
 *
 * En F0 hace una sola cosa: abrir la ventana, bien. La replica SQLite, la
 * impresora, el updater y la sesion viven aca tambien (README 5.2), pero llegan
 * con su fase — meterlas antes seria codigo sin nada que probar.
 */

/**
 * Volcados locales cuando la app se cierra sola. `uploadToServer: false` porque
 * no hay a donde subirlos ni presupuesto para un servicio de errores: los
 * archivos quedan en userData y entran en el zip de diagnostico (README 5.14).
 * No cuesta nada y es la unica pista cuando la app desaparece de golpe.
 *
 * Va antes de `app.whenReady()`, o no engancha.
 */
crashReporter.start({ submitURL: '', uploadToServer: false });

/**
 * El esquema de las fotos, declarado antes de que la app este lista.
 *
 * Va aca por la misma razon que el crashReporter: mas tarde no engancha.
 * `registerSchemesAsPrivileged` solo se puede llamar antes de `whenReady`, y
 * sin sus privilegios el esquema queda como un origen opaco y las imagenes no
 * cargan (imagenes/puente.ts).
 */
declararElEsquemaDeFotos();

/**
 * Dos instancias de un POS en la misma PC escribiendo la misma base local es la
 * clase de fallo que despues nadie puede explicar. Se corta antes de que exista
 * la base, no despues.
 */
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

/** La version sale de package.json, que es lo que se publica. Nunca de una
    constante en la UI, que se olvida de actualizar. */
ipcMain.handle('app:version', () => app.getVersion());

// El login vive en el main y no en el renderer por tres razones: la sesion se
// guarda con safeStorage, que solo existe aca; el fetch no pasa por CORS ni por
// el sandbox; y el PIN no queda dando vueltas en el proceso que carga codigo de
// la red. El renderer manda seis digitos y recibe un nombre y un rol.
ipcMain.handle('auth:entrar', async (_evento, pin: unknown) => {
  if (typeof pin !== 'string') return { ok: false, error: 'pin-incorrecto' };

  const resultado = await entrar(pin);

  // La sincronizacion arranca DESPUES de entrar y solo si se entro: sin sesion
  // no hay token, y sin token el motor solo acumula intentos fallidos.
  //
  // Y no se espera: encender la replica puede tardar, y la pantalla no tiene
  // por que mirar una ruedita mientras tanto. Si falla, se vende igual —ese es
  // el punto entero de la arquitectura offline— y queda en la consola.
  if (resultado.ok) {
    void encenderSync().then((abrio) => {
      // Las fotos empiezan a bajarse con la base ABIERTA, no con la conexion:
      // `mantenerLasFotosAlDia` mira el catalogo local y baja lo que falte
      // cuando haya red. Sin red no hace nada y no es un error.
      // La base se le PASA. `imagenes/` no importa `sync/replica.ts` —el
      // trabajo diario de alla ya llama a la recoleccion de aca, y las dos
      // direcciones juntas serian un ciclo—. Juntarlas es trabajo del main.
      if (abrio) void mantenerLasFotosAlDia(baseLocal());
    });
  }

  return resultado;
});

/**
 * Si el reloj de esta PC esta corrido (README 5.5).
 *
 * Vive en el main porque mide contra la red y escribe en userData, dos cosas
 * que el renderer no puede hacer. Lo que cruza es el numero y un booleano; el
 * texto que ve el empleado lo decide la pantalla, como con el login.
 */
ipcMain.handle('reloj:estado', () => estadoDelReloj());

/**
 * La reconciliacion del dia (README 5.19).
 *
 * Vive en el main porque compara la replica contra el servidor, y ninguna de
 * las dos cosas existe del lado del renderer. Lo que cruza es el informe
 * entero; el texto que ve la persona lo arma la pantalla.
 */
ipcMain.handle('sync:reconciliar', () => reconciliarElDia());

/* ----------------------------------------------------------------------------
   EL BUZON (README 5.11). Tres verbos: mirar, reintentar y descartar.

   Vive aca por lo mismo que la reconciliacion: habla con el servidor con el
   token de la sesion, y ese token no cruza el puente. Lo que el renderer manda
   es un id y un texto; todo lo demas lo pone este lado.

   Descartar NO tiene atajo: recibe el motivo y lo exige. Es la unica operacion
   del sistema que da por perdida una venta, y sin el motivo escrito seria un
   borrado con otro nombre.
   ---------------------------------------------------------------------------- */
ipcMain.handle('buzon:ver', () => verElBuzon());
ipcMain.handle('buzon:reintentar', () => reintentarElBuzon());
ipcMain.handle('buzon:descartar', (_evento, id: unknown, porque: unknown) => {
  if (typeof id !== 'string' || typeof porque !== 'string') {
    return { ok: false, motivo: 'sin-motivo' };
  }
  return descartarDelBuzonPorId(id, porque);
});

ipcMain.handle('auth:salir', async () => {
  /*
   * LA REPLICA PRIMERO, Y CON EL TOKEN TODAVIA PUESTO.
   *
   * Estaba al reves —borrar la sesion y despues desconectar— y eso garantizaba
   * que lo ultimo escrito NO subiera: `uploadData` pide la sesion y, sin ella,
   * se vuelve sin completar nada. Con el alta de un empleado adentro de la
   * cola, esa persona no podia entrar hasta que alguien mas volviera a entrar.
   *
   * El borrado de la sesion va al final Y comparado: mientras se espera a la
   * cola, la pantalla ya volvio al PIN y alguien puede haber entrado. Sin la
   * comparacion, este borrado tardio se llevaria puesta la sesion nueva.
   */
  const antes = leerSesion();
  await apagarSync();
  if (antes === null) salir();
  else borrarSesionSiSigue(antes.guardadaEn);
});

function crearVentana(): void {
  const ventana = new BrowserWindow({
    width: 1280,
    height: 800,
    // Debajo de esto el shell de barra lateral deja de tener sitio para el area
    // de contenido. La PC del mostrador esta muy por encima; el minimo existe
    // para que nadie la deje inservible arrastrando un borde.
    minWidth: 1024,
    minHeight: 700,
    // Con marco del sistema, a proposito. El demo dibuja su propia barra de
    // titulo y por eso puede sacarlo; aca todavia no hay ninguna, y una ventana
    // sin marco ni barra propia no se puede mover ni cerrar.
    // Sin `backgroundColor`. Seria un color escrito a mano fuera de la capa de
    // primitivos —check-tokens lo rechaza, y tiene razon: se desincroniza de la
    // paleta sin que nadie se entere—. Lo que evita el fogonazo blanco es la
    // linea de abajo: la ventana no se muestra hasta que pinto.
    show: false,
    autoHideMenuBar: true,
    title: 'Apple Green',
    // Empaquetado lo pisa el icono que electron-builder incrusta en el .exe
    // (electron-builder.yml -> win.icon), asi que esto NO reemplaza a aquel:
    // viste la ventana en desarrollo, que es donde no hay ningun .exe.
    icon: elIcono,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Se muestra cuando tiene algo que mostrar. Sin esto se ve el rectangulo
  // blanco del navegador antes del primer pintado, que sobre una interfaz
  // oscura es un fogonazo en la cara.
  ventana.once('ready-to-show', () => ventana.show());

  // Un enlace externo abre en el navegador del sistema, nunca una ventana de
  // Electron: una ventana sin nuestro preload y con nuestra sesion es
  // exactamente lo que no queremos que exista.
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  // Y la ventana que ya existe tampoco se va a ningun lado. Sin esto, arrastrar
  // un archivo adentro reemplaza la app por ese archivo, con el preload puesto.
  ventana.webContents.on('will-navigate', (evento, url) => {
    if (url !== ventana.webContents.getURL()) evento.preventDefault();
  });

  // En desarrollo el renderer lo sirve electron-vite; empaquetado es un archivo.
  const servidor = process.env['ELECTRON_RENDERER_URL'];
  if (servidor === undefined) void ventana.loadFile(join(__dirname, '../renderer/index.html'));
  else void ventana.loadURL(servidor);
}

app.whenReady().then(() => {
  /**
   * La politica de contenido, decidida aca y no en un <meta> del HTML: una
   * cabecera no se puede desactivar desde el documento.
   *
   * `default-src 'self'` y nada mas: la app no habla con ningun host. Aca
   * habia dos excepciones para Google Fonts; se fueron cuando las fuentes
   * entraron al bundle, que es el unico final aceptable para una app que corre
   * sin internet la mitad del tiempo.
   *
   * En desarrollo se afloja para los scripts, y hay que decir por que: Vite
   * inyecta el preambulo de React Fast Refresh como script INLINE, y con
   * `script-src 'self'` la ventana arranca en blanco con un
   * "can't detect preamble" en la consola. Empaquetado no existe ningun script
   * inline, asi que ahi la regla queda estricta — que es donde importa.
   *
   * `style-src 'unsafe-inline'` va en los dos: React escribe estilos en el
   * atributo `style` (el sacudon del login pasa su duracion por ahi), y eso lo
   * bloquea `style-src` sin la excepcion.
   */
  const enDesarrollo = !app.isPackaged;
  const politica = [
    "default-src 'self'",
    `script-src 'self'${enDesarrollo ? " 'unsafe-inline'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    // Las dos woff2 salen del bundle, asi que 'self' alcanza. `data:` esta
    // porque Vite puede incrustar un archivo chico en el CSS.
    "font-src 'self' data:",
    /*
     * `agk-img:` es el esquema propio que sirve la carpeta de fotos bajadas
     * (imagenes/puente.ts). Sin esto, las fotos del catalogo no cargan ni
     * empaquetadas ni en desarrollo, y la consola solo dice que la CSP las
     * bloqueo.
     *
     * `blob:` es para ELEGIR una foto nueva. `RecorteDeFoto` hace
     * `URL.createObjectURL(archivo)` para mostrar lo que la persona acaba de
     * elegir, y eso da una direccion `blob:` — que `'self'` NO cubre, hay que
     * nombrarla. Sin ella la pantalla de recorte salia en negro con "No se
     * pudo abrir ese archivo como imagen", que suena a foto rota y era la
     * politica: el `<img>` no llegaba a cargar nunca.
     *
     * No abre nada hacia afuera. Una direccion `blob:` solo la puede fabricar
     * el propio renderer a partir de un objeto que ya tiene en memoria; no se
     * puede apuntar a un host ni adivinar desde otro lado.
     */
    "img-src 'self' data: blob: agk-img:",
    `connect-src 'self'${enDesarrollo ? ' ws://localhost:* http://localhost:*' : ''}`
  ].join('; ');

  session.defaultSession.webRequest.onHeadersReceived((detalles, seguir) => {
    seguir({
      responseHeaders: {
        ...detalles.responseHeaders,
        'Content-Security-Policy': [politica]
      }
    });
  });

  // El esquema y los canales, antes de la ventana: si la primera pintada pide
  // una foto y el manejador todavia no existe, Electron responde con un error
  // de red que el navegador cachea.
  abrirElEsquemaDeFotos();
  abrirElPuenteDeDatos();
  abrirElPuenteDeFotos();
  abrirElPuenteDeImpresion();

  // El updater DESPUES de la ventana no: sus canales tienen que existir antes
  // de que Ajustes pregunte. La primera busqueda si es diferida —15 s— para no
  // competir con la carga inicial (README 5.9).
  abrirElPuenteDeActualizaciones();

  crearVentana();

  /*
   * --- LA COLA SUBE AUNQUE NADIE HAYA ENTRADO TODAVIA ----------------------
   *
   * Solo si quedo una sesion guardada, o sea: si la app se CERRO sin salir de
   * la sesion. Salir la borra, asi que en la PC del mostrador esto es "se
   * apago la maquina anoche y se prendio hoy".
   *
   * Hace falta porque encender el sync solo al entrar deja un hueco con la
   * misma cara que el bug del alta: se da de alta a alguien, se cierra la app,
   * y a la manana siguiente esa persona es la PRIMERA en escribir su PIN. Su
   * fila sigue en la cola local, `auth-pin` la resuelve contra el SERVIDOR y no
   * la conoce, y no entra hasta que entre otro. Con esto, la cola termina de
   * subir mientras la pantalla del PIN espera.
   *
   * No se espera y no se muestra: si falla, se vende igual, que es el punto
   * entero de la arquitectura offline.
   */
  if (leerSesion() !== null) {
    void encenderSync().then((abrio) => {
      if (abrio) void mantenerLasFotosAlDia(baseLocal());
    });
  }

  // macOS reabre la ventana al hacer clic en el dock. No corremos ahi, pero son
  // dos lineas y evitan una ventana que no vuelve si algun dia si.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) crearVentana();
  });
});

// Una segunda instancia no abre nada: trae al frente la que ya esta.
app.on('second-instance', () => {
  const [ventana] = BrowserWindow.getAllWindows();
  if (ventana === undefined) return;
  if (ventana.isMinimized()) ventana.restore();
  ventana.focus();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

/**
 * Cerrar la replica ANTES de que el proceso muera.
 *
 * `before-quit` y no `window-all-closed`: cerrar la ventana no siempre cierra
 * la app, y matar el proceso con el archivo SQLite abierto es exactamente el
 * escenario del criterio 5 del spike. La base sobrevive —para eso esta
 * `synchronous = FULL`—, pero un cierre limpio no cuesta nada y deja el WAL
 * consolidado.
 *
 * `preventDefault` una sola vez, con bandera: sin ella el `app.quit()` de
 * adentro volveria a entrar aca y la app no cerraria nunca.
 */
let cerrando = false;
app.on('before-quit', (evento) => {
  if (cerrando) return;
  cerrando = true;
  evento.preventDefault();
  cerrarElPuenteDeDatos();
  cerrarElPuenteDeActualizaciones();
  pararLasFotos();
  void cerrarReplica().finally(() => app.quit());
});
