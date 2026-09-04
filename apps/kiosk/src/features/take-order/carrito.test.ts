import { describe, expect, it } from 'vitest';
import {
  agregar,
  aplicarDescuento,
  armarElCobro,
  baseDelDescuento,
  cambiarCantidad,
  cambiarNota,
  carritoVacio,
  clienteDeLaOrden,
  conLasPromos,
  esAutomatico,
  nombreDeLaPromo,
  descuentoDe2x1,
  esLaMismaLinea,
  lineasCon2x1,
  loQueFaltaPagar,
  montoDelDescuento,
  notaDeLaLinea,
  ponerCliente,
  ponerTipo,
  quitar,
  quitarDescuento,
  sePuedeCobrar,
  TIPOS_DEL_MOSTRADOR,
  totalDeLaLinea,
  totales
} from './carrito.js';
import type { Carrito, PagoConVuelto, VarianteElegida } from './carrito.js';
import type { Promotion } from '@agk/core';

/**
 * EL CARRITO (TESTING capa 3).
 *
 * Lo que se prueba aca decide cuanto se le cobra a alguien. Un error no se ve
 * como un error: se ve como un cobro equivocado, y se descubre al cuadrar la
 * caja de la noche.
 */

const CAFE = '01930000-1111-7000-8000-000000000001';
const CASADO = '01930000-1111-7000-8000-000000000002';

/** Ids predecibles para poder afirmar sobre ellos. */
function contador(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `01930000-2222-7000-8000-${String(n).padStart(12, '0')}`;
  };
}

const grande: VarianteElegida = {
  groupId: '01930000-3333-7000-8000-000000000001',
  variantId: '01930000-4444-7000-8000-000000000001',
  name: 'Grande',
  priceDelta: 500
};

const sinAzucar: VarianteElegida = {
  groupId: '01930000-3333-7000-8000-000000000002',
  variantId: '01930000-4444-7000-8000-000000000002',
  name: 'Sin azúcar',
  priceDelta: 0
};

const cafe = { productoId: CAFE, nombre: 'Café', precioUnitario: 1500 };
const casado = { productoId: CASADO, nombre: 'Casado', precioUnitario: 4500 };

const con = (...ops: ((c: Carrito) => Carrito)[]): Carrito =>
  ops.reduce<Carrito>((c, op) => op(c), carritoVacio());

describe('cuando dos lineas son una sola', () => {
  it('tocar el mismo producto dos veces da "2 x"', () => {
    const nuevo = contador();
    const carrito = agregar(agregar(carritoVacio(), cafe, nuevo), cafe, nuevo);

    expect(carrito.lineas).toHaveLength(1);
    expect(carrito.lineas[0]?.cantidad).toBe(2);
  });

  /**
   * Se preparan distinto, y en la cocina una linea es una cosa que alguien
   * hace. Juntarlas seria mandar "2 x Café" a preparar y equivocarse en uno.
   */
  it('el mismo producto con variantes distintas son dos lineas', () => {
    const nuevo = contador();
    const carrito = agregar(
      agregar(carritoVacio(), { ...cafe, variantes: [grande] }, nuevo),
      cafe,
      nuevo
    );

    expect(carrito.lineas).toHaveLength(2);
  });

  it('el mismo producto con notas distintas son dos lineas', () => {
    const nuevo = contador();
    const carrito = agregar(
      agregar(carritoVacio(), { ...cafe, notas: 'para llevar' }, nuevo),
      cafe,
      nuevo
    );

    expect(carrito.lineas).toHaveLength(2);
  });

  /** "sin sal" y "sin sal " son la misma indicacion para quien cocina. */
  it('un espacio de mas en la nota no parte la linea', () => {
    const nuevo = contador();
    const carrito = agregar(
      agregar(carritoVacio(), { ...cafe, notas: 'sin sal' }, nuevo),
      { ...cafe, notas: 'sin sal ' },
      nuevo
    );

    expect(carrito.lineas).toHaveLength(1);
    expect(carrito.lineas[0]?.cantidad).toBe(2);
  });

  it('las mismas variantes en otro orden siguen siendo la misma linea', () => {
    expect(
      esLaMismaLinea(
        { productoId: CAFE, variantes: [grande, sinAzucar] },
        { productoId: CAFE, variantes: [sinAzucar, grande] }
      )
    ).toBe(true);
  });
});

