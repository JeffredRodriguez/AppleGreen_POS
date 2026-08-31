import { describe, expect, it } from 'vitest';
import { AREAS } from '@agk/core';
import { VIEWS } from './navigation.js';

/**
 * LA COSTURA ENTRE LAS DOS LISTAS DE VISTAS.
 *
 * `VIEWS` vive aca porque `app/navigation.ts` es uno de los dos unicos archivos
 * compartidos entre los tres devs: un renglon por rebanada, acordado por PR
 * (README 9). `AREAS` vive en `@agk/core` porque la matriz de permisos tambien
 * alimenta las politicas RLS de Postgres, y Postgres no puede importar de la
 * app.
 *
 * Son dos listas del mismo conjunto, y por eso este test existe. Sin el, la
 * octava vista se agrega aca, nadie la agrega a la matriz, y queda una pantalla
 * que el gating no sabe evaluar — que es la forma silenciosa de dejar una
 * puerta abierta.
 */
describe('VIEWS y la matriz de permisos', () => {
  it('nombran exactamente el mismo conjunto de vistas', () => {
    expect([...VIEWS].sort()).toEqual([...AREAS].sort());
  });

  it('no tienen duplicados', () => {
    expect(new Set(VIEWS).size).toBe(VIEWS.length);
    expect(new Set(AREAS).size).toBe(AREAS.length);
  });
});
