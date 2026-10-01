import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Los tests viven junto al codigo (TESTING.md 12). Sin carpeta __tests__.
    // `scripts/` tambien: `publicacion.mjs` decide cuando se publica una version,
    // y lo que decide algo tiene que poder romperse en un test.
    include: ['{apps,packages,scripts}/**/*.test.ts'],
    // Las capas 1-6 tienen que correr en menos de 30 s (TESTING.md 2).
    // Si un test tarda mas de 5 s, algo esta tocando red o disco de verdad.
    testTimeout: 5000,
    // Sin passWithNoTests desde F1: money.ts, time.ts y roles.ts ya entraron,
    // asi que una corrida sin tests dejo de ser el estado normal y paso a ser
    // un bug — un glob roto, un archivo renombrado, una carpeta que no se copio.
    passWithNoTests: false,
    /**
     * Los tests de capa 7 corren de a UNO.
     *
     * No es por lentitud: es porque todos hacen login del mismo empleado, y
     * `generateLink` pisa el token de un solo uso del anterior — GoTrue guarda
     * uno por usuario. En paralelo, solo el ultimo `verifyOtp` encuentra el
     * suyo y los demas reciben "One-time token not found".
     *
     * Es una carrera de verdad de auth-pin, no del test (ver el comentario en
     * la edge function). Aca se evita para que el test mida lo que dice medir;
     * el arreglo de fondo va aparte.
     */
    fileParallelism: process.env['E2E'] !== '1'
  }
});
