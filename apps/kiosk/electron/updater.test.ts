import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * EL UPDATER, CON ELECTRON SIMULADO Y NADA MAS (TESTING 12).
 *
 * `electron` y `electron-updater` son la frontera; todo lo de adentro —los
 * estados, la clasificacion del fallo, las notas aplanadas, quien puede pedir
 * que— corre de verdad.
 *
 * Lo que esto prueba y una revision a ojo no: que `autoDownload` quede en
 * false. Es UNA linea, es lo contrario del valor de fabrica, y si alguien la
 * borra no falla nada — la app sigue actualizandose, solo que ahora se baja
 * ochenta megas sola a media hora pico (README 5.9). Un fallo que no se nota
 * hasta que el mostrador se queda sin ancho de banda es exactamente el que
 * tiene que tener test.
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));

let empaquetada = true;

const ventana = { webContents: { send: vi.fn() } };

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return empaquetada;
    },
    getVersion: () => '0.6.0'
  },
  ipcMain: {
    handle: (canal: string, fn: (...a: unknown[]) => unknown) => {
      canales.set(canal, fn);
    }
  },
  BrowserWindow: { getAllWindows: () => [ventana] }
}));

/** Los canales que el modulo registro, para poder llamarlos como el renderer. */
const canales = new Map<string, (...a: unknown[]) => unknown>();

/**
 * El `autoUpdater` de mentira: un emisor con los tres verbos.
 *
 * Es un EventEmitter de verdad y no un objeto con `on: vi.fn()` porque lo que
 * hay que probar es justamente el cableado — que un evento del updater cambie
 * el estado que ve la pantalla.
 */
class UpdaterFalso extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = false;
  forceDevUpdateConfig = false;
  feed: unknown = null;
  buscadas = 0;
  bajadas = 0;
  instalaciones: [boolean, boolean][] = [];
  falla: unknown = null;

  setFeedURL(feed: unknown): void {
    this.feed = feed;
  }
  async checkForUpdates(): Promise<null> {
    this.buscadas += 1;
    if (this.falla !== null) throw this.falla;
    return null;
  }
  async downloadUpdate(): Promise<string[]> {
    this.bajadas += 1;
    return [];
  }
  quitAndInstall(silencioso: boolean, correrDespues: boolean): void {
    this.instalaciones.push([silencioso, correrDespues]);
  }
}

let falso = new UpdaterFalso();

vi.mock('electron-updater', () => ({
  default: {
    get autoUpdater() {
      return falso;
    }
  }
}));

type Modulo = typeof import('./updater.js');

/**
 * Arranca el modulo DE CERO.
 *
 * `resetModules` y no reusar el import: el estado y los eventos enganchados
 * viven en el modulo, y dos arranques encima del mismo emisor darian dos
 * respuestas por evento — que es un bug distinto del que se quiere probar.
 */
async function arrancar(
  opciones: { empaquetada?: boolean; token?: string; dev?: string } = {}
): Promise<Modulo> {
  vi.resetModules();
  canales.clear();
  falso = new UpdaterFalso();
  ventana.webContents.send.mockClear();

  empaquetada = opciones.empaquetada ?? true;
  if (opciones.token === undefined) delete process.env['UPDATE_TOKEN'];
  else process.env['UPDATE_TOKEN'] = opciones.token;
  if (opciones.dev === undefined) delete process.env['UPDATER_DEV'];
  else process.env['UPDATER_DEV'] = opciones.dev;

  const modulo: Modulo = await import('./updater.js');
  modulo.abrirElPuenteDeActualizaciones();
  return modulo;
}

const estado = async (): Promise<Record<string, unknown>> =>
  (await canales.get('updates:estado')?.()) as Record<string, unknown>;

let abierto: Modulo | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  abierto?.cerrarElPuenteDeActualizaciones();
  abierto = null;
  vi.useRealTimers();
  delete process.env['UPDATE_TOKEN'];
  delete process.env['UPDATER_DEV'];
});

