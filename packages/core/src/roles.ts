/**
 * LA MATRIZ DE PERMISOS.
 *
 * Unica, y en un solo lugar: nunca un `if (role === 'owner')` desparramado por
 * las rebanadas (README 5.8). La misma matriz alimenta el gating de
 * `app/navigation.ts` y las politicas RLS de Postgres.
 *
 * LA MATRIZ ES CASI PLANA, Y ES A PROPOSITO. Los dos roles hacen lo mismo
 * salvo dar de alta, editar y desactivar empleados —y cambiar sus PIN—. En un
 * negocio de dos personas, un permiso que el empleado no tiene obliga al dueño
 * a estar presente para todo.
 *
 * El control no es el permiso, es el RASTRO: `applied_by`, `cancelled_by`,
 * `opened_by`, `closed_by`, `changed_by`. Eso queda para siempre. Antes de
 * quitarle algo al empleado aca, hay que preguntarse si lo que falta es una
 * puerta o una firma; casi siempre es una firma.
 */

export const ROLES = ['owner', 'employee'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Las areas navegables. El MISMO conjunto que `VIEWS` de `app/navigation.ts`,
 * que es el archivo compartido donde se agrega un renglon por rebanada
 * (README 9). Se repite aca porque `@agk/core` no puede importar de la app —y
 * porque las politicas RLS de Postgres tampoco pueden—, y un test de la app
 * verifica que los dos conjuntos sean identicos. Sin ese test esto seria una
 * copia condenada a desincronizarse.
 */
export const AREAS = [
  'dashboard',
  'take-order',
  'orders',
  'products',
  'cash',
  'reports',
  'reminders',
  'settings'
] as const;
export type Area = (typeof AREAS)[number];

/**
 * Lo que se puede HACER, que no es lo mismo que a que pantalla se entra.
 * 'Empleados' no es una vista: es una seccion adentro de Ajustes, y es la
 * unica celda de la matriz que separa a los dos roles.
 */
export const CAPABILITIES = [
  'manage-employees',
  'change-any-pin',
  'edit-prices',
  'void-order',
  'open-shift',
  'close-shift',
  'apply-discount'
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * LA UNICA DIFERENCIA ENTRE LOS DOS ROLES.
 *
 * Se escribe como la excepcion y no como dos listas completas para que la
 * forma del codigo diga lo que dice el README: la matriz es plana salvo aca.
 * Con dos listas, apretarle un permiso al empleado seria borrar un renglon y
 * no se notaria; asi hay que agregarlo aca, a la vista.
 */
const SOLO_DEL_DUENO: readonly Capability[] = ['manage-employees', 'change-any-pin'];

/**
 * Falla cerrado.
 *
 * Si mañana aparece un tercer rol —o las sucursales— y alguien olvida
 * agregarlo, el resultado tiene que ser "sin permisos", no "con todos". El tipo
 * ya lo impide en TypeScript; esta funcion existe para el rol que llega de la
 * base de datos o de un JWT, donde el tipo no garantiza nada.
 */
export function isRole(role: string): role is Role {
  return (ROLES as readonly string[]).includes(role);
}

/** Si el rol puede entrar a un area. Hoy los dos entran a todas. */
export function canSee(role: string, area: string): boolean {
  if (!isRole(role)) return false;
  return (AREAS as readonly string[]).includes(area);
}

/** Si el rol puede ejecutar una accion. */
export function can(role: string, capability: string): boolean {
  if (!isRole(role)) return false;
  if (!(CAPABILITIES as readonly string[]).includes(capability)) return false;
  if ((SOLO_DEL_DUENO as readonly string[]).includes(capability)) return role === 'owner';
  return true;
}

/** Las areas que el rol puede ver, en el orden de AREAS. Para el gating del shell. */
export function areasFor(role: string): readonly Area[] {
  return AREAS.filter((a) => canSee(role, a));
}
