import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { loadEnv } from 'vite';
import type { Plugin } from 'vite';

const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url));

/**
 * La politica de contenido del HTML empaquetado.
 *
 * El main pone una por cabecera, y para la ventana empaquetada **no sirve**:
 * `webRequest.onHeadersReceived` no se dispara para `file://`, que es como se
 * carga el renderer cuando la app esta instalada. O sea que la unica pantalla
 * que importa endurecer era la unica que se quedaba sin politica. Se comprobo
 * mirando el index.html del build: no traia ninguna.
 *
 * Va solo en el build. El HTML de desarrollo lo sirve Vite, que ahi si pasa por
 * la cabecera del main —donde la politica se afloja para el script inline del
 * preambulo de React—; una meta en el HTML de desarrollo no se podria aflojar y
 * dejaria la ventana en blanco.
 */
const politicaEnElHtml = (): Plugin => ({
  name: 'agk-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const politica = [
      "default-src 'self'",
      "script-src 'self'",
      // React escribe estilos en el atributo `style` (el sacudon del login pasa
      // su duracion por ahi), y eso lo bloquea style-src sin la excepcion.
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      /*
       * `agk-img:` es el esquema propio que sirve la carpeta de fotos bajadas
       * (imagenes/puente.ts), y FALTABA aca.
       *
       * No era un olvido inocuo: esta meta es la unica politica que rige en la
       * app instalada —`onHeadersReceived` no se dispara para `file://`, que es
       * justo por lo que existe—, asi que el catalogo salia sin ninguna foto en
       * el unico sitio donde importa. En desarrollo se veian bien, porque ahi
       * manda la cabecera del main, que si lo tenia.
       *
       * Se descubrio leyendo el HTML de adentro del asar. Las dos politicas
       * ahora las compara `csp.test.ts`.
       *
       * `blob:` es para elegir una foto nueva: `RecorteDeFoto` la muestra con
       * `URL.createObjectURL`, y `'self'` no cubre ese esquema. Sin ella la
       * pantalla de recorte sale en negro diciendo que el archivo no es una
       * imagen. El detalle largo esta en la cabecera del main.
       */
      "img-src 'self' data: blob: agk-img:",
      "connect-src 'self'"
    ].join('; ');
    return html.replace(
      '<meta charset="utf-8">',
      `<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${politica}">`
    );
  }
});

/**
 * El build de verdad: arma los tres procesos y los deja en `out/`.
 * `apps/kiosk/vite.config.ts` sirve solo el renderer en un navegador, para
 * poder mirarlo sin arrancar Electron.
 *
 * Las entradas se llaman `index.ts` y viven en `electron/main/` y
 * `electron/preload/` porque es lo que electron-vite espera, y peleandole se
 * gana un preload llamado `preload.mjs`: la ruta que el main arma apunta a un
 * archivo que no existe, Electron NO falla —carga la ventana sin preload—, y lo
 * unico que se ve es que el pie del login perdio la version.
 *
 * Por lo mismo el package.json de la app no lleva `"type": "module"`: con el,
 * los .js de out/ son ESM, y un preload ESM obliga a `sandbox: false`.
 *
 * El alias del kit apunta al CODIGO FUENTE y no a un dist, igual que en las
 * otras dos configs: lo que se ejecuta es lo que hay en el archivo.
 */
/**
 * La URL y la anon key entran al proceso principal en tiempo de build.
 *
 * No es un descuido de seguridad: la anon key NO es un secreto y esta pensada
 * para viajar dentro del instalador — lo dice el .env.example y lo sostiene el
 * README 5.11. Lo que protege los datos es RLS, no que la llave sea dificil de
 * ver; con ella en la mano igual no se puede insertar un pago suelto.
 *
 * El prefijo vacio en loadEnv es a proposito: el .env del proyecto ya usa
 * SUPABASE_URL a secas, que es tambien como las lee el CLI de Supabase.
 * Renombrarlas a MAIN_VITE_* solo para complacer al bundler seria cambiar dos
 * lugares para no tocar uno.
 */
const entorno = loadEnv(process.env['NODE_ENV'] ?? 'development', aqui('../..'), '');

export default defineConfig({
  main: {
    // TODOS los @agk/* quedan EXCLUIDOS del externalize. Son codigo fuente del
    // workspace, no paquetes de node_modules con su dist: externalizados, el
    // main empaquetado intenta resolver un './algo.js' que no existe y revienta
    // al arrancar.
    //
    // La lista es por paquete y no un patron porque el plugin no acepta uno.
    // Se escribio primero solo con @agk/core, y @agk/db reventó exactamente
    // igual en cuanto la replica empezo a importarlo — el mismo bug, dos veces.
    // Van los cuatro, incluidos los que el main todavia no usa.
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@agk/core', '@agk/db', '@agk/supabase-client', '@agk/ui-glass']
      })
    ],
    resolve: {
      alias: {
        '@agk/core': aqui('../../packages/core/src/index.ts'),
        '@agk/db': aqui('../../packages/db/src/index.ts'),
        '@agk/supabase-client': aqui('../../packages/supabase-client/src/index.ts'),
        '@agk/ui-glass': aqui('../../packages/ui-glass/src/index.ts')
      }
    },
    define: {
      'process.env.SUPABASE_URL': JSON.stringify(entorno['SUPABASE_URL'] ?? ''),
      'process.env.SUPABASE_ANON_KEY': JSON.stringify(entorno['SUPABASE_ANON_KEY'] ?? ''),
      // La instancia de PowerSync. Tampoco es un secreto: sin un JWT valido no
      // entrega un byte, y el JWT sale de auth-pin.
      'process.env.POWERSYNC_URL': JSON.stringify(entorno['POWERSYNC_URL'] ?? ''),
      /*
       * Y este SI es un secreto, aunque chico: el token de LECTURA con el que la
       * app consulta los releases del repo privado (README 5.9).
       *
       * Entra por aca y no por `electron-builder.yml` a proposito: en el yml
       * terminaria en `resources/app-update.yml`, texto plano dentro de la
       * carpeta de instalacion. Compilado queda adentro de app.asar, que no es
       * un escondite serio pero si es mejor que un .yml al lado del .exe. Lo
       * que hace aceptable el riesgo es el ALCANCE del token —`Contents: Read`
       * sobre un solo repo—, no lo dificil que sea encontrarlo.
       *
       * Vacio en desarrollo: sin instalador no hay nada que actualizar, y la
       * pantalla lo dice.
       */
      'process.env.UPDATE_TOKEN': JSON.stringify(entorno['UPDATE_TOKEN'] ?? ''),
      'process.env.UPDATER_DEV': JSON.stringify(entorno['UPDATER_DEV'] ?? '')
    },
    build: { lib: { entry: aqui('./electron/main/index.ts') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: aqui('./electron/preload/index.ts') } }
  },
  renderer: {
    root: aqui('.'),
    plugins: [react(), politicaEnElHtml()],
    resolve: {
      alias: { '@agk/ui-glass': aqui('../../packages/ui-glass/src/index.ts') }
    },
    build: { rollupOptions: { input: aqui('./index.html') } }
  }
});
