import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * LAS DOS POLITICAS DE CONTENIDO TIENEN QUE DECIR LO MISMO.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * POR QUE HAY DOS, Y POR QUE ESO SE VUELVE UN BUG SOLO.
 *
 * El main pone una por CABECERA (`onHeadersReceived`), y el HTML del build
 * lleva otra en un `<meta>`. No es redundancia: la cabecera **no se dispara
 * para `file://`**, que es exactamente como carga el renderer cuando la app
 * esta instalada. O sea que cada una rige en un sitio distinto:
 *
 *   - en desarrollo (Vite sirve por http) manda la CABECERA;
 *   - en la app instalada manda la META, y solo la meta.
 *
 * La consecuencia es la peor forma de fallar: la unica pantalla que importa
 * endurecer es la unica donde no se prueba nada mirando `pnpm dev`.
 *
 * Y paso. `agk-img:` —el esquema propio que sirve las fotos del catalogo—
 * estaba en la cabecera y NO en la meta. En desarrollo las fotos se veian; en
 * la app instalada el menu salia entero sin una sola imagen. Se descubrio
 * leyendo el HTML de adentro del asar, empaquetando de verdad.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Se leen los dos archivos como TEXTO. Importar el config de vite arrastraria
 * el plugin de React y el de electron-vite a la corrida de tests, y el main no
 * se puede importar sin Electron: las dos politicas son literales escritos a
 * mano, y compararlos como literales es lo que hay que hacer.
 */

const aqui = fileURLToPath(new URL('.', import.meta.url));

const leer = (archivo: string): string => readFileSync(join(aqui, archivo), 'utf8');

/**
 * Las directivas de un bloque `[ "...", "..." ]`, sin los comentarios de en
 * medio.
 *
 * La cabecera del main escribe algunas con template literal —
 * `` `script-src 'self'${enDesarrollo ? " 'unsafe-inline'" : ''}` `` — asi que
 * no alcanza con leer las comillas dobles. De cada interpolacion se toman las
 * cadenas literales que tenga adentro, que son justamente los permisos que
 * solo existen en desarrollo; el ternario que decide cuando se aplican no
 * importa aca, porque los filtra `SOLO_EN_DESARROLLO`.
 */
