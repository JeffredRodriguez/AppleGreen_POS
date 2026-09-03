import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ARMAR EL INSTALADOR, CON EL BINARIO NATIVO CORRECTO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * EL PROBLEMA QUE ESTE SCRIPT EXISTE PARA RESOLVER.
 *
 * `better-sqlite3` es un binario compilado, y hay uno distinto por cada ABI:
 * el de Node (137 en Node 24) y el de Electron (146 en Electron 42). Son
 * incompatibles entre si.
 *
 *   - `pnpm test` corre en Node, asi que necesita el de NODE.
 *   - El instalador corre en Electron, asi que necesita el de ELECTRON.
 *
 * Y los dos leen el MISMO archivo: `node_modules/better-sqlite3/build/Release/
 * better_sqlite3.node`. O sea que no se puede tener los dos puestos a la vez.
 *
 * electron-builder deberia encargarse —llama a `@electron/rebuild` y hasta
 * anuncia "installing native dependencies / completed"— y en este workspace no
 * hace nada: con pnpm, el modulo vive en el node_modules de la RAIZ y
 * @electron/rebuild busca en `apps/kiosk`. No encuentra nada que reconstruir,
 * no se queja, y el empaquetador copia tranquilo el binario de Node adentro del
 * instalador.
 *
 * El resultado es un .exe que arranca, abre la ventana y muere al abrir la
 * base. Con todos los tests en verde, porque los tests corren en Node y ahi el
 * binario es el correcto.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Asi que se cambia a mano: el de Electron antes de empaquetar, el de Node
 * despues. El `finally` es la parte importante — si el build se cae a la mitad
 * y el binario queda en la version de Electron, `pnpm test` empieza a fallar
 * con un error que no menciona nada de esto.
 *
 * Uso: node scripts/empaquetar.mjs [--dir | --publish always]
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));
const raiz = join(aqui, '..');
const laApp = join(raiz, 'apps', 'kiosk');
const elModulo = join(raiz, 'node_modules', 'better-sqlite3');

/**
 * La version sale del yml y no del package.json a proposito: es la que
 * electron-builder va a usar de verdad para armar el paquete, y por lo tanto
 * la que decide contra que ABI tiene que estar compilado el binario. Que el
 * yml y la devDependency coincidan lo comprueba `empaquetado.test.ts`.
 */
const versionDeElectron = () => {
  const yml = readFileSync(join(laApp, 'electron-builder.yml'), 'utf8');
  const encontrada = /^electronVersion:\s*(\S+)/m.exec(yml)?.[1];
  if (encontrada === undefined) throw new Error('el yml no dice electronVersion');
  return encontrada;
};

const correr = (comando, argumentos, donde) =>
  execFileSync(comando, argumentos, { cwd: donde, stdio: 'inherit', shell: true });

/** Baja el prebuild que corresponda. Sin `--runtime` es el de Node. */
const prebuild = (para) =>
  correr(
    'npx',
    ['prebuild-install', ...(para === null ? [] : ['--runtime=electron', `--target=${para}`, '--arch=x64'])],
    elModulo
  );

const electron = versionDeElectron();
const argumentos = process.argv.slice(2);

console.log(`\n[empaquetar] binario nativo -> Electron ${electron}`);
prebuild(electron);

try {
  console.log(`[empaquetar] electron-vite build`);
  correr('npx', ['electron-vite', 'build'], laApp);

  console.log(`[empaquetar] electron-builder ${argumentos.join(' ')}`);
  correr('npx', ['electron-builder', ...argumentos], laApp);
} finally {
  // SIEMPRE, aunque el build reviente: dejarlo en la version de Electron hace
  // fallar `pnpm test` con un error que no menciona ni el empaquetado ni esto.
  console.log('\n[empaquetar] binario nativo -> Node (para que corran los tests)');
  prebuild(null);
}