describe('las cantidades', () => {
  it('agregar de a varios suma de una vez', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 3 }, contador());
    expect(carrito.lineas[0]?.cantidad).toBe(3);
  });

  it('agregar cero no hace nada', () => {
    expect(agregar(carritoVacio(), { ...cafe, cantidad: 0 }).lineas).toEqual([]);
  });

  /**
   * Una linea de cero unidades no significa nada, y si llegara a la orden el
   * RPC la rechazaria —`qty` es `positive()`— con la venta ya cobrada.
   */
  it('bajar a cero saca la linea en vez de dejarla en cero', () => {
    const nuevo = contador();
    const carrito = agregar(carritoVacio(), cafe, nuevo);
    const id = carrito.lineas[0]?.id as string;

    expect(cambiarCantidad(carrito, id, 0).lineas).toEqual([]);
    expect(cambiarCantidad(carrito, id, -3).lineas).toEqual([]);
  });
});

describe('los totales', () => {
  it('una linea vale precio por cantidad', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 2 }, contador());
    expect(totales(carrito).total).toBe(3000);
  });

  it('las variantes se suman al precio de cada unidad', () => {
    const carrito = agregar(
      carritoVacio(),
      { ...cafe, variantes: [grande], cantidad: 2 },
      contador()
    );
    // (1500 + 500) x 2
    expect(totalDeLaLinea(carrito.lineas[0] as never)).toBe(4000);
  });

  it('un carrito vacio suma cero y no explota', () => {
    expect(totales(carritoVacio())).toEqual({
      subtotal: 0,
      discountTotal: 0,
      taxTotal: 0,
      total: 0
    });
  });
});

