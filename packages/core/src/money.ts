/**
 * EL DINERO DEL NEGOCIO.
 *
 * Todo monto es un entero de colones (README 5.15). Ni `numeric`, ni `real`,
 * ni un decimal en ningun lado. Se puede porque el negocio contesto tres
 * cosas: los precios ya traen el IVA, no se cobra servicio, y no se redondea a
 * moneda fisica. Si la cuenta da 1695, el cliente paga 1695.
 *
 * Lo que compra esa decision: `Σ pagos == total` es una igualdad EXACTA. En
 * `real` —punto flotante de 64 bits, el tipo donde 0.1 + 0.2 !== 0.3— seria una
 * comparacion aproximada, y el arqueo podria fallar por un centimo fantasma que
 * nadie puede explicar. Con enteros esa clase entera de errores no existe.
 *
 * Aca vive TODA la aritmetica de dinero del proyecto. No hay mas.
 */

/** Colones enteros. El tipo no lo puede garantizar; `revisarEntero` si. */
export type Colones = number;

/** Una linea del carrito, antes de tener id. */
export interface LineaCobrable {
  /** Precio de lista del producto. */
  unitPrice: Colones;
  /** Los deltas de las variantes elegidas. Pueden ser negativos. */
  variantDeltas?: readonly Colones[];
  qty: number;
}

export interface TotalesDeOrden {
  subtotal: Colones;
  discountTotal: Colones;
  /** Siempre 0: el IVA ya viene dentro del precio (README 5.15). */
  taxTotal: Colones;
  total: Colones;
}

/**
 * Un monto que no es entero significa que algo corrupto llego hasta aca —un
 * precio mal migrado, un porcentaje sin redondear— y seguir de largo lo
 * escribiria en el libro de ventas para siempre. Cortar es lo barato.
 */
function revisarEntero(valor: number, que: string): void {
  if (!Number.isInteger(valor)) {
    throw new RangeError(`${que} tiene que ser un entero de colones, llego ${valor}`);
  }
}

/**
 * Lo que vale UNA unidad con sus variantes puestas.
 *
 * Existe con nombre propio porque es lo que se registra cuando un 2x1 regala
 * una unidad (README 5.16): lo que se descuenta no es el precio de lista, es lo
 * que esa unidad concreta costaba con todo lo que le agregaron.
 */
export function unitPriceWithVariants(linea: LineaCobrable): Colones {
  revisarEntero(linea.unitPrice, 'unit_price');
  const deltas = linea.variantDeltas ?? [];
  for (const d of deltas) revisarEntero(d, 'price_delta');

  const bruto = deltas.reduce((suma, d) => suma + d, linea.unitPrice);
  // Un delta negativo grande —una variante "sin nada" mal cargada— no puede
  // convertir una linea en un pago al cliente.
  return Math.max(0, bruto);
}

/** line_total = (precio_unitario + Σ deltas_de_variante) × cantidad */
export function lineTotal(linea: LineaCobrable): Colones {
  revisarEntero(linea.qty, 'qty');
  if (linea.qty < 0) throw new RangeError(`qty no puede ser negativa, llego ${linea.qty}`);
  return unitPriceWithVariants(linea) * linea.qty;
}

/** subtotal = Σ line_total */
export function subtotalOf(lineas: readonly LineaCobrable[]): Colones {
  return lineas.reduce((suma, l) => suma + lineTotal(l), 0);
}

/**
 * El UNICO lugar del proyecto donde aparece una fraccion: 10% de 1695 son
 * 169,5. Se redondea al colon mas cercano AL APLICARLO y se guarda ya
 * redondeado. El monto entero es el dato; el porcentaje es solo como lo
 * escribio el cajero.
 *
 * Nunca se guarda el porcentaje para recalcularlo despues: recalcular es como
 * dos consultas terminan discrepando (README 5.15).
 */
export function percentDiscountAmount(base: Colones, porcentaje: number): Colones {
  revisarEntero(base, 'la base del descuento');
  if (base < 0) throw new RangeError(`la base del descuento no puede ser negativa, llego ${base}`);
  if (!(porcentaje >= 0 && porcentaje <= 100)) {
    throw new RangeError(`un porcentaje va de 0 a 100, llego ${porcentaje}`);
  }
  return Math.round((base * porcentaje) / 100);
}

