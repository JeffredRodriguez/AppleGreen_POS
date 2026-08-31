import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url));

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
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: aqui('./electron/main/index.ts') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: aqui('./electron/preload/index.ts') } }
  },
  renderer: {
    root: aqui('.'),
    plugins: [react()],
    resolve: {
      alias: { '@agk/ui-glass': aqui('../../packages/ui-glass/src/index.ts') }
    },
    build: { rollupOptions: { input: aqui('./index.html') } }
  }
});
