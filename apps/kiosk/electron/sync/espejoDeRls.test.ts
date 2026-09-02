import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLUMNAS } from '@agk/db';
import { TABLAS_DE_DINERO } from './agrupar.js';

/**
 * QUE `TABLAS_DE_DINERO` SEA DE VERDAD EL ESPEJO DE RLS.
 *
 * `agrupar.ts` afirma que esa lista es "el espejo exacto de las que no tienen
 * policy de INSERT en la migracion de RLS". Era una afirmacion en un comentario
 * — de las que envejecen sin avisar.
 *
 * Si alguna tabla se agrega a la migracion y no a la lista, esta capa la
 * dejaria subir por CRUD normal. El sintoma no seria un error: seria un 42501
 * del servidor, la operacion volviendo a la cola, y una venta reintentandose
 * para siempre. O peor, si alguien "arregla" el 42501 agregando una policy de
 * INSERT, el invariante `Σ pagos == total` deja de ser cumplible y nadie se
 * entera (README 5.11).
 *
 * Se leen los ARCHIVOS de migracion y no la base: esto tiene que correr en CI,
 * sin Postgres y sin credenciales.
 */

const MIGRACIONES = join('supabase', 'migrations');

/** `create policy <nombre> on public.<tabla> for <cmd>` */
const CREA = /create\s+policy\s+(\w+)\s+on\s+public\.(\w+)\s+(?:as\s+\w+\s+)?for\s+(\w+)/gi;
/** `drop policy <nombre> on public.<tabla>` */
const BORRA = /drop\s+policy\s+(?:if\s+exists\s+)?(\w+)\s+on\s+public\.(\w+)/gi;
/** `alter table public.<tabla> enable row level security` */
const ENCIENDE_RLS = /alter\s+table\s+public\.(\w+)\s+enable\s+row\s+level\s+security/gi;

const sinComentarios = (t: string): string => t.replace(/^\s*--[^\n]*$/gm, '');

/** El estado FINAL, aplicando los archivos en el orden en que corrieron. */
function estadoDeRls(): { conRls: Set<string>; conInsert: Set<string>; conDelete: Set<string> } {
  const archivos = readdirSync(MIGRACIONES)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const conRls = new Set<string>();
  // nombre de policy -> { tabla, permiteInsert, permiteDelete }
  const policies = new Map<
    string,
    { tabla: string; permiteInsert: boolean; permiteDelete: boolean }
  >();

  for (const archivo of archivos) {
    const sql = sinComentarios(readFileSync(join(MIGRACIONES, archivo), 'utf8'));

    for (const m of sql.matchAll(ENCIENDE_RLS)) conRls.add(m[1] as string);
    for (const m of sql.matchAll(BORRA)) policies.delete(m[1] as string);
    for (const m of sql.matchAll(CREA)) {
      const cmd = (m[3] as string).toLowerCase();
      policies.set(m[1] as string, {
        tabla: m[2] as string,
        permiteInsert: cmd === 'insert' || cmd === 'all',
        permiteDelete: cmd === 'delete' || cmd === 'all'
      });
    }
  }

  const conInsert = new Set<string>();
  const conDelete = new Set<string>();
  for (const { tabla, permiteInsert, permiteDelete } of policies.values()) {
    if (permiteInsert) conInsert.add(tabla);
    if (permiteDelete) conDelete.add(tabla);
  }
  return { conRls, conInsert, conDelete };
}

const { conRls, conInsert, conDelete } = estadoDeRls();

/**
 * Las que el cliente replica: las que estan en el AppSchema. `auth_attempts`
 * tiene RLS y cero policies, pero no baja a la PC y el cliente no la toca
 * nunca — no es una tabla de dinero, es un contador del servidor.
 */
const replicadas = new Set(Object.keys(COLUMNAS));

describe('el espejo entre RLS y la cola', () => {
  it('las migraciones se leyeron de verdad', () => {
    // Si el parser dejara de encontrar policies, todo lo de abajo pasaria
    // vacio contra vacio y este test no protegeria nada.
    expect(conRls.size).toBeGreaterThanOrEqual(14);
    expect(conInsert.size).toBeGreaterThan(0);
  });

  it('TABLAS_DE_DINERO es exactamente lo replicado sin policy de INSERT', () => {
    const sinInsert = [...replicadas].filter((t) => conRls.has(t) && !conInsert.has(t)).sort();

    expect([...TABLAS_DE_DINERO].sort()).toEqual(sinInsert);
  });

  it('ninguna tabla de dinero tiene policy de INSERT', () => {
    // El mecanismo del README 5.11 es la AUSENCIA de la policy. Si alguien
    // agrega una, esto lo dice antes de que llegue a produccion.
    const conPuertaAbierta = [...TABLAS_DE_DINERO].filter((t) => conInsert.has(t));

    expect(conPuertaAbierta).toEqual([]);
  });

  it('el catalogo SI se escribe directo, o no habria como editar precios', () => {
    for (const tabla of ['categories', 'products', 'variant_groups', 'variants']) {
      expect(conInsert.has(tabla)).toBe(true);
    }
  });

  /**
   * DE ESTO DEPENDE `agrupar`, que rechaza TODO DELETE de la cola.
   *
   * El motivo es que un DELETE que RLS filtra no vuelve como error: PostgREST
   * responde 204 sin haber borrado nada, el conector lo da por bueno, y la fila
   * vuelve a bajar en la siguiente sincronizacion. El dia que alguien agregue
   * una policy de DELETE a una tabla de `public`, esa decision tiene que pasar
   * por aca — no colarse y dejar el rechazo del cliente sin sentido.
   *
   * Las fotos del bucket SI se borran, y no contradice nada: viven en
   * `storage.objects`, no en `public`, y lo que se pierde al borrar una es que
   * hay que volver a subirla (README 5.21).
   */
  it('ninguna tabla de public tiene policy de DELETE', () => {
    expect([...conDelete].sort()).toEqual([]);
  });

  it('toda tabla replicada tiene RLS encendido', () => {
    const desprotegidas = [...replicadas].filter((t) => !conRls.has(t));

    expect(desprotegidas).toEqual([]);
  });
});
