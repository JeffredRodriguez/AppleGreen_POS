/**
 * LO QUE DEVUELVEN LAS CUENTAS DEL REPORTE.
 *
 * Cinco agregaciones, y todas las hace SQLite. Traer las ordenes del mes para
 * sumarlas en JavaScript serian miles de filas por el IPC cada vez que alguien
 * mueve el rango — y la suma la haria un proceso que ya tiene que dibujar.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * LAS ANULADAS: DOS REGLAS DISTINTAS, Y LAS DOS SON CORRECTAS.
 *
 * Lo que se VENDIO no las cuenta: una orden anulada no es una venta (README
 * 5.12). Lo que se COBRO si las cuenta, porque la plata entro de verdad — y lo
 * que la saca es el movimiento `payout` de la anulacion, que vive en la caja.
 *
 * Por eso `pagosPorMetodo` trae el total sin filtrar Y cuanto de ese total es
 * de ordenes anuladas: es el unico par de numeros con el que el reporte y el
 * arqueo del mismo dia pueden compararse sin que nadie tenga que explicar la
 * diferencia. Ese es, textual, el criterio de salida de F5.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { z } from 'zod';
import { businessDaySchema, discountReasonSchema, paymentMethodSchema } from './vocabulary.js';
import type { DiscountReason, PaymentMethod } from './vocabulary.js';

/** Un dia de negocio con lo que dejo. */
export interface DiaDelReporte {
  dia: string;
  /** Sin las anuladas: una orden anulada no es una venta. */
  ordenes: number;
  anuladas: number;
  total: number;
  descuentos: number;
  /**
   * LO QUE SE VENDIO PERO TODAVIA NO SE COBRO: las cuentas abiertas del dia.
   *
   * Sin este numero el reporte MIENTE por omision, y de la peor forma: `total`
   * suma lo que se vendio y `pagosPorMetodo` suma lo que entro al cajon, asi
   * que una cuenta sin pagar abre una diferencia entre los dos que se lee
   * exactamente igual que plata faltante. El dueño no tiene como distinguir
   * "don Beto no ha pagado todavia" de "alguien se llevo ocho mil colones".
   *
   * Con esta columna los dos numeros vuelven a cerrar solos:
   *
   *     total - cuentas  ==  lo cobrado de ordenes no anuladas
   *
   * Es la misma razon por la que `pagosPorMetodo` trae `anulado` aparte: un
   * reporte que no explica su propia diferencia obliga a alguien a explicarla
   * de memoria, y eso no escala a un mes.
   */
  cuentas: number;
}

/*
 * SIN `transform`: la fila y el dominio son lo MISMO acá.
 *
 * Las cinco agregaciones ya salen del SQL con los nombres del dominio —`AS
 * dia`, `AS ordenes`— asi que no hay nada que convertir. Y eso importa mas de
 * lo que parece: el puente valida la misma fila dos veces, una en cada proceso,
 * y un schema que transforma no sirve para la segunda (ver la nota de
 * `ordenDelTableroSchema`). Sin transform, uno solo alcanza para las dos.
 */
export const filaDeDiaSchema: z.ZodType<DiaDelReporte, DiaDelReporte> = z.object({
  dia: businessDaySchema,
  ordenes: z.number().int(),
  anuladas: z.number().int(),
  total: z.number().int(),
  descuentos: z.number().int(),
  cuentas: z.number().int()
});

export interface PagoDelReporte {
  metodo: PaymentMethod;
  /** TODO lo cobrado, anuladas incluidas: la plata entro. */
  total: number;
  /** Cuanto de lo de arriba es de ordenes anuladas. */
  anulado: number;
  cuantos: number;
}

export const filaDePagoSchema: z.ZodType<PagoDelReporte, PagoDelReporte> = z.object({
  metodo: paymentMethodSchema,
  total: z.number().int(),
  anulado: z.number().int(),
  cuantos: z.number().int()
});

export interface ProductoDelReporte {
  id: string;
  /**
   * EL NOMBRE DE HOY, no el que tenia al venderse.
   *
   * Es al reves que el ticket, que guarda el nombre congelado a proposito
   * (README 5.7) — y las dos son correctas porque contestan preguntas
   * distintas. El ticket dice QUE SE VENDIO ese dia; el reporte agrupa por
   * PRODUCTO, y el producto es el mismo aunque le hayan corregido una tilde.
   * Con el nombre congelado, "Café con leche" y "Cafe con leche" serian dos
   * renglones del top que nadie puede sumar.
   */
  nombre: string;
  cantidad: number;
  total: number;
}

export const filaDeProductoVendidoSchema: z.ZodType<ProductoDelReporte, ProductoDelReporte> =
  z.object({
    id: z.string(),
    nombre: z.string(),
    cantidad: z.number().int(),
    total: z.number().int()
  });

export interface EmpleadoDelReporte {
  /** El id: el nombre lo resuelve la pantalla con la consulta de empleados. */
  id: string;
  ordenes: number;
  total: number;
}

export const filaDeEmpleadoVendedorSchema: z.ZodType<EmpleadoDelReporte, EmpleadoDelReporte> =
  z.object({
    id: z.string(),
    ordenes: z.number().int(),
    total: z.number().int()
  });

export interface DescuentoDelReporte {
  motivo: DiscountReason;
  total: number;
  cuantos: number;
}

export const filaDeDescuentoSchema: z.ZodType<DescuentoDelReporte, DescuentoDelReporte> =
  z.object({
    motivo: discountReasonSchema,
    total: z.number().int(),
    cuantos: z.number().int()
  });

/* ==========================================================================
   Y LAS CUENTAS QUE SE HACEN CON ESO.
   ========================================================================== */

export interface ResumenDelReporte {
  ordenes: number;
  anuladas: number;
  total: number;
  descuentos: number;
  /** Lo vendido que todavia no se cobro. Ver `DiaDelReporte.cuentas`. */
  cuentas: number;
  /** Lo que salio en promedio cada orden. Cero ordenes es cero, no NaN. */
  promedio: number;
}

/**
 * El resumen del rango entero, sumado desde los dias.
 *
 * Se suma acá y no en otra consulta a proposito: dos consultas que cuentan lo
 * mismo con dos `where` distintos es como el total de arriba deja de coincidir
 * con la suma de la tabla de abajo, y eso lo nota cualquiera.
 */
export function resumirElReporte(dias: readonly DiaDelReporte[]): ResumenDelReporte {
  const ordenes = dias.reduce((s, d) => s + d.ordenes, 0);
  const total = dias.reduce((s, d) => s + d.total, 0);
  return {
    ordenes,
    anuladas: dias.reduce((s, d) => s + d.anuladas, 0),
    total,
    descuentos: dias.reduce((s, d) => s + d.descuentos, 0),
    cuentas: dias.reduce((s, d) => s + d.cuentas, 0),
    promedio: ordenes === 0 ? 0 : Math.round(total / ordenes)
  };
}

/** Lo cobrado en efectivo, que es lo que el arqueo del turno tiene que decir. */
export const efectivoDeLosPagos = (pagos: readonly PagoDelReporte[]): number =>
  pagos.find((p) => p.metodo === 'cash')?.total ?? 0;