describe('los descuentos', () => {
  const nuevo = contador();
  const carrito = con(
    (c) => agregar(c, { ...cafe, cantidad: 2 }, nuevo),
    (c) => agregar(c, casado, nuevo)
  );

  it('un monto fijo se descuenta tal cual', () => {
    const r = aplicarDescuento(
      carrito,
      { kind: 'amount', value: 500, reason: 'cortesia' },
      contador()
    );

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 3000 + 4500 = 7500, menos 500
    expect(totales(r.carrito).total).toBe(7000);
  });

  /**
   * UN 10% DE UNA LINEA ES 10% DE ESA LINEA. Confundirlo con el subtotal
   * regala plata en una orden grande, y con una sola linea los dos numeros
   * coinciden — o sea que la prueba facil no lo encuentra.
   */
  it('un porcentaje de linea usa la linea como base, no el subtotal', () => {
    const lineaCafe = carrito.lineas[0]?.id as string;

    expect(baseDelDescuento(carrito, lineaCafe)).toBe(3000);
    expect(baseDelDescuento(carrito)).toBe(7500);

    expect(
      montoDelDescuento(carrito, {
        lineaId: lineaCafe,
        kind: 'percent',
        value: 10,
        reason: 'promo'
      })
    ).toBe(300);
  });

  /** 10% de 1695 son 169,5. Se redondea AL APLICARLO y se guarda entero. */
  it('un porcentaje con fraccion se redondea al colon', () => {
    const raro = agregar(carritoVacio(), { ...cafe, precioUnitario: 1695 }, contador());
    expect(
      montoDelDescuento(raro, { kind: 'percent', value: 10, reason: 'promo' })
    ).toBe(170);
  });

  it('no se puede descontar mas que el subtotal', () => {
    const r = aplicarDescuento(
      carrito,
      { kind: 'amount', value: 99_999, reason: 'ajuste' },
      contador()
    );
    expect(r).toEqual({ ok: false, motivo: 'Ese descuento deja la orden por debajo de cero.' });
  });

  it('dos descuentos que juntos se pasan tampoco', () => {
    const primero = aplicarDescuento(
      carrito,
      { kind: 'amount', value: 7000, reason: 'cortesia' },
      contador()
    );
    expect(primero.ok).toBe(true);
    if (!primero.ok) return;

    const segundo = aplicarDescuento(
      primero.carrito,
      { kind: 'amount', value: 1000, reason: 'cortesia' },
      contador()
    );
    expect(segundo.ok).toBe(false);
  });

  it('un 100% deja el total en cero, y eso es valido', () => {
    const r = aplicarDescuento(
      carrito,
      { kind: 'percent', value: 100, reason: 'cortesia' },
      contador()
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(totales(r.carrito).total).toBe(0);
  });

  it('un porcentaje fuera de rango se rechaza', () => {
    for (const value of [0, 101, -5]) {
      const r = aplicarDescuento(
        carrito,
        { kind: 'percent', value, reason: 'promo' },
        contador()
      );
      expect(r.ok).toBe(false);
    }
  });

  it('no se puede descontar sobre un carrito vacio', () => {
    const r = aplicarDescuento(
      carritoVacio(),
      { kind: 'amount', value: 100, reason: 'ajuste' },
      contador()
    );
    expect(r).toEqual({ ok: false, motivo: 'No hay nada en la orden para descontar.' });
  });

  /**
   * EL RASTRO NO LO ELIGE LA PANTALLA. `applied_by` lo escribe el proceso
   * principal con el empleado de la sesion: si el carrito lo cargara, un
   * descuento se podria firmar a nombre de otra persona (README 5.8).
   */
  it('el carrito no decide quien firma el descuento', () => {
    const r = aplicarDescuento(carrito, { kind: 'amount', value: 500, reason: 'cortesia' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.carrito.descuentos[0] ?? {})).not.toContain('appliedBy');
  });

  it('quitar un descuento devuelve el total', () => {
    const r = aplicarDescuento(
      carrito,
      { kind: 'amount', value: 500, reason: 'cortesia' },
      contador()
    );
    if (!r.ok) throw new Error(r.motivo);
    const sinEl = quitarDescuento(r.carrito, r.carrito.descuentos[0]?.id as string);
    expect(totales(sinEl).total).toBe(7500);
  });

  /**
   * SIN ESTO EL TOTAL PUEDE QUEDAR NEGATIVO: se saca la linea, el subtotal
   * baja y el descuento se queda apuntando a algo que ya no existe. Se ve
   * recien al cobrar.
   */
  it('sacar una linea se lleva sus descuentos', () => {
    const lineaCafe = carrito.lineas[0]?.id as string;
    const r = aplicarDescuento(
      carrito,
      { lineaId: lineaCafe, kind: 'percent', value: 50, reason: 'promo' },
      contador()
    );
    if (!r.ok) throw new Error(r.motivo);
    expect(r.carrito.descuentos).toHaveLength(1);

    const sinCafe = quitar(r.carrito, lineaCafe);
    expect(sinCafe.descuentos).toEqual([]);
    expect(totales(sinCafe).total).toBe(4500);
  });

  it('un descuento sobre una linea que ya no esta se rechaza', () => {
    const r = aplicarDescuento(
      carrito,
      {
        lineaId: '01930000-9999-7000-8000-000000000000',
        kind: 'amount',
        value: 100,
        reason: 'ajuste'
      },
      contador()
    );
    expect(r).toEqual({ ok: false, motivo: 'Esa línea ya no está en la orden.' });
  });
});

describe('cobrar', () => {
  const nuevo = contador();
  const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 2 }, nuevo);

  it('una orden sin lineas no se puede cobrar', () => {
    expect(sePuedeCobrar(carritoVacio())).toBe(false);
    expect(sePuedeCobrar(carrito)).toBe(true);
  });

  /** El pago dividido de la salida de F4: efectivo y SINPE. */
  it('lo que falta baja con cada pago y llega a cero exacto', () => {
    expect(loQueFaltaPagar(carrito, [])).toBe(3000);
    expect(loQueFaltaPagar(carrito, [1000])).toBe(2000);
    expect(loQueFaltaPagar(carrito, [1000, 2000])).toBe(0);
  });

  it('pagar de mas da negativo, que es distinto de estar saldado', () => {
    expect(loQueFaltaPagar(carrito, [5000])).toBe(-2000);
  });
});

