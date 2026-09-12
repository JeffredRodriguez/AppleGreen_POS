/**
 * LOS RECORDATORIOS: una nota con hora.
 *
 * El alquiler, la patente, el agua, un salario, una deuda. No es una tabla de
 * tareas con estados ni un calendario: es lo minimo para que algo con fecha no
 * se pase.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * `avisado` NO ES LA INSIGNIA, y son dos preguntas distintas.
 *
 * `avisado` es cuantos de los cuatro avisos YA SE MOSTRARON, y nunca baja: es
 * lo unico que evita que el aviso de "faltan tres dias" vuelva a saltar en cada
 * arranque de la app.
 *
 * El numero de la insignia se CALCULA con la fecha y el reloj —vive en
 * `features/reminders/avisos.ts`— porque cambia solo con el paso del tiempo.
 * Guardarlo seria guardar algo que hay que reescribir todos los dias para que
 * siga siendo cierto.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { idSchema, instanteSchema } from './vocabulary.js';

/** Cuantos avisos hay antes de la fecha. Ver `AVISOS` en la rebanada. */
export const CUANTOS_AVISOS = 4;

export interface Recordatorio {
  id: string;
  /** Que hay que hacer. Es exactamente lo que se lee en el aviso. */
  texto: string;
  /** Cuando. Un instante ISO: "el 22 a las 12" es una hora concreta. */
  cuando: string;
  /** Cuantos de los cuatro avisos ya se mostraron. Nunca baja. */
  avisado: number;
  /** Cuando se dio por hecho, o `null` mientras este pendiente. */
  hechoEn: string | null;
  creadoPor: string;
  /**
   * SI SE SACO DE LA LISTA. Baja igual, como todo lo borrado del proyecto: el
   * filtro vive en el dominio (`armarLaLista`) y no en el SQL, que es la regla
   * que cuida `consultas.test.ts`. Un filtro en la consulta esconderia la fila
   * para siempre, incluida la pantalla que algun dia quiera traerla de vuelta.
   */
  eliminado: boolean;
}

/** El mismo recordatorio, ya en dominio. Ver la nota de `ordenDelTableroSchema`. */
export const recordatorioSchema: z.ZodType<Recordatorio, Recordatorio> = z.object({
  id: idSchema,
  texto: z.string(),
  cuando: z.string(),
  avisado: z.number().int(),
  hechoEn: z.string().nullable(),
  creadoPor: z.string(),
  eliminado: z.boolean()
});

/**
 * LO QUE SE PUEDE GUARDAR.
 *
 * El texto se recorta y no puede quedar vacio: un recordatorio sin texto no
 * recuerda nada, y el CHECK de la migracion dice lo mismo del otro lado. 120
 * caracteres es lo que entra en un aviso sin partirse en cinco renglones —lo
 * que no entra ahi no es un recordatorio, es una nota.
 */
export const recordatorioParaGuardarSchema = z.object({
  id: idSchema,
  texto: z.string().trim().min(1, 'escribí qué hay que recordar').max(120),
  cuando: instanteSchema,
  avisado: z.int().min(0).max(CUANTOS_AVISOS)
});

export type RecordatorioParaGuardar = z.infer<typeof recordatorioParaGuardarSchema>;

/**
 * LA FILA DE LA REPLICA.
 *
 * `notified` puede llegar nulo si la fila la escribio una version vieja: se lee
 * como cero, que es "no se aviso nada todavia". Es la unica lectura que no
 * pierde un aviso — leerlo como cuatro los perderia todos.
 */
export const filaDeRecordatorioSchema = z
  .strictObject({
    id: idSchema,
    title: z.string(),
    due_at: z.string(),
    notified: z.number().int().nullable(),
    done_at: z.string().nullable(),
    created_by: z.string(),
    deleted_at: z.string().nullable()
  })
  .transform(
    (f): Recordatorio => ({
      id: f.id,
      texto: f.title,
      cuando: f.due_at,
      avisado: f.notified ?? 0,
      hechoEn: f.done_at,
      creadoPor: f.created_by,
      eliminado: f.deleted_at !== null
    })
  );
