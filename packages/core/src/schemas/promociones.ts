/**
 * LAS PROMOCIONES, COMO SE LEEN Y COMO SE ESCRIBEN.
 *
 * `promotions/types.ts` congela la FORMA desde F1 —es la frontera entre quien
 * escribe el evaluador y quien escribe la pantalla (README 9)—. Esto es la otra
 * mitad: el zod que decide si una fila de la replica se puede creer.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * UNA PROMO QUE NO SE PUEDE LEER **NO APLICA**, y es lo contrario de lo que
 * hace el resto del proyecto.
 *
 * Una foto con una ruta rara se trata como "sin foto" y el producto se sigue
 * vendiendo; un desglose de caja ilegible se lee como vacio y el turno se sigue
 * cerrando. Acá no: una `rule` que no encaja en la union se descarta entera y
 * el carrito cobra precio de lista.
 *
 * La diferencia es que las otras dos degradan hacia NO HACER NADA, y esta
 * degradaria hacia COBRAR UN NUMERO INVENTADO. Entre "el cliente no recibio su
 * 2x1" y "el cliente recibio un descuento que nadie configuro", el primero se
 * nota y se arregla; el segundo se descubre en el reporte de fin de mes.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { colonesPositivosSchema, idSchema } from './vocabulary.js';
import type { Promotion, PromotionRule, Scope } from '../promotions/types.js';

/** 'HH:MM' de reloj de 24 horas. Con ceros adelante: se comparan como texto. */
export const horaDelDiaSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'la hora va como HH:MM');

const scopeSchema: z.ZodType<Scope, Scope> = z.discriminatedUnion('on', [
  z.object({ on: z.literal('order') }),
  z.object({ on: z.literal('products'), ids: z.array(idSchema).min(1) }),
  z.object({ on: z.literal('categories'), ids: z.array(idSchema).min(1) })
]);

/**
 * LA UNION CERRADA, en zod.
 *
 * Los limites no son decoracion: un `buyQty` de cero divide el carrito en
 * infinitos grupos, y un `freeQty` mayor que `buyQty` regala mas unidades de
 * las que el cliente lleva. Los dos son configuraciones que alguien puede
 * teclear sin querer, y ninguna de las dos tiene un significado que valga la
 * pena adivinar.
 */
/*
 * `ZodType<X, X>` —entrada igual a salida— y no `ZodType<X>` a secas: con la
 * forma corta, la ENTRADA queda en `unknown`, y eso se contagia a cualquier
 * schema que lo contenga. Es lo que hace falta para que el candado de
 * `useConsulta` sirva: ver la nota de `ordenDelTableroSchema`.
 */
export const promotionRuleSchema: z.ZodType<PromotionRule, PromotionRule> =
  z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('buy_x_get_y'),
    productIds: z.array(idSchema).min(1),
    buyQty: z.int().min(2),
    freeQty: z.int().min(1)
  }),
  z.object({
    kind: z.literal('percent_off'),
    scope: scopeSchema,
    percent: z.number().min(1).max(100)
  }),
  z.object({
    kind: z.literal('amount_off'),
    scope: scopeSchema,
    amount: colonesPositivosSchema.positive()
  }),
  z.object({
    kind: z.literal('combo_price'),
    productIds: z.array(idSchema).min(2),
    price: colonesPositivosSchema
    })
  ]);

/**
 * QUE SE PUEDE GUARDAR.
 *
 * `freeQty < buyQty` se comprueba acá y no en la union de arriba porque es una
 * relacion entre dos campos: un "lleva 2, paga 0" no es una promocion, es
 * regalar el producto, y si algun dia el negocio quiere eso, el precio va en
 * cero y se ve en el catalogo.
 */
export const promocionSchema = z
  .object({
    id: idSchema,
    nombre: z.string().trim().min(1).max(60),
    activa: z.boolean(),
    desde: z.string().optional(),
    hasta: z.string().optional(),
    /** 0 = domingo, como `getDay()`. Vacio significa "todos los dias". */
    dias: z.array(z.int().min(0).max(6)),
    horaDesde: horaDelDiaSchema.optional(),
    horaHasta: horaDelDiaSchema.optional(),
    apilable: z.boolean(),
    regla: promotionRuleSchema
  })
  .refine((p) => p.regla.kind !== 'buy_x_get_y' || p.regla.freeQty < p.regla.buyQty, {
    message: 'en un 2x1 se regalan menos unidades de las que se llevan',
    path: ['regla']
  });

