import { describe, expect, it } from 'vitest';
import {
  agregar,
  aplicarDescuento,
  baseDelDescuento,
  cambiarCantidad,
  carritoVacio,
  descuentoDe2x1,
  esLaMismaLinea,
  lineasCon2x1,
  loQueFaltaPagar,
  montoDelDescuento,
  quitar,
  quitarDescuento,
  sePuedeCobrar,
  totalDeLaLinea,
  totales
} from './carrito.js';
import type { Carrito, VarianteElegida } from './carrito.js';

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
