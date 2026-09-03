/**
 * LOS EMPLEADOS, TAL COMO SE LEEN.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ESTA TABLA TIENE `pin_hash`, Y POR ESO ESTE SCHEMA NO LO NOMBRA.
 *
 * `appSchema.ts` lo dice con todas las letras: los hashes bajan a la PC a
 * proposito, porque sin ellos no hay login sin red. Vivir en la misma tabla que
 * el nombre es lo que hace peligrosa cualquier consulta comoda: un `select *`
 * sobre `employees` los pone en el proceso que carga codigo de la red.
 *
 * La consulta que usa esto nombra sus columnas una por una y este schema
 * rechaza cualquier fila que traiga una de mas. Son dos candados sobre la misma
 * puerta, y el segundo existe porque el primero se puede aflojar sin querer al
 * agregar una columna.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * HASTA F5 NO HABIA NINGUNA CONSULTA DE EMPLEADOS, y el guardia del puente
 * decia "ninguna consulta toca la tabla de empleados". Se afloja acá con una
 * razon concreta: el README 5.8 dice que **el control no es el permiso, es el
 * rastro** —`opened_by`, `closed_by`, `cancelled_by`— y un rastro que ninguna
 * pantalla puede leer no es un rastro, es una columna. El guardia se volvio mas
 * preciso en vez de desaparecer: lo que no se puede leer es `pin_hash`.
 */
import { z } from 'zod';
import { idSchema, roleSchema } from './vocabulary.js';
import type { Role } from '../roles.js';

export interface Empleado {
  id: string;
  nombre: string;
  rol: Role;
  activo: boolean;
  eliminado: boolean;
}

/** El mismo empleado, ya en dominio. Ver la nota de `ordenDelTableroSchema`. */
export const empleadoSchema: z.ZodType<Empleado, Empleado> = z.object({
  id: idSchema,
  nombre: z.string(),
  rol: roleSchema,
  activo: z.boolean(),
  eliminado: z.boolean()
});

export const filaDeEmpleadoSchema = z
  .strictObject({
    id: idSchema,
    name: z.string(),
    role: roleSchema,
    is_active: z.union([z.boolean(), z.number().int()]),
    deleted_at: z.string().nullable()
  })
  .transform(
    (f): Empleado => ({
      id: f.id,
      nombre: f.name,
      rol: f.role,
      activo: Boolean(f.is_active),
      eliminado: f.deleted_at !== null
    })
  );

/**
 * EL NOMBRE DE QUIEN FIRMO ALGO.
 *
 * Devuelve algo SIEMPRE, aunque el empleado ya no exista: un turno abierto por
 * alguien que despues se dio de baja sigue teniendo que decir de quien fue. La
 * fila del empleado se apaga con `deleted_at`, nunca se borra, asi que el caso
 * de no encontrarlo es raro —una replica a medio bajar— y ahi lo honesto es
 * decir que no se sabe, no dejar el renglon en blanco.
 */
export function nombreDelEmpleado(
  empleados: readonly Empleado[],
  id: string | null
): string {
  if (id === null) return 'alguien';
  return empleados.find((e) => e.id === id)?.nombre ?? 'alguien';
}