export type Promocion = z.infer<typeof promocionSchema>;

/* ==========================================================================
   DE LA REPLICA AL DOMINIO.
   ========================================================================== */

/**
 * `days_of_week` es `integer[]` en Postgres y baja como TEXTO.
 *
 * Y no hay una sola forma: segun por donde pase puede llegar como JSON
 * (`[2,4]`) o como literal de arreglo de Postgres (`{2,4}`). Se aceptan las
 * dos y cualquier otra cosa se lee como "todos los dias", que es el valor que
 * no cambia cuando aplica la promo — al reves, adivinar un dia la activaria en
 * el equivocado.
 */
export function diasDeLaSemana(crudo: unknown): number[] {
  if (Array.isArray(crudo)) return crudo.filter((d): d is number => Number.isInteger(d));
  if (typeof crudo !== 'string' || crudo.trim() === '') return [];
  const numeros = [...crudo.matchAll(/\d+/g)].map((m) => Number(m[0]));
  return numeros.filter((d) => d >= 0 && d <= 6);
}

/**
 * LA MISMA PROMO, YA EN DOMINIO — la que valida el renderer.
 *
 * Dos schemas para la misma fila porque el puente la valida dos veces, en dos
 * procesos. Ver la nota larga de `ordenDelTableroSchema` en `tablero.ts`: con
 * el schema equivocado, las promos se descartan en silencio y el 2x1 no aplica
 * nunca — que es la peor forma de fallar, porque el total sale bien.
 */
export const promocionDelMotorSchema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  daysOfWeek: z.array(z.int()).optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  priority: z.number().int(),
  stackable: z.boolean(),
  rule: promotionRuleSchema
});

/**
 * Lo que sale de ese schema, que NO es exactamente una `Promotion`.
 *
 * `exactOptionalPropertyTypes` esta puesto y zod y TypeScript no se ponen de
 * acuerdo sobre que es una propiedad opcional: para el tipo, `startsAt?: string`
 * significa "o esta con un string, o no esta"; para zod, `.optional()` produce
 * `string | undefined`, o sea que TAMBIEN puede estar valiendo `undefined`.
 */
export type PromocionQueLlega = z.infer<typeof promocionDelMotorSchema>;

/**
 * Y la conversion, que borra las claves que llegaron en `undefined`.
 *
 * No es ceremonia de tipos: una promo con `startTime: undefined` presente y una
 * sin la propiedad se comportan igual en el evaluador, pero distinto al
 * serializarse — `JSON.stringify` conserva la clave — y esa diferencia termina
 * en la fila que se guarda. Se limpia acá, una vez, en la frontera.
 */
export function comoLaComeElMotor(p: PromocionQueLlega): Promotion {
  return {
    id: p.id,
    name: p.name,
    active: p.active,
    priority: p.priority,
    stackable: p.stackable,
    rule: p.rule,
    ...(p.startsAt === undefined ? {} : { startsAt: p.startsAt }),
    ...(p.endsAt === undefined ? {} : { endsAt: p.endsAt }),
    ...(p.daysOfWeek === undefined ? {} : { daysOfWeek: p.daysOfWeek }),
    ...(p.startTime === undefined ? {} : { startTime: p.startTime }),
    ...(p.endTime === undefined ? {} : { endTime: p.endTime })
  };
}

const reglaGuardadaSchema = z.union([z.string(), z.record(z.string(), z.unknown())]).transform(
  (crudo, ctx): PromotionRule => {
    let objeto: unknown = crudo;
    if (typeof crudo === 'string') {
      try {
        objeto = JSON.parse(crudo);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'la regla no es json' });
        return z.NEVER;
      }
    }
    const leida = promotionRuleSchema.safeParse(objeto);
    if (!leida.success) {
      ctx.addIssue({ code: 'custom', message: 'la regla no es de ningun tipo conocido' });
      return z.NEVER;
    }
    return leida.data;
  }
);

