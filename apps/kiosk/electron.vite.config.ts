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
      "img-src 'self' data:",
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
 * SUPABASE_URL a secas, compartido con los scripts del spike y con el CLI.
 * Renombrarlas a MAIN_VITE_* solo para complacer al bundler seria cambiar tres
 * lugares para no tocar uno.
 */
const entorno = loadEnv(process.env['NODE_ENV'] ?? 'development', aqui('../..'), '');

export default defineConfig({
  main: {
    // @agk/core queda EXCLUIDO del externalize: es codigo fuente del workspace,
    // no un paquete de node_modules con su dist. Externalizado, el main
    // empaquetado intentaria resolver un import que no existe y reventaria al
    // arrancar — con el login adentro, que es lo peor que puede fallar.
    plugins: [externalizeDepsPlugin({ exclude: ['@agk/core'] })],
    resolve: {
      alias: { '@agk/core': aqui('../../packages/core/src/index.ts') }
    },
    define: {
      'process.env.SUPABASE_URL': JSON.stringify(entorno['SUPABASE_URL'] ?? ''),
      'process.env.SUPABASE_ANON_KEY': JSON.stringify(entorno['SUPABASE_ANON_KEY'] ?? '')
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
