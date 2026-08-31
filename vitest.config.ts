import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Los tests viven junto al codigo (TESTING.md 12). Sin carpeta __tests__.
    include: ['{apps,packages}/**/*.test.ts'],
    // Las capas 1-6 tienen que correr en menos de 30 s (TESTING.md 2).
    // Si un test tarda mas de 5 s, algo esta tocando red o disco de verdad.
    testTimeout: 5000,
    // Sin passWithNoTests desde F1: money.ts, time.ts y roles.ts ya entraron,
    // asi que una corrida sin tests dejo de ser el estado normal y paso a ser
    // un bug — un glob roto, un archivo renombrado, una carpeta que no se copio.
    passWithNoTests: false
  }
});
