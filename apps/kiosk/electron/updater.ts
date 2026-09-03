import { BrowserWindow, app, ipcMain } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateInfo } from 'electron-updater';

/**
 * LAS ACTUALIZACIONES (README 5.9).
 *
 * El main es el único que habla con `electron-updater`: busca, descarga,
 * verifica el sha512 del release y reemplaza el ejecutable. El renderer solo
 * mira un estado plano y pide tres cosas — buscar, descargar, instalar.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * DOS AJUSTES QUE NO SON LOS DE FÁBRICA, Y SON EL PUNTO ENTERO.
 *
 * `autoDownload = false`: nada se baja sin que alguien lo acepte. Esto es un
 * punto de venta con internet inestable, y una descarga sorpresa a media hora
 * pico le roba ancho de banda al sync de órdenes — que es lo único que no puede
 * esperar. Sin esto, el botón "Más tarde" no significaría nada: ya se habría
 * bajado.
 *
 * `autoInstallOnAppQuit = true`: se instala al CERRAR, nunca en medio de un
 * turno. Reiniciar en el acto queda como una opción de quien mira la pantalla,
 * no como la única salida.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ LOS VALORES ESTÁN EN INGLÉS acá y en español en el resto del main:
 * los ocho estados y los cinco motivos son un contrato escrito en el README
 * 5.9, y los primeros son además los nombres de los eventos que emite
 * `electron-updater`. Traducirlos agregaría una tabla de dos columnas entre el
 * evento y el estado, que es una cosa más que se puede desincronizar. Los
 * nombres de acá —tipos y funciones— sí van en español, como todo lo demás.
 */

/*
 * `electron-updater` es CommonJS: el import nombrado directo se rompe según
 * cómo termine compilado el bundle. Se saca del default, que es lo que la
 * propia librería recomienda y lo que hace el demo.
 */
const { autoUpdater } = electronUpdater;

/** El ciclo de vida completo, de punta a punta. */
export type EstadoDelUpdater =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

/** Por qué falló. El texto que lee la persona lo decide el renderer. */
export type MotivoDeFalla =
  | 'network'
  | 'no_releases'
  | 'unauthorized'
  | 'not_configured'
  | 'unknown';

/**
 * PLANO A PROPÓSITO: esto viaja por IPC varias veces por segundo mientras baja,
 * y se valida con Zod del otro lado. Un objeto anidado obligaría a un schema
 * anidado sin ganar nada.
 */
export interface Actualizaciones {
  estado: EstadoDelUpdater;
  /** La que está instalada ahora mismo. Sale de package.json, nunca de la UI. */
  versionActual: string;
  /** La del release pendiente. `null` si no hay ninguno. */
  version: string | null;
  /** Las notas del release, ya aplanadas a texto (ver `notasEnTextoPlano`). */
  notas: string | null;
  /** La fecha ISO tal como la publica GitHub. */
  publicadaEn: string | null;
  bytes: number | null;
  /** 0–100. Solo significa algo en `downloading`. */
  porcentaje: number;
  bajados: number;
  total: number;
  bytesPorSegundo: number;
  motivo: MotivoDeFalla | null;
  /** Epoch ms de la última búsqueda que terminó, bien o mal. */
  buscadoEn: number | null;
}

/** Antes de la primera búsqueda: que la app termine de arrancar primero. */
const PRIMERA_BUSQUEDA_MS = 15_000;

/** Cada cuánto se vuelve a buscar sola. Un local abre ~12 h: dos pasadas. */
const CADA_CUANTO_MS = 6 * 60 * 60 * 1000;

/** Tope de las notas. Lo que no entra, no se muestra. */
const NOTAS_MAXIMAS = 900;

/**
 * DÓNDE VIVE EL REPO. Tiene que decir lo mismo que el bloque `publish` de
 * `electron-builder.yml`, y no se puede importar de allá: ese archivo lo lee el
 * empaquetador, no el bundler.
 *
 * Dos copias de un dato que tienen que coincidir es exactamente lo que este
 * proyecto convierte en test (la misma costura que `VIEWS`/`AREAS` y que las
 * dos listas de consultas). Lo compara `updater.test.ts`, leyendo el yml.
 */
export const REPO_DE_ACTUALIZACIONES = {
  owner: 'ByJafetDG',
  repo: 'Apple-Green-Kiosk-Prod',
  privado: true
} as const;

