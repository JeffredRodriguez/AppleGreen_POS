// Schema Prisma (solo Postgres, dev-time) + schema de la replica local + paridad.
//
// El schema local NO es nuestro: text, integer y real, sin NOT NULL y sin claves
// foraneas (README 5.3). Por eso los schemas Zod de @agk/core dejan de ser
// opcionales — son la unica validacion entre el usuario y los datos.
//
// La paridad entre los dos schemas la comprueba parity.test.ts, que corre con
// `pnpm test` y tambien suelto con `pnpm db:check-parity`.

export { AppSchema, COLUMNAS, TABLAS_SOLO_DEL_SERVIDOR } from './appSchema.js';
export type { TipoLocal } from './appSchema.js';

export { leerSchemaPrisma } from './prismaSchema.js';
export type { ColumnaPostgres, TablaPostgres } from './prismaSchema.js';