function directivas(fuente: string, desde: string): Map<string, Set<string>> {
  const inicio = fuente.indexOf(desde);
  expect(inicio, `no se encontro '${desde}'`).toBeGreaterThan(-1);
  const bloque = fuente.slice(inicio, fuente.indexOf("].join('; ')", inicio));

  /* Dos pasadas y no una: adentro de un template literal hay comillas dobles
     —`${enDesarrollo ? " 'unsafe-inline'" : ''}`— y un patron que acepte los
     dos delimitadores a la vez corta la linea en esa comilla. */
  const crudas = [
    ...[...bloque.matchAll(/"([a-z-]+-src[^"]*)"/g)].map((m) => m[1]),
    ...[...bloque.matchAll(/`([a-z-]+-src[^`]*)`/g)].map((m) => m[1])
  ];

  const mapa = new Map<string, Set<string>>();
  for (const cruda of crudas) {
    /* La interpolacion se BORRA, no se interpreta: adentro hay un ternario, y
       leerlo con una expresion regular termina colando el ' : ' como si fuera
       un permiso. Lo que vive ahi es lo que solo existe en desarrollo, y que
       sea SOLO eso lo comprueba el ultimo test del archivo. */
    const linea = (cruda ?? '').replace(/\$\{[^}]*\}/g, ' ');
    const [nombre, ...valores] = linea.split(/\s+/).filter((x) => x !== '');
    if (nombre === undefined) continue;
    /* Una misma directiva puede venir de las dos pasadas —la meta la escribe
       con comillas y el main con backtick—: se unen, no se pisan. */
    const yaEstaba = mapa.get(nombre) ?? new Set<string>();
    for (const v of valores) yaEstaba.add(v);
    mapa.set(nombre, yaEstaba);
  }
  return mapa;
}

const meta = directivas(leer('../electron.vite.config.ts'), "const politica = [");
const cabecera = directivas(leer('./main/index.ts'), "const politica = [");

/**
 * Lo que la cabecera tiene DE MAS a proposito, y solo en desarrollo.
 *
 * Vite inyecta el preambulo de React Fast Refresh como script inline, y habla
 * con su propio servidor por websocket. Nada de eso existe empaquetado, asi
 * que la meta queda mas estricta — que es donde importa.
 */
const SOLO_EN_DESARROLLO = new Set([
  "'unsafe-inline'", // script-src, por el preambulo de React
  'ws://localhost:*',
  'http://localhost:*'
]);

describe('la politica de contenido del HTML y la del main', () => {
  it('cubren exactamente las mismas directivas', () => {
    expect([...meta.keys()].sort()).toEqual([...cabecera.keys()].sort());
  });

  /**
   * ESTA ES LA QUE HABRIA ATRAPADO LO DE `agk-img:`.
   *
   * Todo lo que la CABECERA permite tiene que estar tambien en la META, salvo
   * lo que solo existe en desarrollo. Al reves no hace falta comprobarlo: una
   * meta mas permisiva que la cabecera seria un bug distinto, y lo cubre el
   * test de abajo.
   */
  it('lo que la cabecera permite, la meta tambien — salvo lo de desarrollo', () => {
    for (const [nombre, valores] of cabecera) {
      const enLaMeta = meta.get(nombre) ?? new Set<string>();
      for (const valor of valores) {
        if (SOLO_EN_DESARROLLO.has(valor)) continue;
        expect(
          enLaMeta.has(valor),
          `'${valor}' esta en la cabecera de ${nombre} y falta en la meta del HTML: ` +
            'en la app instalada manda la meta, asi que esto queda bloqueado solo ahi'
        ).toBe(true);
      }
    }
  });

  it('y la meta no afloja nada que la cabecera no permita', () => {
    for (const [nombre, valores] of meta) {
      const enLaCabecera = cabecera.get(nombre) ?? new Set<string>();
      for (const valor of valores) {
        expect(
          enLaCabecera.has(valor),
          `'${valor}' esta en la meta de ${nombre} y no en la cabecera`
        ).toBe(true);
      }
    }
  });

  /**
   * LO QUE LA CABECERA DEJA CONDICIONAL ES SOLO LO DE DESARROLLO.
   *
   * `directivas` borra las interpolaciones, asi que sin este test un permiso
   * permanente escondido adentro de un ternario se escaparia de la comparacion
   * de arriba — y ese es justo el hueco por donde volveria a pasar lo de
   * `agk-img:`.
   */
  it('nada permanente escondido en un ternario de la cabecera', () => {
    const fuente = leer('./main/index.ts');
    const inicio = fuente.indexOf('const politica = [');
    const bloque = fuente.slice(inicio, fuente.indexOf("].join('; ')", inicio));

    for (const [, dentro] of bloque.matchAll(/\$\{([^}]*)\}/g)) {
      /* Cada literal de adentro puede traer VARIOS permisos —el connect-src de
         desarrollo es " ws://localhost:* http://localhost:*"—, asi que se
         parte por espacios y se mira uno por uno. */
      for (const [, literal] of (dentro ?? '').matchAll(/["']([^"']*)["']/g)) {
        for (const valor of (literal ?? '').split(/\s+/).filter((x) => x !== '')) {
          expect(
            SOLO_EN_DESARROLLO.has(valor),
            `la cabecera deja '${valor}' bajo condicion y no esta declarado como de desarrollo`
          ).toBe(true);
        }
      }
    }
  });

  /**
   * LOS DOS ESQUEMAS DE IMAGEN QUE LA APP NECESITA, nombrados uno por uno.
   *
   * Las comparaciones de arriba miran que las dos politicas digan lo mismo, y
   * por eso no atrapan que a alguien le sobre un permiso y lo saque de LAS DOS
   * — quedarian igual de parejas y la app igual de rota. Cada uno tiene una
   * pantalla detras:
   *
   *   - `agk-img:` sirve las fotos ya guardadas del catalogo;
   *   - `blob:` muestra la que se acaba de elegir, antes de guardarla.
   *
   * Ninguno de los dos deja entrar nada de afuera: `agk-img:` lo resuelve el
   * main contra una carpeta local, y una direccion `blob:` solo la fabrica el
   * renderer con algo que ya tiene en memoria.
   */
  it('img-src deja ver las fotos guardadas y la que se acaba de elegir', () => {
    for (const [donde, politica] of [
      ['la meta', meta],
      ['la cabecera', cabecera]
    ] as const) {
      const imgSrc = politica.get('img-src') ?? new Set<string>();
      expect(
        imgSrc.has('agk-img:'),
        `${donde} no deja cargar agk-img:, y el catalogo sale sin una sola foto`
      ).toBe(true);
      expect(
        imgSrc.has('blob:'),
        `${donde} no deja cargar blob:, y recortar una foto nueva sale en negro ` +
          'diciendo que el archivo no es una imagen'
      ).toBe(true);
    }
  });

  /**
   * Y LO QUE NO SE NEGOCIA, escrito aparte: que `default-src` siga siendo
   * `'self'` y que no aparezca un host remoto. Las dos comparaciones de arriba
   * pasarian igual si alguien agregara `https://cdn.loquesea` a las DOS.
   */
  it('nada de hosts remotos, en ninguna de las dos', () => {
    for (const [donde, politica] of [
      ['la meta', meta],
      ['la cabecera', cabecera]
    ] as const) {
      expect(politica.get('default-src'), donde).toEqual(new Set(["'self'"]));
      for (const [nombre, valores] of politica) {
        for (const valor of valores) {
          expect(
            /^https?:\/\/(?!localhost)/.test(valor),
            `${donde} deja entrar '${valor}' en ${nombre}`
          ).toBe(false);
        }
      }
    }
  });
});
