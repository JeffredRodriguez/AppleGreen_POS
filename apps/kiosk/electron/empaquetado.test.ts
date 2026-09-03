import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/**
 * LO QUE EL INSTALADOR TIENE QUE LLEVAR (README 8, F6).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ESTE ARCHIVO EXISTE POR UN FALLO REAL, encontrado empaquetando de verdad.
 *
 * `@powersync/node` declara `better-sqlite3` como peer OPCIONAL y despues lo
 * carga igual, en runtime y con un import dinamico:
 *
 *     const module = await import('better-sqlite3');   // db/SqliteWorker.js
 *
 * O sea: es obligatorio y esta declarado como si no lo fuera. Como la app nunca
 * lo puso en sus dependencias, el primer instalador salio SIN LA BASE DE DATOS
 * adentro. Todo verde: 914 tests pasando, `pnpm build:app` sin una queja, y un
 * .exe que abre la ventana y no puede vender.
 *
 * Nada de esto se ve sin empaquetar, porque en desarrollo `better-sqlite3` esta
 * en el node_modules de la raiz —lo instalo pnpm por la peer— y todo resuelve.
 * Lo que decide que entre al paquete es que este declarado en el package.json
 * DE LA APP, y eso es lo que se afirma aca.
 * ────────────────────────────────────────────────────────────────────────────
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));
const laApp = join(aqui, '..');
const laRaiz = join(aqui, '..', '..', '..');

const paquete = (donde: string): { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } =>
  JSON.parse(readFileSync(join(donde, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

const yml = load(readFileSync(join(laApp, 'electron-builder.yml'), 'utf8')) as {
  electronVersion: string;
  asarUnpack: string[];
  files: string[];
  directories: { output: string };
};

describe('la app declara lo que carga en runtime', () => {
  /**
   * Un import dinamico no lo ve ningun analizador estatico, ni el bundler ni
   * `depcruise`. La unica forma de que `better-sqlite3` entre al instalador es
   * que este en las dependencias de la app, escrito a mano y sabiendo por que.
   */
  it('better-sqlite3 es una dependencia directa, no una peer prestada', () => {
    expect(paquete(laApp).dependencies?.['better-sqlite3']).toBeDefined();
  });

  /**
   * Y EN EL RANGO QUE PIDE EL SDK. Estaba instalada la 13.0.3 mientras
   * `@powersync/node` declara `12.x`: funcionaba en desarrollo y nadie lo
   * miraba, porque una peer sin cumplir es un aviso de pnpm entre veinte.
   */
  it('en la version mayor que pide @powersync/node', () => {
    const pide =
      (
        JSON.parse(
          readFileSync(join(laRaiz, 'node_modules/@powersync/node/package.json'), 'utf8')
        ) as { peerDependencies: Record<string, string> }
      ).peerDependencies['better-sqlite3'] ?? '';
    const mayorQuePide = /(\d+)/.exec(pide)?.[1];
    const mayorQueUsamos = /(\d+)/.exec(paquete(laApp).dependencies?.['better-sqlite3'] ?? '')?.[1];

    expect(mayorQuePide).toBeDefined();
    expect(mayorQueUsamos).toBe(mayorQuePide);
  });
});

describe('lo nativo queda fuera del asar', () => {
  /**
   * `app.asar` es un archivo empaquetado y `dlopen` no carga desde adentro:
   * necesita una ruta real en el disco. Las dos piezas nativas de esta app son
   * las dos mitades de la base, o sea lo unico sin lo que no arranca.
   *
   * Sin estas dos lineas la app instalada abre la ventana y muere al primer
   * `new PowerSyncDatabase`, con un error de modulo que no menciona el asar.
   */
  it('better-sqlite3 y la extension de PowerSync', () => {
    expect(yml.asarUnpack).toContain('**/node_modules/better-sqlite3/**');
    expect(yml.asarUnpack).toContain('**/node_modules/@powersync/node/lib/**');
  });
});

describe('el yml del empaquetador', () => {
  /**
   * LA VERSION DE ELECTRON ESTA FIJADA Y TIENE QUE SEGUIR AL PAQUETE.
   *
   * Se fija porque en un workspace pnpm electron-builder no siempre encuentra
   * electron desde apps/kiosk. Pero fijada y vieja es peor que no fijarla: el
   * instalador saldria con un Electron distinto del que se probo, y los
   * binarios nativos de la base estan compilados contra un ABI concreto.
   */
  it('electronVersion sigue a la devDependency de la raiz', () => {
    expect(yml.electronVersion).toBe(
      paquete(laRaiz).devDependencies?.['electron']?.replace(/^\^|~/, '')
    );
  });

  /**
   * LA SALIDA NO PUEDE VOLVER A ONEDRIVE.
   *
   * El repo vive en `OneDrive\Documentos\...`, y el empaquetador arma la
   * carpeta como `.tmp` y la renombra. OneDrive tiene handles abiertos sobre lo
   * que sincroniza, asi que ese rename falla con EPERM — reproducible, las dos
   * veces, con la carpeta recien borrada. Alguien que "ordene" esta ruta de
   * vuelta adentro del repo rompe el build entero y el error no menciona
   * OneDrive por ningun lado.
   */
  it('el build sale a una carpeta que OneDrive no sincroniza', () => {
    expect(yml.directories.output).toContain('${env.LOCALAPPDATA}');
  });
});
