import { describe, expect, it } from 'vitest';
import {
  agregar,
  aplicarDescuento,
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
  notaDeLaOrden,
  ponerCliente,
  ponerNotaDeLaOrden,
  ponerTipo,
  quitar,
  quitarDescuento,
  repartirElCobro,
  sePuedeCobrar,
  seEscribeElNombre,
  TIPOS_DEL_MOSTRADOR,
  totalDeLaLinea,
  totales,
  vaciarLaOrden
} from './carrito.js';
import type { Carrito, ParteDelCobro, VarianteElegida } from './carrito.js';
import type { PaymentMethod, Promotion } from '@agk/core';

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

describe('repartirElCobro', () => {
  const solo = (metodo: PaymentMethod, entregado = 0): ParteDelCobro[] => [{ metodo, entregado }];
  const montos = (r: { partes: readonly { aplicado: number }[] }): number[] =>
    r.partes.map((p) => p.aplicado);

  /**
   * EL CASO QUE ARRANCO TODO ESTO: ₡5 000 por una cuenta de ₡4 950. Se aplican
   * ₡4 950 —lo que de verdad queda en la caja— y los ₡50 son vuelto, no un pago
   * de mas.
   */
  it('el billete grande paga la cuenta y deja vuelto', () => {
    const r = repartirElCobro(4950, solo('cash', 5000));
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(50);
    expect(r.pagos).toEqual([{ method: 'cash', amount: 4950 }]);
  });

  /**
   * SIN TECLEAR NADA, CUADRA. Es el cobro que mas se repite en el dia —paga
   * justo, o paga todo con tarjeta— y no puede costar ni un toque.
   *
   * Es tambien el cambio de comportamiento respecto de `armarElCobro`, donde
   * el efectivo vacio dejaba el faltante entero y el boton apagado: ahi tenia
   * sentido porque habia botones de billetes al lado, y ya no hay.
   */
  it('sin monto escrito, cualquier metodo cubre todo lo que falta', () => {
    for (const metodo of ['cash', 'card', 'sinpe'] as const) {
      const r = repartirElCobro(1700, solo(metodo));
      expect(r.falta).toBe(0);
      expect(r.vueltoTotal).toBe(0);
      expect(r.pagos).toEqual([{ method: metodo, amount: 1700 }]);
      expect(r.partes[0]?.porElResto).toBe(true);
    }
  });

  it('un solo metodo con monto corto deja el resto sin cubrir', () => {
    const r = repartirElCobro(1700, solo('cash', 1000));
    expect(r.falta).toBe(700);
    expect(r.vueltoTotal).toBe(0);
    expect(montos(r)).toEqual([1000]);
  });

  it('lo escrito en un metodo y el resto en el otro', () => {
    const r = repartirElCobro(2000, [
      { metodo: 'cash', entregado: 1000 },
      { metodo: 'card', entregado: 0 }
    ]);
    expect(r.falta).toBe(0);
    expect(montos(r)).toEqual([1000, 1000]);
    expect(r.partes[1]?.porElResto).toBe(true);
  });

  /**
   * EL RESTO NO DEPENDE DEL ORDEN EN QUE SE ESCRIBAN.
   *
   * "₡1 000 en tarjeta y el resto en efectivo" y "el resto en efectivo y
   * ₡1 000 en tarjeta" son la misma frase dicha al reves, y quien cobra la
   * dice como se la dijeron. Por eso el reparto es de dos pasadas: primero los
   * montos escritos, y recien despues el que se lleva lo que quedo.
   */
  it('da igual cual de los dos trae el monto escrito', () => {
    const a = repartirElCobro(2000, [
      { metodo: 'cash', entregado: 0 },
      { metodo: 'card', entregado: 1000 }
    ]);
    expect(a.falta).toBe(0);
    expect(montos(a)).toEqual([1000, 1000]);
    expect(a.partes[0]?.porElResto).toBe(true);
  });

  /**
   * EL EFECTIVO SE APLICA AL FINAL, Y ES LA REGLA QUE MAS IMPORTA.
   *
   * ₡1 000 en tarjeta sobre una cuenta de ₡3 000, pagando el resto con un
   * billete de ₡5 000. La tarjeta se lleva sus ₡1 000 exactos, al efectivo le
   * quedan ₡2 000 por cubrir, y el vuelto son ₡3 000.
   *
   * Aplicando el efectivo primero —que es el orden en que estan escritos— se
   * habria comido la cuenta entera y la tarjeta quedaria en cero: un cobro que
   * cuadra en el total y miente sobre como se pago, o sea el arqueo de la
   * noche descuadrado sin que nadie pueda explicarlo.
   */
  it('el billete de efectivo no le come el monto a la tarjeta', () => {
    const r = repartirElCobro(3000, [
      { metodo: 'cash', entregado: 5000 },
      { metodo: 'card', entregado: 1000 }
    ]);
    expect(montos(r)).toEqual([2000, 1000]);
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(3000);
  });

  it('efectivo, tarjeta y sinpe reparten una misma cuenta', () => {
    const r = repartirElCobro(13050, [
      { metodo: 'card', entregado: 3000 },
      { metodo: 'sinpe', entregado: 2000 },
      { metodo: 'cash', entregado: 10000 }
    ]);
    expect(montos(r)).toEqual([3000, 2000, 8050]);
    expect(r.falta).toBe(0);
    expect(r.vueltoTotal).toBe(1950);
  });

  /** En tarjeta y SINPE lo entregado ES lo aplicado: no hay vuelto que dar. */
  it('tarjeta y sinpe no producen vuelto ni cobran de mas', () => {
    for (const metodo of ['card', 'sinpe'] as const) {
      const r = repartirElCobro(1700, solo(metodo, 5000));
      expect(r.pagos).toEqual([{ method: metodo, amount: 1700 }]);
      expect(r.vueltoTotal).toBe(0);
      expect(r.falta).toBe(0);
    }
  });

  /** Nunca se aplica de mas: `Σ pagos == total` es exacto (README 5.15). */
  it('ningun billete hace que se cobre de mas', () => {
    for (const billete of [1000, 2000, 5000, 10000, 20000]) {
      const r = repartirElCobro(1700, solo('cash', billete));
      expect(r.pagos.reduce((s, p) => s + p.amount, 0)).toBeLessThanOrEqual(1700);
      expect(r.falta).toBeGreaterThanOrEqual(0);
    }
  });

  /**
   * UN METODO QUE NO COBRA NADA NO SE ESCRIBE.
   *
   * Elegir tres y repartir entre dos deja el tercero en cero. En la pantalla
   * su renglon lo dice —₡0— para que se vea el error, pero en la orden un pago
   * de cero es ruido: no entro plata por ahi.
   */
  it('los metodos que quedan en cero no viajan a la orden', () => {
    const r = repartirElCobro(2000, [
      { metodo: 'cash', entregado: 2000 },
      { metodo: 'card', entregado: 0 },
      { metodo: 'sinpe', entregado: 0 }
    ]);
    expect(montos(r)).toEqual([2000, 0, 0]);
    expect(r.pagos).toEqual([{ method: 'cash', amount: 2000 }]);
    expect(r.falta).toBe(0);
  });

  /**
   * UNA CORTESIA DEL 100% NO REPARTE NADA. El pago de cero que el schema
   * necesita lo pone la pantalla: es una decision de que se escribe, no de
   * como se reparte.
   */
  it('el total en cero cuadra sin ningun pago', () => {
    const r = repartirElCobro(0, solo('cash'));
    expect(r.falta).toBe(0);
    expect(r.pagos).toEqual([]);
    expect(r.vueltoTotal).toBe(0);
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
   CUANDO EL CAMPO DEL NOMBRE ESTA ABIERTO.

   Esta condicion vivia adentro del JSX y se rompio sin que nadie lo viera: la
   primera letra cerraba el campo encima de quien estaba escribiendo, y para
   poner un nombre entero habia que abrir el lapiz una vez por letra. Aca esta
   sacada afuera para que se pueda romper con un `expect`.
   ========================================================================== */

describe('el campo del nombre', () => {
  const cafe = { productoId: CAFE, nombre: 'Café', precioUnitario: 1000 };
  const conUnaLinea = (): Carrito => agregar(carritoVacio(), cafe, contador());
  /* Los dos valores del parametro, con el nombre que tienen en la pantalla. */
  const ABIERTO = false;
  const CERRADO = true;

  it('sin lineas no se dibuja: no hay orden que nombrar', () => {
    expect(seEscribeElNombre(carritoVacio(), ABIERTO)).toBe(false);
    expect(seEscribeElNombre(carritoVacio(), CERRADO)).toBe(false);
  });

  it('con lineas y sin nombre se abre solo, o no habria por donde empezar', () => {
    expect(seEscribeElNombre(conUnaLinea(), ABIERTO)).toBe(true);
  });

  /**
   * EL BUG, EN UN `expect`.
   *
   * Tipear no cambia el estado del campo: la primera letra llega con el mismo
   * ABIERTO que la ultima. Si esta regla volviera a cerrarse en cuanto hay un
   * nombre, "wade" se quedaria en "w" — que es exactamente lo que pasaba.
   */
  it('escribir NO lo cierra, ni con la primera letra ni con el nombre entero', () => {
    expect(seEscribeElNombre(ponerCliente(conUnaLinea(), 'w'), ABIERTO)).toBe(true);
    expect(seEscribeElNombre(ponerCliente(conUnaLinea(), 'wa'), ABIERTO)).toBe(true);
    expect(seEscribeElNombre(ponerCliente(conUnaLinea(), 'wade'), ABIERTO)).toBe(true);
  });

  it('al cerrarlo el nombre sube a la cabecera', () => {
    expect(seEscribeElNombre(ponerCliente(conUnaLinea(), 'wade'), CERRADO)).toBe(false);
  });

  it('el lapiz lo vuelve a abrir sobre un nombre ya puesto', () => {
    expect(seEscribeElNombre(ponerCliente(conUnaLinea(), 'wade'), ABIERTO)).toBe(true);
  });

  /**
   * EL MISMO BUG, POR LA OTRA PUERTA.
   *
   * El arreglo anterior saco la bandera de "estoy escribiendo" y puso "ya lo
   * cerre", que ninguna tecla toca. Pero quedo una segunda condicion —"y
   * ademas se abre si todavia no hay nombre"— y esa SI la mueve una tecla.
   *
   * El camino: nombre puesto, lapiz, borrarlo entero, salir del campo. Ahi
   * `cerrado` es verdadero y el campo sigue abierto por no haber nombre. La
   * primera letra pone un nombre, la excepcion deja de aplicar, y el campo se
   * desmonta encima de quien esta tecleando. "Marcela" otra vez en "M".
   *
   * Escribir no puede cerrar el campo. Con `cerrado` en cualquiera de sus dos
   * valores, agregar letras no cambia la respuesta.
   */
  it('escribir tampoco lo cierra despues de haberlo cerrado vacio', () => {
    const vacio = ponerCliente(ponerCliente(conUnaLinea(), 'wade'), '');
    for (const cerrado of [ABIERTO, CERRADO]) {
      const antes = seEscribeElNombre(vacio, cerrado);
      expect(seEscribeElNombre(ponerCliente(vacio, 'M'), cerrado), `cerrado=${String(cerrado)}`).toBe(
        antes
      );
      expect(
        seEscribeElNombre(ponerCliente(vacio, 'Marcela'), cerrado),
        `cerrado=${String(cerrado)}`
      ).toBe(antes);
    }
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

/* ==========================================================================
   VACIAR LA ORDEN.
   ========================================================================== */

describe('vaciar la orden', () => {
  const conTodo = (): Carrito => {
    const nuevo = contador();
    const uno = agregar(carritoVacio('pickup'), { ...cafe, cantidad: 2 }, nuevo);
    const dos = agregar(uno, { productoId: 'p-2', nombre: 'Batido', precioUnitario: 2500 }, nuevo);
    const conNombre = ponerCliente(dos, 'Marcela');
    const r = aplicarDescuento(conNombre, { kind: 'percent', value: 10, reason: 'promo' }, nuevo);
    if (!r.ok) throw new Error('el descuento deberia entrar');
    return r.carrito;
  };

  it('se van las lineas, los descuentos y el nombre', () => {
    const vacia = vaciarLaOrden(conTodo());
    expect(vacia.lineas).toEqual([]);
    expect(vacia.descuentos).toEqual([]);
    expect(clienteDeLaOrden(vacia)).toBe(undefined);
    expect(vacia).not.toHaveProperty('cliente');
  });

  /**
   * PARA LLEVAR SE QUEDA, y es la unica cosa que se queda.
   *
   * Es de la persona que esta enfrente y no de lo que pidio: quien vacia
   * porque se equivoco de producto sigue teniendo al mismo cliente delante.
   * Volver a elegir "para llevar" seria cobrarle el error a quien no lo hizo.
   */
  it('el tipo se queda como estaba', () => {
    expect(vaciarLaOrden(conTodo()).tipo).toBe('pickup');
    expect(vaciarLaOrden(carritoVacio('dine_in')).tipo).toBe('dine_in');
  });

  /** Vaciar lo vacio no es un error: es lo mismo que ya habia. */
  it('sobre una orden vacia no hace nada', () => {
    expect(vaciarLaOrden(carritoVacio())).toEqual(carritoVacio());
  });

  it('no toca el carrito que recibe', () => {
    const antes = conTodo();
    vaciarLaOrden(antes);
    expect(antes.lineas).toHaveLength(2);
    expect(clienteDeLaOrden(antes)).toBe('Marcela');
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

/* ==========================================================================
   LA NOTA DE TODA LA ORDEN.

   Es la hermana de la nota de linea y NO es la misma cosa. "sin azucar"
   pertenece a un cafe y se imprime debajo de ese cafe; "sin cebolla en nada"
   pertenece al pedido entero. Antes solo existia la primera, asi que la
   segunda terminaba escrita adentro de una linea cualquiera —y en la cocina se
   lee como si fuera solo de ese plato.
   ========================================================================== */

describe('la nota de toda la orden', () => {
  const cafe = { productoId: CAFE, nombre: 'Café', precioUnitario: 1000 };
  const conUna = (): Carrito => agregar(carritoVacio(), cafe, contador());

  it('se escribe y se quita', () => {
    const c = ponerNotaDeLaOrden(conUna(), 'para las 3pm');
    expect(c.nota).toBe('para las 3pm');
    expect(ponerNotaDeLaOrden(c, '')).not.toHaveProperty('nota');
  });

  /** El espacio del medio tiene que sobrevivir cada tecla; el de las puntas no. */
  it('se recorta recien al armar la orden', () => {
    const c = ponerNotaDeLaOrden(conUna(), '  sin cebolla en nada  ');
    expect(c.nota).toBe('  sin cebolla en nada  ');
    expect(notaDeLaOrden(c)).toBe('sin cebolla en nada');
  });

  it('en blanco es no tener nota', () => {
    expect(notaDeLaOrden(carritoVacio())).toBe(undefined);
    expect(notaDeLaOrden(ponerNotaDeLaOrden(conUna(), '   '))).toBe(undefined);
  });

  /**
   * NO ES LA NOTA DE LA LINEA. Las dos viajan a la vez y por caminos
   * distintos: esta a `orders.notes`, aquella a `order_items.notes`.
   */
  it('convive con la nota de una linea sin pisarla', () => {
    const carrito = conUna();
    const id = carrito.lineas[0]?.id as string;
    const c = ponerNotaDeLaOrden(cambiarNota(carrito, id, 'sin azúcar'), 'para las 3pm');
    expect(c.lineas[0]?.notas).toBe('sin azúcar');
    expect(c.nota).toBe('para las 3pm');
  });

  /*
   * LA REGRESION QUE ESTE CAMPO ESTUVO A UN PASO DE CAUSAR.
   *
   * `ponerCliente` armaba a mano el carrito sin nombre listando sus tres
   * campos, asi que el dia que el carrito creciera —hoy— borrar el nombre
   * habria borrado tambien la nota, en silencio y solo en ese camino. Se
   * arreglo copiando y quitando en vez de listando.
   */
  it('sobrevive a poner y a borrar el nombre del cliente', () => {
    const conNota = ponerNotaDeLaOrden(conUna(), 'para las 3pm');
    expect(ponerCliente(conNota, 'Ana').nota).toBe('para las 3pm');
    expect(ponerCliente(ponerCliente(conNota, 'Ana'), '').nota).toBe('para las 3pm');
  });

  it('sobrevive a agregar, quitar y cambiar el tipo', () => {
    const nuevo = contador();
    let c = ponerNotaDeLaOrden(agregar(carritoVacio(), cafe, nuevo), 'para las 3pm');
    c = agregar(c, { ...cafe, productoId: CASADO, nombre: 'Casado' }, nuevo);
    expect(c.nota).toBe('para las 3pm');
    c = quitar(c, c.lineas[0]?.id as string);
    expect(c.nota).toBe('para las 3pm');
    expect(ponerTipo(c, 'pickup').nota).toBe('para las 3pm');
  });

  /** Vaciar la orden la vacia entera: la nota era de esa orden y no de la caja. */
  it('se va con la orden cuando se vacia', () => {
    const c = ponerNotaDeLaOrden(conUna(), 'para las 3pm');
    expect(vaciarLaOrden(c)).not.toHaveProperty('nota');
  });
});