describe('el 2x1', () => {
  const nuevo = contador();

  /**
   * DE CADA DOS SE COBRA UNA. El monto lo calcula el sistema: era la cuenta
   * que la persona tenia que hacer de cabeza arriba del mostrador, y por eso
   * la pantalla de descuentos no se podia usar.
   */
  it('con dos unidades se regala una', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 2 }, nuevo);
    const linea = carrito.lineas[0]?.id as string;

    expect(descuentoDe2x1(carrito, linea)).toEqual({
      lineaId: linea,
      kind: 'amount',
      value: 1500,
      reason: '2x1'
    });
  });

  /** Tres pagan dos: se regala UNA, no una y media. */
  it('con tres unidades se regala una sola', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 3 }, nuevo);
    const linea = carrito.lineas[0]?.id as string;
    expect(descuentoDe2x1(carrito, linea)?.value).toBe(1500);
  });

  it('con cuatro se regalan dos', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 4 }, nuevo);
    const linea = carrito.lineas[0]?.id as string;
    expect(descuentoDe2x1(carrito, linea)?.value).toBe(3000);
  });

  /**
   * Lo que se regala es lo que ESA unidad costaba, con sus variantes puestas:
   * si pidio dos grandes, lo que no se cobra es un grande (README 5.16).
   */
  it('lo que se regala trae las variantes puestas', () => {
    const carrito = agregar(
      carritoVacio(),
      { ...cafe, variantes: [grande], cantidad: 2 },
      nuevo
    );
    const linea = carrito.lineas[0]?.id as string;
    expect(descuentoDe2x1(carrito, linea)?.value).toBe(2000);
  });

  it('con una sola unidad no hay 2x1', () => {
    const carrito = agregar(carritoVacio(), cafe, nuevo);
    expect(descuentoDe2x1(carrito, carrito.lineas[0]?.id as string)).toBe(null);
  });

  it('sobre una linea que no esta tampoco', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 2 }, nuevo);
    expect(descuentoDe2x1(carrito, '01930000-9999-7000-8000-000000000000')).toBe(null);
  });

  it('aplicado, baja el total en el precio de una unidad', () => {
    const carrito = agregar(carritoVacio(), { ...cafe, cantidad: 2 }, nuevo);
    const que = descuentoDe2x1(carrito, carrito.lineas[0]?.id as string);
    if (que === null) throw new Error('deberia haber 2x1');

    const r = aplicarDescuento(carrito, que, contador());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(totales(r.carrito).total).toBe(1500);
  });

  it('las lineas con par son las unicas que lo ofrecen', () => {
    const carrito = con(
      (c) => agregar(c, { ...cafe, cantidad: 2 }, nuevo),
      (c) => agregar(c, casado, nuevo)
    );
    expect(lineasCon2x1(carrito).map((l) => l.nombre)).toEqual(['Café']);
  });
});

/* ==========================================================================
   EL COBRO MIENTRAS SE ARMA.
   ========================================================================== */

