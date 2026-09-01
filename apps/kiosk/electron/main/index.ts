import { join } from 'node:path';
import { BrowserWindow, app, crashReporter, ipcMain, session, shell } from 'electron';
import { entrar, salir } from '../auth/entrar.js';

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
ipcMain.handle('auth:entrar', (_evento, pin: unknown) =>
  typeof pin === 'string' ? entrar(pin) : { ok: false, error: 'pin-incorrecto' }
);
ipcMain.handle('auth:salir', () => {
  salir();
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
    "img-src 'self' data:",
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

  crearVentana();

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