describe('los dos ajustes que no son los de fabrica', () => {
  it('no descarga sola y se instala al cerrar', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    expect(falso.autoDownload).toBe(false);
    expect(falso.autoInstallOnAppQuit).toBe(true);
  });

  /**
   * El token va por `setFeedURL` y NUNCA por el yml, o terminaria en
   * `resources/app-update.yml`, texto plano al lado del .exe. Y como
   * `setFeedURL` reemplaza la configuracion entera, tiene que repetir
   * provider/owner/repo: olvidar uno deja la app buscando en el repo de otro
   * proyecto, o en ninguno.
   */
  it('el feed lleva el token y el repo completo', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    expect(falso.feed).toEqual({
      provider: 'github',
      owner: 'ByJafetDG',
      repo: 'Apple-Green-Kiosk-Prod',
      private: true,
      token: 'ghp_de_prueba'
    });
  });

  it('la primera busqueda es diferida, no al arrancar', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    expect(falso.buscadas).toBe(0);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(falso.buscadas).toBe(1);
  });

  /**
   * Y los relojes se APAGAN. Un `setInterval` vivo mantiene despierto el bucle
   * de eventos, y el `before-quit` del main cierra la app a mano despues de
   * cerrar la replica: un temporizador suelto ahi es un cierre que tarda seis
   * horas en llegar.
   */
  it('cerrar el puente para los dos relojes', async () => {
    const modulo = await arrancar({ token: 'ghp_de_prueba' });
    modulo.cerrarElPuenteDeActualizaciones();

    await vi.advanceTimersByTimeAsync(7 * 60 * 60 * 1000);
    expect(falso.buscadas).toBe(0);
  });
});

describe('sin con que actualizarse', () => {
  /**
   * Sin instalador no hay nada que actualizar, y la pantalla lo DICE en vez de
   * fingir que busco: un "buscando…" eterno en `pnpm dev` manda a alguien a
   * revisar la red por un problema que no existe.
   */
  it('en desarrollo queda en unsupported y no toca el updater', async () => {
    abierto = await arrancar({ empaquetada: false, token: 'ghp_de_prueba' });

    expect((await estado())['estado']).toBe('unsupported');
    expect(falso.feed).toBe(null);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(falso.buscadas).toBe(0);
  });

  it('UPDATER_DEV=1 lo enciende igual, para poder probarlo', async () => {
    abierto = await arrancar({ empaquetada: false, token: 'ghp_de_prueba', dev: '1' });

    expect((await estado())['estado']).toBe('idle');
    expect(falso.feed).not.toBe(null);
  });

  /**
   * Empaquetada SIN token contra un repo privado: es un error de quien armo el
   * instalador, pero el que se queda sin actualizaciones es el local. Se dice
   * en pantalla —`not_configured` tiene su texto— en vez de fallar en silencio
   * con un 404 por cada busqueda.
   */
  it('empaquetada sin token, lo dice en vez de buscar', async () => {
    abierto = await arrancar({});

    const e = await estado();
    expect(e['estado']).toBe('error');
    expect(e['motivo']).toBe('not_configured');
    expect(falso.feed).toBe(null);
  });
});

