import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Los tests viven junto al codigo (TESTING.md 12). Sin carpeta __tests__.
    include: ['{apps,packages}/**/*.test.ts'],
    // Las capas 1-6 tienen que correr en menos de 30 s (TESTING.md 2).
    // Si un test tarda mas de 5 s, algo esta tocando red o disco de verdad.
    testTimeout: 5000,
    // En F0 todavia no hay logica que probar. Esta linea SALE en F1, cuando
    // entran money.ts, time.ts y roles.ts: a partir de ahi, cero tests es un bug.
    passWithNoTests: true
  }
});