/**
 * El token de solo lectura con el que la app consulta los releases del repo
 * privado. Entra en tiempo de compilación (electron.vite.config.ts lo reemplaza
 * por el literal), así que termina compilado dentro de `app.asar`.
 *
 * NO va en `electron-builder.yml`: ahí terminaría en `resources/app-update.yml`,
 * texto plano dentro de la carpeta de instalación. La propia doc de
 * electron-builder lo dice del campo `token`: solo para `setFeedURL`.
 *
 * Lo que hace aceptable el riesgo es el ALCANCE del token, no el escondite:
 * fine-grained, `Contents: Read`, un solo repo. Un token clásico con scope
 * `repo` daría escritura sobre todos los repos de la cuenta; ese no sirve acá.
 */
const elToken = (): string => process.env['UPDATE_TOKEN'] ?? '';

/**
 * En desarrollo no hay nada que actualizar: la app corre desde `out/`, no desde
 * un instalador, y `electron-updater` tira "dev-app-update.yml not found". La
 * pantalla lo dice con todas las letras en vez de fingir que buscó.
 *
 * Para probar el flujo real sin empaquetar: `UPDATER_DEV=1` en el .env y un
 * `dev-app-update.yml` en la raíz de apps/kiosk.
 */
const seVaAActualizar = (): boolean =>
  app.isPackaged || process.env['UPDATER_DEV'] === '1';

/**
 * Se compiló sin token contra un repo privado. Es un error de quien armó el
 * instalador, pero el que se queda sin actualizaciones es el local — así que se
 * dice en pantalla, en vez de fallar en silencio con un 404 por búsqueda.
 */
const faltaElToken = (): boolean => seVaAActualizar() && elToken() === '';

const sePuede = (): boolean => seVaAActualizar() && !faltaElToken();

const inicial = (): Actualizaciones => ({
  estado: !seVaAActualizar() ? 'unsupported' : faltaElToken() ? 'error' : 'idle',
  versionActual: app.getVersion(),
  version: null,
  notas: null,
  publicadaEn: null,
  bytes: null,
  porcentaje: 0,
  bajados: 0,
  total: 0,
  bytesPorSegundo: 0,
  motivo: faltaElToken() ? 'not_configured' : null,
  buscadoEn: null
});

let estado: Actualizaciones | null = null;

/** Que dos clics —o dos ventanas— no arranquen dos descargas. */
let bajando = false;

let primera: NodeJS.Timeout | null = null;
let periodica: NodeJS.Timeout | null = null;

const ahora = (): Actualizaciones => estado ?? (estado = inicial());

function poner(cambio: Partial<Actualizaciones>): void {
  estado = { ...ahora(), ...cambio };
  for (const ventana of BrowserWindow.getAllWindows()) {
    ventana.webContents.send('updates:estado', estado);
  }
}

/**
 * LAS NOTAS SE APLANAN ACÁ, del lado del main.
 *
 * Vienen de GitHub en HTML o Markdown: es contenido remoto, y meterlo con
 * `innerHTML` sería XSS de manual. Se convierten a texto de este lado para que
 * el renderer no tenga ni la tentación de renderizarlas como marcado.
 */
export function notasEnTextoPlano(notas: UpdateInfo['releaseNotes']): string | null {
  const crudo =
    typeof notas === 'string'
      ? notas
      : Array.isArray(notas)
        ? notas.map((entrada) => entrada.note ?? '').join('\n')
        : '';

  const texto = crudo
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (texto === '') return null;
  return texto.length > NOTAS_MAXIMAS ? `${texto.slice(0, NOTAS_MAXIMAS).trimEnd()}…` : texto;
}

/**
 * DE QUÉ FALLO SE TRATA, que no es lo mismo que "no se pudo".
 *
 * Sin red se revisa el internet; sin releases no hay nada que hacer; con el
 * token vencido hay que avisarle a quien instaló la app. Tres caminos distintos
 * que sin esto se ven iguales.
 *
 * El detalle técnico nunca sale de acá: va al log, y lo que cruza el puente es
 * el motivo pelado.
 */
export function porQueFallo(causa: unknown): MotivoDeFalla {
  const codigo = (causa as { statusCode?: unknown } | null)?.statusCode;
  const mensaje = causa instanceof Error ? causa.message : String(causa);

  // 404 sobre el endpoint de releases: el repo existe pero todavía no publicó
  // ninguna versión. Es el estado normal de un proyecto recién configurado.
  if (codigo === 404 || /HttpError:\s*404|"status":\s*404/.test(mensaje)) return 'no_releases';

  // El token no sirve: vencido, revocado, o sin permiso sobre el repo.
  if (codigo === 401 || codigo === 403 || /HttpError:\s*40[13]/.test(mensaje)) {
    return 'unauthorized';
  }

  if (/net::|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ECONNREFUSED|getaddrinfo/i.test(mensaje)) {
    return 'network';
  }

  return 'unknown';
}