/**
 * La fila de `promotions` convertida en la `Promotion` que come el evaluador.
 *
 * Los booleanos llegan como 0 y 1: el schema local de PowerSync no tiene
 * `boolean`. Y los campos opcionales se OMITEN en vez de ir en `undefined`,
 * porque `exactOptionalPropertyTypes` esta puesto.
 */
export const filaDePromocionSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    active: z.union([z.boolean(), z.number().int()]),
    starts_at: z.string().nullable(),
    ends_at: z.string().nullable(),
    days_of_week: z.unknown(),
    start_time: z.string().nullable(),
    end_time: z.string().nullable(),
    priority: z.number().int(),
    stackable: z.union([z.boolean(), z.number().int()]),
    rule: reglaGuardadaSchema
  })
  .transform((f): Promotion => {
    const dias = diasDeLaSemana(f.days_of_week);
    return {
      id: f.id,
      name: f.name,
      active: Boolean(f.active),
      priority: f.priority,
      stackable: Boolean(f.stackable),
      rule: f.rule,
      ...(f.starts_at === null ? {} : { startsAt: f.starts_at }),
      ...(f.ends_at === null ? {} : { endsAt: f.ends_at }),
      ...(dias.length === 0 ? {} : { daysOfWeek: dias }),
      ...(f.start_time === null ? {} : { startTime: f.start_time }),
      ...(f.end_time === null ? {} : { endTime: f.end_time })
    };
  });

/* ==========================================================================
   Y DEL DOMINIO A LA REPLICA.
   ========================================================================== */

/**
 * TODAS LAS PROMOS PESAN LO MISMO.
 *
 * `priority` sigue existiendo en Postgres, en la replica y en el evaluador —es
 * parte del contrato congelado en F1— pero ya no se configura: era un numero
 * que habia que entender ("el 1 se evalua primero") para resolver un empate que
 * casi nunca ocurre, en la unica pantalla donde equivocarse no se nota.
 *
 * Con todas en cero, el desempate del evaluador cae en el `id`, que es uuid v7:
 * ORDEN DE CREACION. O sea que entre dos promos que no se juntan, manda la que
 * se configuro primero. Sigue siendo determinista, que es lo unico que el
 * evaluador necesita de este numero (README 5.16).
 */
export const PESO_DE_UNA_PROMO = 0;

export interface ColumnasDePromocion {
  name: string;
  active: number;
  starts_at: string | null;
  ends_at: string | null;
  days_of_week: string;
  start_time: string | null;
  end_time: string | null;
  priority: number;
  stackable: number;
  rule: string;
}

/**
 * Lo que se escribe. El arreglo y la regla van serializados: en la replica las
 * dos columnas son texto, y quien las sube las manda tal cual a PostgREST, que
 * sabe leer JSON en un `integer[]` y en un `jsonb`.
 */
export function columnasDePromocion(p: Promocion): ColumnasDePromocion {
  return {
    name: p.nombre.trim(),
    active: p.activa ? 1 : 0,
    starts_at: p.desde ?? null,
    ends_at: p.hasta ?? null,
    days_of_week: JSON.stringify([...p.dias].sort((a, b) => a - b)),
    start_time: p.horaDesde ?? null,
    end_time: p.horaHasta ?? null,
    priority: PESO_DE_UNA_PROMO,
    stackable: p.apilable ? 1 : 0,
    rule: JSON.stringify(p.regla)
  };
}

/** La promo de la replica, en la forma que edita la pantalla. */
export function comoSeEdita(p: Promotion): Promocion {
  return {
    id: p.id,
    nombre: p.name,
    activa: p.active,
    dias: [...(p.daysOfWeek ?? [])],
    apilable: p.stackable,
    regla: p.rule,
    ...(p.startsAt === undefined ? {} : { desde: p.startsAt }),
    ...(p.endsAt === undefined ? {} : { hasta: p.endsAt }),
    ...(p.startTime === undefined ? {} : { horaDesde: p.startTime }),
    ...(p.endTime === undefined ? {} : { horaHasta: p.endTime })
  };
}
