import { execFileSync } from 'node:child_process';
import { laApp, usarAbiDe, versionDeElectron } from './abi.mjs';

/**
 * ARMAR EL INSTALADOR, CON EL BINARIO NATIVO CORRECTO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE HAY QUE CAMBIARLO A MANO.
 *
 * electron-builder deberia encargarse —llama a `@electron/rebuild` y hasta
 * anuncia "installing native dependencies / completed"— y en este workspace no
 * hace nada: con pnpm, `better-sqlite3` vive en el node_modules de la RAIZ y
 * @electron/rebuild busca en `apps/kiosk`. No encuentra nada que reconstruir,
 * no se queja, y el empaquetador copia tranquilo el binario de Node adentro del
 * instalador.
 *
 * El resultado es un .exe que arranca, abre la ventana y muere al abrir la
 * base. Con todos los tests en verde, porque los tests corren en Node y ahi el
 * binario es el correcto.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * YA NO HAY `finally` QUE LO DEVUELVA A NODE, Y ES A PROPOSITO.
 *
 * La primera version de este script terminaba dejandolo en la version de Node
 * "para que corran los tests". Eso rompio `pnpm dev`, que tambien corre en
 * Electron: despues de armar un instalador, la app en desarrollo se quedaba sin
 * base local y mostraba el catalogo vacio.
 *
 * No hay un estado correcto en el que dejarlo — depende de quien lo abra
 * despues—, asi que cada entrada declara el suyo y lo pone al arrancar
 * (`pnpm dev`, `pnpm test`). Aca solo se pide el de Electron, y se deja puesto.
 *
 * Uso: node scripts/empaquetar.mjs [--dir | --publish always]
 */

const correr = (comando, argumentos, donde) =>
  execFileSync(comando, argumentos, { cwd: donde, stdio: 'inherit', shell: true });

const argumentos = process.argv.slice(2);

console.log(`\n[empaquetar] binario nativo -> Electron ${versionDeElectron()}`);
usarAbiDe('electron');

console.log(`[empaquetar] electron-vite build`);
correr('npx', ['electron-vite', 'build'], laApp);

console.log(`[empaquetar] electron-builder ${argumentos.join(' ')}`);
correr('npx', ['electron-builder', ...argumentos], laApp);
