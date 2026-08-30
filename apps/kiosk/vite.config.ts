import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url));

/**
 * Servidor del banco de pruebas. NO es el build de la app: eso lo hace
 * electron-vite cuando exista el proceso principal (README 2).
 *
 * El alias apunta al CODIGO FUENTE del kit, no a un dist. Asi lo que se ve en
 * el banco es lo que hay en el archivo, sin un paso de build en el medio que
 * pueda estar desactualizado.
 */
export default defineConfig({
  root: aqui('./banco'),
  plugins: [react()],
  resolve: {
    alias: { '@agk/ui-glass': aqui('../../packages/ui-glass/src/index.ts') }
  },
  server: { port: 4321, strictPort: true }
});