function engancharLosEventos(): void {
  autoUpdater.on('checking-for-update', () => {
    poner({ estado: 'checking', motivo: null });
  });

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    poner({
      estado: 'available',
      version: info.version,
      notas: notasEnTextoPlano(info.releaseNotes),
      publicadaEn: info.releaseDate,
      bytes: info.files[0]?.size ?? null,
      porcentaje: 0,
      bajados: 0,
      total: 0,
      bytesPorSegundo: 0,
      buscadoEn: Date.now()
    });
  });

  autoUpdater.on('update-not-available', () => {
    poner({
      estado: 'up-to-date',
      version: null,
      notas: null,
      publicadaEn: null,
      bytes: null,
      buscadoEn: Date.now()
    });
  });

  autoUpdater.on('download-progress', (avance) => {
    poner({
      estado: 'downloading',
      porcentaje: Math.min(100, Math.max(0, avance.percent)),
      bajados: avance.transferred,
      total: avance.total,
      bytesPorSegundo: avance.bytesPerSecond
    });
  });

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    bajando = false;
    poner({ estado: 'ready', version: info.version, porcentaje: 100 });
  });

  autoUpdater.on('error', (causa) => {
    bajando = false;
    console.error('[updater]', causa);
    poner({ estado: 'error', motivo: porQueFallo(causa), buscadoEn: Date.now() });
  });
}

/**
 * Busca. No lanza: lo que pasó se ve en el estado, que es lo único que mira el
 * renderer.
 *
 * `ready` corta la búsqueda a propósito: ya hay una versión bajada esperando el
 * cierre de la app, y volver a buscar solo podría descartarla por otra.
 */
async function buscar(): Promise<void> {
  if (!sePuede() || bajando || ahora().estado === 'ready') return;
  try {
    await autoUpdater.checkForUpdates();
  } catch (causa) {
    // El evento 'error' ya publicó el estado; esto solo evita el unhandled.
    console.error('[updater] falló al buscar:', causa);
  }
}

async function descargar(): Promise<void> {
  if (!sePuede() || bajando || ahora().estado !== 'available') return;

  bajando = true;
  poner({ estado: 'downloading', porcentaje: 0, bajados: 0, bytesPorSegundo: 0 });

  try {
    await autoUpdater.downloadUpdate();
  } catch (causa) {
    bajando = false;
    console.error('[updater] falló al descargar:', causa);
  }
}

/**
 * Cierra la app e instala.
 *
 * `isSilent: false` deja ver el instalador NSIS: sin firma de código, una
 * ventana que aparece sola y sin explicación asusta más de lo que ayuda.
 * `isForceRunAfter: true` para que la app vuelva sola y nadie tenga que buscar
 * el ícono en el escritorio.
 */
function instalar(): void {
  if (ahora().estado !== 'ready') return;
  autoUpdater.quitAndInstall(false, true);
}

/** Cablea el IPC y arranca la búsqueda periódica. Una vez, en `whenReady`. */
export function abrirElPuenteDeActualizaciones(): void {
  estado = inicial();

  ipcMain.handle('updates:estado', () => ahora());
  ipcMain.handle('updates:buscar', () => buscar());
  ipcMain.handle('updates:descargar', () => descargar());
  ipcMain.handle('updates:instalar', () => {
    instalar();
  });

  if (faltaElToken()) {
    console.error(
      '[updater] falta UPDATE_TOKEN: se compiló sin token contra un repo privado.'
    );
  }

  if (!sePuede()) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.forceDevUpdateConfig = !app.isPackaged;

  /*
   * El token va por acá y no por el archivo de config, por lo dicho arriba.
   * `setFeedURL` reemplaza la configuración ENTERA, así que hay que repetir
   * provider, owner y repo aunque el yml ya los tenga.
   */
  autoUpdater.setFeedURL({
    provider: 'github',
    owner: REPO_DE_ACTUALIZACIONES.owner,
    repo: REPO_DE_ACTUALIZACIONES.repo,
    private: REPO_DE_ACTUALIZACIONES.privado,
    token: elToken()
  });

  engancharLosEventos();

  primera = setTimeout(() => void buscar(), PRIMERA_BUSQUEDA_MS);
  periodica = setInterval(() => void buscar(), CADA_CUANTO_MS);
}

/**
 * Los dos relojes se apagan al cerrar.
 *
 * Un `setInterval` vivo mantiene el bucle de eventos despierto, y en el
 * `before-quit` del main la app se cierra a mano después de cerrar la réplica:
 * un temporizador suelto ahí es un cierre que tarda seis horas en llegar.
 */
export function cerrarElPuenteDeActualizaciones(): void {
  if (primera !== null) clearTimeout(primera);
  if (periodica !== null) clearInterval(periodica);
  primera = null;
  periodica = null;
}