describe('armarElCobro', () => {
  const SIN_ANOTAR: PagoConVuelto[] = [];

  /**
   * EL CASO QUE ANTES NO SE PODIA COBRAR, y el que arranco todo esto: ₡5 000
   * por una cuenta de ₡4 950. Se aplican ₡4 950 —lo que de verdad queda en la
   * caja— y los ₡50 son vuelto, no un pago de mas.
   */
  it('el billete grande paga la cuenta y deja vuelto', () => {
    const r = armarElCobro(4950, SIN_ANOTAR, 'cash', 5000);
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(50);
    expect(r.pagos.map((p) => p.pago.amount)).toEqual([4950]);
    expect(r.parcial).toBe(false);
  });

  /**
   * SIN TOCAR NINGUN BOTON: el monto escrito ya cuenta. Es la razon de ser de
   * `armarElCobro` — antes hacia falta un "Recibir ₡2 000" que no decidia nada.
   */
  it('lo escrito cuenta sin anotarlo', () => {
    expect(armarElCobro(1700, SIN_ANOTAR, 'cash', 2000).falta).toBe(0);
    expect(armarElCobro(1700, SIN_ANOTAR, 'cash', 0).falta).toBe(1700);
    expect(armarElCobro(1700, SIN_ANOTAR, 'cash', 0).enCurso).toBe(null);
  });

  /** El efectivo que no alcanza NO cuadra: hace falta un segundo metodo. */
  it('el efectivo corto deja el resto pendiente', () => {
    const r = armarElCobro(1700, SIN_ANOTAR, 'cash', 1000);
    expect(r.falta).toBe(700);
    expect(r.parcial).toBe(true);
    expect(r.vueltoTotal).toBe(0);
  });

  /**
   * SINPE Y TARJETA CUADRAN SOLOS. El monto no lo elige la pantalla: lo manda
   * el cliente o lo pasa el datafono, siempre exacto. Por eso no hay campo, no
   * hay pago de mas, y no puede haber vuelto.
   */
  it('sinpe y tarjeta cubren el faltante exacto, sin teclear nada', () => {
    for (const metodo of ['sinpe', 'card'] as const) {
      const r = armarElCobro(1700, SIN_ANOTAR, metodo, 0);
      expect(r.falta).toBe(0);
      expect(r.vueltoTotal).toBe(0);
      expect(r.pagos.map((p) => p.pago.amount)).toEqual([1700]);
      expect(r.pagos[0]?.pago.method).toBe(metodo);
    }
  });

  it('el comprobante viaja con el pago, y solo si lo escribieron', () => {
    expect(armarElCobro(1700, SIN_ANOTAR, 'sinpe', 0, ' 8899 ').pagos[0]?.pago.referenceNumber)
      .toBe('8899');
    expect(armarElCobro(1700, SIN_ANOTAR, 'sinpe', 0, '   ').pagos[0]?.pago).not.toHaveProperty(
      'referenceNumber'
    );
  });

  /** El pago dividido de verdad: mil en efectivo y el resto por SINPE. */
  it('lo anotado se descuenta antes de cobrar el resto', () => {
    const mil: PagoConVuelto = { pago: { method: 'cash', amount: 1000 }, recibido: 1000 };
    const r = armarElCobro(1700, [mil], 'sinpe', 0);
    expect(r.faltaAntes).toBe(700);
    expect(r.falta).toBe(0);
    expect(r.pagos.map((p) => p.pago.amount)).toEqual([1000, 700]);
  });

  /** Cubierto por lo anotado, no se arma ningun pago mas. */
  it('con la cuenta ya saldada no nace otro pago', () => {
    const todo: PagoConVuelto = { pago: { method: 'cash', amount: 1700 }, recibido: 1700 };
    const r = armarElCobro(1700, [todo], 'sinpe', 0);
    expect(r.faltaAntes).toBe(0);
    expect(r.enCurso).toBe(null);
    expect(r.falta).toBe(0);
  });

  /** La cortesia del 100%: cuadra en cero y no arma pago (lo pone la pantalla). */
  it('el total en cero cuadra sin pago en curso', () => {
    const r = armarElCobro(0, SIN_ANOTAR, 'cash', 5000);
    expect(r.falta).toBe(0);
    expect(r.enCurso).toBe(null);
    expect(r.pagos).toEqual([]);
  });

  /**
   * EL CASO QUE NO SE PODIA COBRAR EN NINGUN ORDEN: "pasame ₡5 000 en tarjeta
   * y el resto en efectivo".
   *
   * El pago en curso de tarjeta y SINPE era el faltante ENTERO sin excepcion,
   * asi que el dividido solo funcionaba empezando por efectivo. La mitad de las
   * veces el cliente lo dice al reves.
   */
  it('tarjeta y sinpe aceptan un monto parcial', () => {
    for (const metodo of ['sinpe', 'card'] as const) {
      const r = armarElCobro(14350, SIN_ANOTAR, metodo, 5000);
      expect(r.pagos.map((p) => p.pago.amount)).toEqual([5000]);
      expect(r.falta).toBe(9350);
      expect(r.parcial).toBe(true);
      /* Y SIN VUELTO: el datafono cobra lo que se le teclea. Un `recibido`
         mayor que lo aplicado inventaria un vuelto que nadie da. */
      expect(r.vueltoTotal).toBe(0);
    }
  });

  /** El dividido completo, empezando por tarjeta. */
  it('lo anotado en tarjeta se descuenta del efectivo que sigue', () => {
    const enTarjeta: PagoConVuelto = { pago: { method: 'card', amount: 5000 }, recibido: 5000 };
    const r = armarElCobro(14350, [enTarjeta], 'cash', 10000);
    expect(r.faltaAntes).toBe(9350);
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(650);
    expect(r.pagos.map((p) => p.pago.amount)).toEqual([5000, 9350]);
  });

  /**
   * NI EN TARJETA SE PUEDE COBRAR DE MAS. Un monto mayor al faltante se recorta:
   * `Σ pagos == total` es exacto, y un pago que se pasa descuadraria el arqueo
   * sin dejar rastro de por que.
   */
  it('un monto mayor al faltante se recorta al faltante', () => {
    const r = armarElCobro(1700, SIN_ANOTAR, 'card', 5000);
    expect(r.pagos.map((p) => p.pago.amount)).toEqual([1700]);
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(0);
  });

  /**
   * LOS TRES METODOS EN UNA SOLA CUENTA.
   *
   * `anotados` es una lista y siempre aguanto N pagos; lo que faltaba era poder
   * ARMARLA, y eso lo arreglo el monto parcial en tarjeta y SINPE. Este test
   * fija que el reparto de tres cierra exacto, que es la unica forma de que la
   * orden se pueda escribir (`Σ pagos == total`, README 5.15).
   */
  it('efectivo, tarjeta y sinpe reparten una misma cuenta', () => {
    const enEfectivo: PagoConVuelto = { pago: { method: 'cash', amount: 5000 }, recibido: 5000 };
    const enTarjeta: PagoConVuelto = { pago: { method: 'card', amount: 3000 }, recibido: 3000 };

    // El tercero cubre lo que queda sin teclear nada: 13 050 − 5 000 − 3 000.
    const r = armarElCobro(13050, [enEfectivo, enTarjeta], 'sinpe', 0);

    expect(r.faltaAntes).toBe(5050);
    expect(r.falta).toBe(0);
    expect(r.parcial).toBe(false);
    expect(r.pagos.map((p) => [p.pago.method, p.pago.amount])).toEqual([
      ['cash', 5000],
      ['card', 3000],
      ['sinpe', 5050]
    ]);
    expect(r.pagos.reduce((s, p) => s + p.pago.amount, 0)).toBe(13050);
  });

  /**
   * Y CON VUELTO EN EL TERCERO. El vuelto sale del efectivo aunque el efectivo
   * llegue al final: sumarlo mal aca es un cajon que no cuadra de noche.
   */
  it('el reparto de tres con el efectivo al final deja su vuelto', () => {
    const enTarjeta: PagoConVuelto = { pago: { method: 'card', amount: 3000 }, recibido: 3000 };
    const porSinpe: PagoConVuelto = { pago: { method: 'sinpe', amount: 2000 }, recibido: 2000 };
    const r = armarElCobro(13050, [enTarjeta, porSinpe], 'cash', 10000);

    expect(r.faltaAntes).toBe(8050);
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(1950);
    expect(r.pagos.map((p) => p.pago.amount)).toEqual([3000, 2000, 8050]);
  });

  /** Nunca se aplica de mas: `Σ pagos == total` es exacto (README 5.15). */
  it('ningun billete hace que se cobre de mas', () => {
    for (const billete of [1000, 2000, 5000, 10000, 20000]) {
      const r = armarElCobro(1700, SIN_ANOTAR, 'cash', billete);
      expect(r.pagos.reduce((s, p) => s + p.pago.amount, 0)).toBeLessThanOrEqual(1700);
      expect(r.falta).toBeGreaterThanOrEqual(0);
    }
  });
});

