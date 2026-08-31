import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url));

/**
 * La app, en el navegador.
 *
 * Es un escalon, no el destino: el build de verdad lo va a hacer electron-vite
 * cuando exista el proceso principal (README 2). Sirve para ver y medir el
 * renderer sin esperar a Electron, que es lo unico que falta para el criterio
 * de salida de F0.
 *
 * El alias apunta al CODIGO FUENTE del kit, no a un dist: lo que se ve es lo
 * que hay en el archivo, sin un paso de build en el medio que pueda estar
 * desactualizado.
 */
export default defineConfig({
  root: aqui('.'),
  plugins: [react()],
  resolve: {
    alias: { '@agk/ui-glass': aqui('../../packages/ui-glass/src/index.ts') }
  },
  server: { port: 4322, strictPort: true }
});