describe('el ciclo completo', () => {
  it('de idle a listo para instalar', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    expect((await estado())['estado']).toBe('idle');

    falso.emit('checking-for-update');
    expect((await estado())['estado']).toBe('checking');

    falso.emit('update-available', {
      version: '0.6.1',
      releaseNotes: '<p>Arregla el <b>cobro</b></p>',
      releaseDate: '2026-09-10T12:00:00.000Z',
      files: [{ size: 9_400_000 }]
    });

    const hay = await estado();
    expect(hay['estado']).toBe('available');
    expect(hay['version']).toBe('0.6.1');
    // El marcado de GitHub se aplana en el main: el renderer nunca ve HTML.
    expect(hay['notas']).toBe('Arregla el cobro');
    expect(hay['bytes']).toBe(9_400_000);

    falso.emit('download-progress', {
      percent: 42.7,
      transferred: 4_000_000,
      total: 9_400_000,
      bytesPerSecond: 1_100_000
    });
    const bajando = await estado();
    expect(bajando['estado']).toBe('downloading');
    expect(bajando['porcentaje']).toBeCloseTo(42.7);

    falso.emit('update-downloaded', { version: '0.6.1' });
    const lista = await estado();
    expect(lista['estado']).toBe('ready');
    expect(lista['porcentaje']).toBe(100);
  });

  /**
   * DESCARGAR SOLO SE PUEDE DESDE `available`.
   *
   * El renderer manda pedidos, no ordenes: dos clics seguidos en "Descargar"
   * —o dos ventanas— no pueden arrancar dos bajadas del mismo archivo sobre el
   * mismo destino.
   */
  it('descargar dos veces baja una sola', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });
    falso.emit('update-available', { version: '0.6.1', files: [{ size: 1 }] });

    await canales.get('updates:descargar')?.();
    await canales.get('updates:descargar')?.();

    expect(falso.bajadas).toBe(1);
  });

  it('no se descarga lo que no esta disponible', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    await canales.get('updates:descargar')?.();

    expect(falso.bajadas).toBe(0);
  });

  /**
   * Con una version ya bajada esperando el cierre, buscar de nuevo no aporta y
   * si podria descartarla por otra. La busqueda periodica sigue corriendo; lo
   * que cambia es que no hace nada.
   */
  it('con una bajada esperando, deja de buscar', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });
    falso.emit('update-downloaded', { version: '0.6.1' });

    await canales.get('updates:buscar')?.();
    await vi.advanceTimersByTimeAsync(7 * 60 * 60 * 1000);

    expect(falso.buscadas).toBe(0);
  });

  /**
   * `isSilent: false` deja ver el instalador NSIS: sin firma de codigo, una
   * ventana que aparece sola y sin explicacion asusta mas de lo que ayuda.
   * `isForceRunAfter: true` para que la app vuelva sola.
   */
  it('instalar solo cuando esta lista, y con el instalador a la vista', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    await canales.get('updates:instalar')?.();
    expect(falso.instalaciones).toEqual([]);

    falso.emit('update-downloaded', { version: '0.6.1' });
    await canales.get('updates:instalar')?.();
    expect(falso.instalaciones).toEqual([[false, true]]);
  });

  /** El estado no se pide: se empuja a las ventanas en cada cambio. */
  it('cada cambio llega solo a la ventana', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });
    ventana.webContents.send.mockClear();

    falso.emit('checking-for-update');

    expect(ventana.webContents.send).toHaveBeenCalledWith(
      'updates:estado',
      expect.objectContaining({ estado: 'checking' })
    );
  });
});

describe('de que fallo se trata', () => {
  it('cada codigo lleva a su motivo', async () => {
    const { porQueFallo } = await import('./updater.js');

    expect(porQueFallo({ statusCode: 404 })).toBe('no_releases');
    expect(porQueFallo(new Error('HttpError: 404 Not Found'))).toBe('no_releases');
    expect(porQueFallo({ statusCode: 401 })).toBe('unauthorized');
    expect(porQueFallo({ statusCode: 403 })).toBe('unauthorized');
    expect(porQueFallo(new Error('getaddrinfo ENOTFOUND github.com'))).toBe('network');
    expect(porQueFallo(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('network');
    expect(porQueFallo(new Error('cualquier otra cosa'))).toBe('unknown');
    expect(porQueFallo(null)).toBe('unknown');
  });

  it('un fallo del updater queda en el estado, no explota', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });

    falso.emit('error', { statusCode: 404 });

    const e = await estado();
    expect(e['estado']).toBe('error');
    expect(e['motivo']).toBe('no_releases');
    expect(e['buscadoEn']).not.toBe(null);
  });

  /**
   * `checkForUpdates` puede rechazar la promesa ADEMAS de emitir 'error'. Sin
   * el try, eso es un unhandled rejection que en Electron empaquetado no se ve
   * en ningun lado.
   */
  it('si checkForUpdates rechaza, no se escapa', async () => {
    abierto = await arrancar({ token: 'ghp_de_prueba' });
    falso.falla = new Error('boom');

    await expect(canales.get('updates:buscar')?.()).resolves.not.toThrow();
  });
});

