import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { laApp, usarAbiDe, versionDeElectron } from './abi.mjs';
import {
  carpetaDeSalida,
  dondeSePublica,
  loQueTieneQueEstar,
  queFalta,
  queHacerAntes
} from './publicacion.mjs';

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

/**
 * SI SE PUBLICA, EL RELEASE LO MANEJA ESTE SCRIPT Y NO ELECTRON-BUILDER.
 *
 * El porque entero esta en `publicacion.mjs`: dos publicadores creando el mismo
 * release a la vez, uno choca con 422 y deja en GitHub una version publicada
 * sin instalador. Aca solo esta el pegamento con la red.
 */
const publica = argumentos.includes('always') && argumentos.includes('--publish');

const elYml = readFileSync(join(laApp, 'electron-builder.yml'), 'utf8');
const laVersion = JSON.parse(readFileSync(join(laApp, 'package.json'), 'utf8')).version;

/** Una llamada a la API de GitHub con el token de ESCRITURA. */
async function github(ruta, { metodo = 'GET', cuerpo } = {}) {
  const respuesta = await fetch(`https://api.github.com${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'agk-empaquetar',
      ...(cuerpo === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) })
  });
  const texto = await respuesta.text();
  if (!respuesta.ok) {
    throw new Error(`GitHub ${metodo} ${ruta} -> ${respuesta.status}: ${texto.slice(0, 300)}`);
  }
  return texto === '' ? null : JSON.parse(texto);
}

/**
 * FRENAR ES LANZAR, NO `process.exit()`.
 *
 * Con un `fetch` recien hecho, undici deja la conexion abierta para reusarla,
 * y cortar el proceso en seco con eso vivo revienta libuv en Windows:
 *
 *     Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), src\win\async.c
 *
 * y sale con 127 en vez de 1. Se lanza, se atrapa abajo, y Node termina solo
 * cuando ya no queda nada abierto.
 */
class Frenado extends Error {}
function frenar(motivo) {
  throw new Frenado(motivo);
}

async function principal() {
  let elBorrador = null;
  let elRepo = null;

  if (publica) {
    // Sin token no se llega ni a empaquetar: diez minutos de build para enterarse
    // al final de que no habia con que subir es la peor forma de fallar.
    if ((process.env.GH_TOKEN ?? '') === '') {
      frenar('falta GH_TOKEN, el token de ESCRITURA (README 5.9).');
    }

    elRepo = dondeSePublica(elYml);
    if (elRepo === null) frenar('electron-builder.yml no dice owner y repo en `publish`.');

    const releases = await github(`/repos/${elRepo.owner}/${elRepo.repo}/releases?per_page=100`);
    const plan = queHacerAntes(releases, laVersion);

    if (plan.que === 'frenar') frenar(plan.motivo);

    if (plan.que === 'crear') {
      elBorrador = await github(`/repos/${elRepo.owner}/${elRepo.repo}/releases`, {
        metodo: 'POST',
        cuerpo: { tag_name: plan.tag, name: laVersion, draft: true }
      });
      console.log(`[empaquetar] borrador de ${plan.tag} creado — nadie lo ve hasta que se publique`);
    } else {
      elBorrador = await github(`/repos/${elRepo.owner}/${elRepo.repo}/releases/${plan.id}`);
      console.log(`[empaquetar] se reusa el borrador de ${plan.tag} de un intento anterior`);
    }
  }

  console.log(`\n[empaquetar] binario nativo -> Electron ${versionDeElectron()}`);
  usarAbiDe('electron');

  console.log(`[empaquetar] electron-vite build`);
  correr('npx', ['electron-vite', 'build'], laApp);

  console.log(`[empaquetar] electron-builder ${argumentos.join(' ')}`);
  correr('npx', ['electron-builder', ...argumentos], laApp);

  if (publica && elBorrador !== null && elRepo !== null) {
    // --- COMPROBAR ANTES DE PUBLICAR ----------------------------------------
    // Lo que hay en disco contra lo que hay arriba, archivo por archivo y byte
    // por byte de peso. Si algo no esta, el borrador se queda borrador: nadie lo
    // ve, y el proximo `pnpm release` lo reusa.
    const carpeta = carpetaDeSalida(elYml, laVersion, process.env);
    if (carpeta === null) frenar('no se pudo resolver `directories.output` del yml.');

    const enDisco = readdirSync(carpeta, { withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => ({ nombre: f.name, peso: statSync(join(carpeta, f.name)).size }));
    const esperados = loQueTieneQueEstar(readFileSync(join(carpeta, 'latest.yml'), 'utf8'), enDisco);
    if (esperados === null) frenar(`en ${carpeta} faltan el instalador, su blockmap o latest.yml.`);

    const arriba = await github(`/repos/${elRepo.owner}/${elRepo.repo}/releases/${elBorrador.id}`);
    const faltan = queFalta(arriba.assets, esperados);
    if (faltan.length > 0) {
      frenar(`el borrador no tiene completo: ${faltan.join(', ')}. Queda como borrador; volve a correr pnpm release.`);
    }

    // --- RECIEN AHORA EXISTE PARA LAS PCs ------------------------------------
    // Publicar el borrador es lo que crea el tag, desde la rama por defecto del
    // repo, y lo que hace que el token de LECTURA de la app lo pueda ver.
    const publicado = await github(`/repos/${elRepo.owner}/${elRepo.repo}/releases/${elBorrador.id}`, {
      metodo: 'PATCH',
      cuerpo: { draft: false, make_latest: 'true' }
    });
    if (publicado.draft !== false) frenar('GitHub no lo publico: sigue como borrador.');
    console.log(`\n[empaquetar] ${publicado.tag_name} publicada: ${publicado.html_url}\n`);
  }
}

try {
  await principal();
} catch (causa) {
  console.error(
    causa instanceof Frenado
      ? `\n[empaquetar] NO SE PUBLICA: ${causa.message}\n`
      : `\n[empaquetar] fallo: ${causa instanceof Error ? causa.message : String(causa)}\n`
  );
  process.exitCode = 1;
}