/**
 * Cuanto mas se puede descontar sin pasarse del subtotal.
 *
 * La usa la pantalla ANTES de dejar aplicar. `orderTotals` no recorta el
 * exceso: recortarlo dejaria `discount_total` distinto de la suma de las filas
 * de OrderDiscount, y esa igualdad es el invariante n.o 2 de la lista corta de
 * TESTING. Mejor que no se pueda aplicar a que se guarde una suma que miente.
 */
export function maxDiscountFor(subtotal: Colones, yaAplicado: Colones = 0): Colones {
  revisarEntero(subtotal, 'subtotal');
  revisarEntero(yaAplicado, 'el descuento ya aplicado');
  return Math.max(0, subtotal - yaAplicado);
}

/**
 * total = subtotal − discount_total, con tax_total en cero.
 *
 * `descuentos` son los `amount` de las filas de OrderDiscount, ya redondeados.
 * Se suman tal cual: esta funcion no interpreta porcentajes ni reglas de
 * promocion — eso ya paso.
 */
export function orderTotals(
  lineas: readonly LineaCobrable[],
  descuentos: readonly Colones[] = []
): TotalesDeOrden {
  const subtotal = subtotalOf(lineas);

  for (const d of descuentos) {
    revisarEntero(d, 'el monto de un descuento');
    if (d < 0) throw new RangeError(`un descuento no puede ser negativo, llego ${d}`);
  }
  const discountTotal = descuentos.reduce((suma, d) => suma + d, 0);

  if (discountTotal > subtotal) {
    // Se corta aca y no se recorta en silencio, por lo que dice maxDiscountFor.
    throw new RangeError(
      `los descuentos (${discountTotal}) superan el subtotal (${subtotal}); usa maxDiscountFor antes de aplicar`
    );
  }

  return { subtotal, discountTotal, taxTotal: 0, total: subtotal - discountTotal };
}

/** Σ de una lista de montos, con la misma revision de enteros. */
export function sumOfAmounts(montos: readonly Colones[]): Colones {
  for (const m of montos) revisarEntero(m, 'un monto');
  return montos.reduce((suma, m) => suma + m, 0);
}

/**
 * `Σ pagos == total`. Igualdad exacta, no aproximada — es todo el punto de
 * guardar el dinero como entero (README 5.11).
 *
 * Se comprueba en la transaccion LOCAL antes de encolar, no solo en el RPC:
 * una orden que el servidor va a rechazar por invariante se encola igual, se
 * reintenta para siempre y nunca llega. Es una venta cobrada que solo existe en
 * esa PC.
 */
export function paymentsBalance(pagos: readonly Colones[], total: Colones): boolean {
  revisarEntero(total, 'total');
  return sumOfAmounts(pagos) === total;
}

/**
 * UN MONTO, ESCRITO PARA UNA PERSONA.
 *
 * Vive aca y no en el kit porque el kit no sabe de dinero: `Cifra` recibe texto
 * ya formateado y solo se ocupa de que los digitos no bailen (DESIGN_RULES,
 * decision 1). Aca esta la unica definicion de como se ve un colon.
 *
 * `maximumFractionDigits: 0` porque no hay centimos: el dinero es un entero de
 * colones (README 5.15). Sin esa opcion, Intl escribe "₡9 900,00" e insinua una
 * precision que la base no tiene.
 *
 * El separador de miles que pone es-CR es un espacio duro, no un punto. Se deja
 * el que corresponde al pais en vez de escribirlo a mano: es lo que la gente de
 * Bagaces lee en cualquier otro lado.
 */
const FORMATO = new Intl.NumberFormat('es-CR', {
  style: 'currency',
  currency: 'CRC',
  maximumFractionDigits: 0
});

export function formatearColones(monto: Colones): string {
  revisarEntero(monto, 'el monto a mostrar');
  return FORMATO.format(monto);
}