/* ==========================================================================
   EL NOMBRE DEL CLIENTE.
   ========================================================================== */

describe('el nombre del cliente', () => {
  it('se guarda tal como se escribe, con el espacio del medio', () => {
    const c = ponerCliente(carritoVacio(), 'Ana ');
    expect(c.cliente).toBe('Ana ');
    expect(ponerCliente(c, 'Ana P').cliente).toBe('Ana P');
  });

  /** Vacio no es "" en la orden: es que no hay nombre. */
  it('vacio o en blanco es no tener nombre', () => {
    expect(clienteDeLaOrden(carritoVacio())).toBe(undefined);
    expect(clienteDeLaOrden(ponerCliente(carritoVacio(), '   '))).toBe(undefined);
    expect(ponerCliente(ponerCliente(carritoVacio(), 'Ana'), '')).not.toHaveProperty('cliente');
  });

  it('se recorta recien al armar la orden', () => {
    expect(clienteDeLaOrden(ponerCliente(carritoVacio(), '  Marcela  '))).toBe('Marcela');
  });

  /** Poner el nombre no toca lo pedido, y agregar no borra el nombre. */
  it('convive con las lineas', () => {
    const cafe = {
      productoId: CAFE,
      nombre: 'Café',
      precioUnitario: 1000
    };
    const conNombre = ponerCliente(agregar(carritoVacio(), cafe, contador()), 'Ana');
    expect(conNombre.lineas).toHaveLength(1);
    const conDos = agregar(conNombre, { ...cafe, productoId: CASADO, nombre: 'Casado' }, contador());
    expect(conDos.cliente).toBe('Ana');
    expect(quitar(conDos, conDos.lineas[0]?.id as string).cliente).toBe('Ana');
  });
});

/* ==========================================================================
   LA NOTA PARA LA COCINA.
   ========================================================================== */