describe('las notas del release', () => {
  it('se aplanan a texto', async () => {
    const { notasEnTextoPlano } = await import('./updater.js');

    expect(notasEnTextoPlano('<h2>Cambios</h2><p>Uno &amp; otro</p>')).toBe('Cambios Uno & otro');
    expect(
      notasEnTextoPlano([{ version: '0.6.1', note: 'uno' }, { version: '0.6.0', note: 'dos' }])
    ).toBe('uno\ndos');
    expect(notasEnTextoPlano(null)).toBe(null);
    expect(notasEnTextoPlano('   ')).toBe(null);
  });

  /** Nueve mil caracteres de notas no caben en un panel de Ajustes. */
  it('se recortan con puntos suspensivos', async () => {
    const { notasEnTextoPlano } = await import('./updater.js');

    const largo = notasEnTextoPlano('x'.repeat(2000));
    expect(largo).not.toBe(null);
    expect(largo?.length).toBeLessThanOrEqual(901);
    expect(largo?.endsWith('…')).toBe(true);
  });
});

/* ==========================================================================
   LA COSTURA CON EL EMPAQUETADOR.

   `electron-builder.yml` y `updater.ts` dicen la misma cosa dos veces: donde
   vive el repo. Y tienen que coincidir, porque `setFeedURL` REEMPLAZA la
   configuracion del yml — no la completa.

   Cuando no coinciden no falla nada al armar el instalador: se publica en un
   repo y la app instalada busca en otro. Lo que se ve es "no hay ninguna
   version publicada" para siempre, sobre un release que existe.

   Es la misma clase de costura que `VIEWS`/`AREAS` y que las dos listas de
   consultas, y se cierra igual: comparandolas en un test.
   ========================================================================== */
describe('el yml del instalador y el updater dicen lo mismo', () => {
  const yml = load(readFileSync(join(aqui, '..', 'electron-builder.yml'), 'utf8')) as {
    publish: { provider: string; owner: string; repo: string; private: boolean };
    electronVersion: string;
    asarUnpack: string[];
  };

  it('el mismo repo, y privado en los dos lados', async () => {
    const { REPO_DE_ACTUALIZACIONES } = await import('./updater.js');

    expect(yml.publish.provider).toBe('github');
    expect(yml.publish.owner).toBe(REPO_DE_ACTUALIZACIONES.owner);
    expect(yml.publish.repo).toBe(REPO_DE_ACTUALIZACIONES.repo);
    expect(yml.publish.private).toBe(REPO_DE_ACTUALIZACIONES.privado);
  });

  /**
   * Y EL TOKEN NO ESTA EN EL YML. Es la unica forma de que no termine en
   * `resources/app-update.yml`, texto plano dentro de la carpeta de
   * instalacion. Lo dice la doc de electron-builder y lo dice el README 5.9;
   * esto lo hace cumplir.
   */
  it('el yml no lleva ningun token', () => {
    const crudo = readFileSync(join(aqui, '..', 'electron-builder.yml'), 'utf8');
    const sinComentarios = crudo
      .split('\n')
      .filter((linea) => !linea.trimStart().startsWith('#'))
      .join('\n');

    expect(sinComentarios).not.toMatch(/^\s*token:/m);
    expect(sinComentarios).not.toMatch(/gh[pousr]_[A-Za-z0-9]/);
  });

});
