import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * EL BINARIO NATIVO CORRECTO PARA QUIEN LO VA A CARGAR.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL PROBLEMA, Y POR QUE VOLVIO.
 *
 * `better-sqlite3` es codigo compilado, y hay un binario distinto por cada ABI:
 * Node 24 usa la 137, Electron 42 usa la 146. Son incompatibles, y los dos
 * leen EL MISMO archivo:
 *
 *     node_modules/better-sqlite3/build/Release/better_sqlite3.node
 *
 * O sea que no se pueden tener los dos puestos. Hay que elegir, y quien elige
 * mal se entera tarde.
 *
 * `empaquetar.mjs` ya hacia el cambio para armar el instalador: ponia el de
 * Electron, empaquetaba, y en un `finally` devolvia el de Node "para que corran
 * los tests". Eso arreglo el empaquetado y ROMPIO EL DESARROLLO, porque
 * `pnpm dev` tambien corre en Electron. Despues de armar un instalador, la app
 * en desarrollo arrancaba, abria la ventana, y no podia abrir la base:
 *
 *     Error: The module '...better_sqlite3.node' was compiled against a
 *     different Node.js version
 *
 * Y ese error no se ve. `abrirYConectar` lo atrapa, escribe una linea en la
 * consola del main y devuelve `false`; la app sigue viva con `replica = null`,
 * o sea con el catalogo vacio, sin hashes de PIN y sin donde escribir una
 * orden. La pantalla no dice "la base no abrio": dice que no hay productos.
 *
 * Un menu vacio parece un dato. Ese es el fallo entero.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * LA SOLUCION NO ES ELEGIR MEJOR, ES NO TENER QUE ACORDARSE.
 *
 * Cada entrada declara contra que ABI corre —`dev` y el empaquetado en
 * Electron, `test` en Node— y el cambio se hace solo antes de arrancar. Dejar
 * el binario "en su sitio" al terminar es justamente lo que no funciona: no hay
 * un sitio correcto, depende de quien lo abra despues.
 *
 * Los dos binarios quedan cacheados, asi que el cambio es una copia de 1.9 MB y
 * no una descarga. La primera vez de cada uno si baja de la red.
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));
export const raiz = join(aqui, '..');
export const laApp = join(raiz, 'apps', 'kiosk');
const elModulo = join(raiz, 'node_modules', 'better-sqlite3');
const elBinario = join(elModulo, 'build', 'Release', 'better_sqlite3.node');
const elCache = join(raiz, 'node_modules', '.cache', 'agk-abi');

/**
 * La version de Electron sale del yml del empaquetador y no del package.json:
 * es la que decide de verdad contra que ABI se compila lo que va adentro del
 * instalador. Que el yml y la devDependency coincidan lo comprueba
 * `empaquetado.test.ts`.
 */
export const versionDeElectron = () => {
  const yml = readFileSync(join(laApp, 'electron-builder.yml'), 'utf8');
  const encontrada = /^electronVersion:\s*(\S+)/m.exec(yml)?.[1];
  if (encontrada === undefined) throw new Error('el yml no dice electronVersion');
  return encontrada;
};

const huella = (archivo) =>
  existsSync(archivo) ? createHash('sha256').update(readFileSync(archivo)).digest('hex') : null;

/**
 * Baja el prebuild que corresponda. Sin `--runtime` es el de Node.
 *
 * `prebuild-install` escribe siempre en `build/Release/`, que es el unico sitio
 * de donde `bindings` sabe cargar — por eso el cache se llena copiando DESDE
 * ahi despues, y no pidiendole al instalador que escriba en otro lado.
 */
const bajar = (paraElectron) =>
  execFileSync(
    'npx',
    [
      'prebuild-install',
      ...(paraElectron === null
        ? []
        : ['--runtime=electron', `--target=${paraElectron}`, '--arch=x64'])
    ],
    { cwd: elModulo, stdio: 'inherit', shell: true }
  );

/**
 * Deja puesto el binario de `destino` ('node' | 'electron').
 *
 * Idempotente y barata: si el que ya esta puesto es el que se pide, no hace
 * nada. Es lo que permite ponerla delante de `dev` y de `test` sin que cada
 * arranque pague una descarga.
 */
export function usarAbiDe(destino) {
  const electron = versionDeElectron();
  const guardado = join(elCache, destino === 'electron' ? `electron-${electron}.node` : 'node.node');

  mkdirSync(elCache, { recursive: true });

  const enElCache = huella(guardado);
  if (enElCache !== null && enElCache === huella(elBinario)) return 'ya-estaba';

  if (enElCache === null) {
    console.log(`[abi] bajando el binario de ${destino}${destino === 'electron' ? ` ${electron}` : ''}`);
    bajar(destino === 'electron' ? electron : null);
    copyFileSync(elBinario, guardado);
    return 'bajado';
  }

  try {
    copyFileSync(guardado, elBinario);
  } catch (causa) {
    /*
     * En Windows no se puede sobrescribir un .node que un proceso tiene
     * cargado. Con la app abierta esto da EPERM, y el mensaje de node no
     * menciona ni Electron ni la base — asi que se dice aca.
     */
    if (causa?.code === 'EPERM' || causa?.code === 'EBUSY') {
      throw new Error(
        `no se pudo cambiar el binario nativo a ${destino}: hay un proceso usandolo.\n` +
          'Cerra la app (o los Electron que hayan quedado vivos) y volve a intentar.'
      );
    }
    throw causa;
  }
  console.log(`[abi] binario nativo -> ${destino}`);
  return 'cambiado';
}