describe('la nota de una linea', () => {
  const cafe = { productoId: CAFE, nombre: 'Café', precioUnitario: 1000 };
  /** Un carrito con una linea, y el generador con el que se le agregan mas. */
  const conUna = (): { carrito: Carrito; id: string; nuevo: () => string } => {
    const nuevo = contador();
    const carrito = agregar(carritoVacio(), cafe, nuevo);
    return { carrito, id: carrito.lineas[0]?.id as string, nuevo };
  };

  it('se escribe y se borra', () => {
    const { carrito, id } = conUna();
    const conNota = cambiarNota(carrito, id, 'sin azúcar');
    expect(conNota.lineas[0]?.notas).toBe('sin azúcar');
    expect(cambiarNota(conNota, id, '').lineas[0]).not.toHaveProperty('notas');
  });

  /** El espacio del medio tiene que sobrevivir cada tecla; el de las puntas no. */
  it('se recorta recien al armar la orden', () => {
    const { carrito, id } = conUna();
    const linea = cambiarNota(carrito, id, '  sin sal  ').lineas[0];
    if (linea === undefined) throw new Error('deberia haber una linea');
    expect(linea.notas).toBe('  sin sal  ');
    expect(notaDeLaLinea(linea)).toBe('sin sal');
    expect(notaDeLaLinea({ ...linea, notas: '   ' })).toBe(undefined);
  });

  it('no toca las otras lineas ni el total', () => {
    const { carrito, id, nuevo } = conUna();
    const dos = agregar(carrito, { ...cafe, productoId: CASADO, nombre: 'Casado' }, nuevo);
    const conNota = cambiarNota(dos, id, 'sin azúcar');
    expect(conNota.lineas[1]).toEqual(dos.lineas[1]);
    expect(totales(conNota).total).toBe(totales(dos).total);
  });

  /**
   * DOS LINEAS QUE QUEDAN IGUALES NO SE JUNTAN. `agregar` si las junta —tocar
   * dos veces significa "dos"— pero aca juntarlas moveria la linea que se esta
   * escribiendo debajo del cursor.
   */
  it('editarla hasta dejarla igual que otra no reune las lineas', () => {
    const { carrito, id, nuevo } = conUna();
    const dos = agregar(cambiarNota(carrito, id, 'sin sal'), cafe, nuevo);
    expect(dos.lineas).toHaveLength(2);

    const iguales = cambiarNota(dos, dos.lineas[1]?.id as string, 'sin sal');
    expect(iguales.lineas).toHaveLength(2);
  });

  /** Una nota distinta SI abre una linea nueva al agregar: se cocinan distinto. */
  it('con notas distintas son dos lineas', () => {
    const { carrito, id, nuevo } = conUna();
    const conNota = cambiarNota(carrito, id, 'sin sal');
    expect(agregar(conNota, { ...cafe, notas: 'con hielo' }, nuevo).lineas).toHaveLength(2);
  });
});

/* ==========================================================================
   COMO SE LLEVA LA ORDEN.
   ========================================================================== */

describe('para comer aqui o para llevar', () => {
  it('arranca en comer aqui y se cambia', () => {
    expect(carritoVacio().tipo).toBe('dine_in');
    expect(ponerTipo(carritoVacio(), 'pickup').tipo).toBe('pickup');
  });

  it('cambiarlo no toca lo pedido', () => {
    const nuevo = contador();
    const c = agregar(carritoVacio(), { productoId: CAFE, nombre: 'Café', precioUnitario: 1000 }, nuevo);
    expect(ponerTipo(c, 'pickup').lineas).toEqual(c.lineas);
  });

  /**
   * `delivery` NO se ofrece en el mostrador: no es algo que alguien elige en la
   * caja, es un canal. Que el schema lo acepte y la pantalla no lo muestre es
   * la diferencia, y esta prueba la deja escrita.
   */
  it('el mostrador ofrece dos, y ninguno es delivery', () => {
    expect(TIPOS_DEL_MOSTRADOR.map((t) => t.valor)).toEqual(['dine_in', 'pickup']);
  });
});

describe('las promociones automaticas', () => {
  const DOS_X_UNO: Promotion = {
    id: 'promo-2x1',
    name: '2x1 en café',
    active: true,
    priority: 1,
    stackable: true,
    rule: { kind: 'buy_x_get_y', productIds: [CAFE], buyQty: 2, freeQty: 1 }
  };

  const AHORA = new Date('2026-09-01T21:00:00.000Z');
  const CATEGORIA = () => 'cat-1';

  /** Ids predecibles: lo que se prueba acá es cuáles se conservan. */
  const idsSeguidos = (): (() => string) => {
    let n = 0;
    return () => {
      n += 1;
      return `01930000-5555-7000-8000-${String(n).padStart(12, '0')}`;
    };
  };

  /** Dos cafés en una línea: el par que el 2x1 necesita. */
  const dosCafes = (): Carrito => {
    const nuevo = contador();
    return agregar(agregar(carritoVacio(), cafe, nuevo), cafe, nuevo);
  };

  it('un 2x1 configurado descuenta solo, sin que nadie lo toque', () => {
    const carrito = dosCafes();
    const con = conLasPromos(carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());

    expect(con.descuentos).toHaveLength(1);
    expect(con.descuentos[0]?.amount).toBe(1500);
    expect(con.descuentos[0]?.promotionId).toBe('promo-2x1');
    expect(totales(con).total).toBe(1500);
  });

  it('sin promos vigentes no queda ningun descuento automatico', () => {
    const carrito = dosCafes();
    const apagada: Promotion = { ...DOS_X_UNO, active: false };
    expect(conLasPromos(carrito, [apagada], CATEGORIA, AHORA).descuentos).toEqual([]);
  });

  /**
   * SE VUELVE A EVALUAR DESDE CERO. Sumar sobre lo anterior es como un 2x1
   * termina aplicado dos veces cuando alguien agrega y saca una unidad.
   */
  it('reevaluar dos veces no acumula descuentos', () => {
    const carrito = dosCafes();
    const una = conLasPromos(carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());
    const otra = conLasPromos(una, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());

    expect(otra.descuentos).toHaveLength(1);
    expect(totales(otra).total).toBe(1500);
  });

  /**
   * EL ID SE CONSERVA. Es la clave de idempotencia de la fila de
   * `order_discounts` (README 5.17): si cambiara en cada toque, un reintento de
   * la cola escribiria un descuento nuevo en vez de reconocer el que ya subio.
   */
  it('el id del descuento automatico no cambia mientras la promo siga aplicando', () => {
    const carrito = dosCafes();
    const una = conLasPromos(carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());
    const otra = conLasPromos(una, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());

    expect(otra.descuentos[0]?.id).toBe(una.descuentos[0]?.id);
  });

  it('si la promo deja de aplicar, su descuento se va', () => {
    const carrito = dosCafes();
    const con = conLasPromos(carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());
    const conUnaSola = cambiarCantidad(con, con.lineas[0]?.id ?? '', 1);
    const despues = conLasPromos(conUnaSola, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());

    expect(despues.descuentos).toEqual([]);
  });

  /** Manual y automatico conviven: el motor propone, el cajero suma encima. */
  it('un descuento a mano sobrevive a la reevaluacion', () => {
    const carrito = dosCafes();
    const conMano = aplicarDescuento(carrito, {
      kind: 'amount',
      value: 200,
      reason: 'cortesia'
    });
    if (!conMano.ok) throw new Error('el descuento a mano no entró');

    const con = conLasPromos(conMano.carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());
    expect(con.descuentos.filter((d) => d.promotionId === undefined)).toHaveLength(1);
    expect(con.descuentos.filter((d) => d.promotionId !== undefined)).toHaveLength(1);
  });

  /**
   * LO QUE LAS PROMOS PUEDEN OCUPAR ES LO QUE SOBRA.
   *
   * El motor recorta al subtotal, pero no ve los descuentos manuales. Sin el
   * segundo recorte, una cortesía del 100% más un 2x1 le pediría a
   * `orderTotals` un descuento mayor que el subtotal — y `orderTotals` corta
   * con una excepción, o sea que la pantalla de cobro se caería con la orden ya
   * armada.
   */
  it('una cortesia del 100% deja a la promo sin lugar, y no revienta', () => {
    const carrito = dosCafes();
    const cortesia = aplicarDescuento(carrito, {
      kind: 'percent',
      value: 100,
      reason: 'cortesia'
    });
    if (!cortesia.ok) throw new Error('la cortesía no entró');

    const con = conLasPromos(cortesia.carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());

    expect(() => totales(con)).not.toThrow();
    expect(totales(con).total).toBe(0);
    expect(totales(con).discountTotal).toBe(3000);
  });

  it('el nombre de la promo es lo que se muestra, no el motivo', () => {
    const carrito = dosCafes();
    const con = conLasPromos(carrito, [DOS_X_UNO], CATEGORIA, AHORA, idsSeguidos());
    const d = con.descuentos[0];
    if (d === undefined) throw new Error('no hubo descuento');

    expect(nombreDeLaPromo(d, [DOS_X_UNO])).toBe('2x1 en café');
    expect(esAutomatico(d)).toBe(true);
  });

  it('un descuento a mano no tiene nombre de promo', () => {
    const carrito = agregar(carritoVacio(), cafe, contador());
    const conMano = aplicarDescuento(carrito, { kind: 'amount', value: 100, reason: 'ajuste' });
    if (!conMano.ok) throw new Error('el descuento a mano no entró');
    const d = conMano.carrito.descuentos[0];
    if (d === undefined) throw new Error('no hubo descuento');

    expect(nombreDeLaPromo(d, [DOS_X_UNO])).toBeUndefined();
    expect(esAutomatico(d)).toBe(false);
  });
});
