import { describe, expect, it } from 'vitest';
import { createOrderPayloadSchema, settleOrderPayloadSchema } from './order.js';
import type { CreateOrderPayload } from './order.js';

const ID = {
  orden: '01922b3c-0000-7000-8000-000000000001',
  linea: '01922b3c-0000-7000-8000-000000000002',
  producto: '01922b3c-0000-7000-8000-000000000003',
  pago: '01922b3c-0000-7000-8000-000000000004',
  descuento: '01922b3c-0000-7000-8000-000000000005',
  empleado: '01922b3c-0000-7000-8000-000000000006',
  grupo: '01922b3c-0000-7000-8000-000000000007',
  variante: '01922b3c-0000-7000-8000-000000000008'
};

/** Una orden que cuadra. Los tests la rompen de a una cosa. */
function ordenValida(): CreateOrderPayload {
  return {
    id: ID.orden,
    deviceId: 'K1',
    seq: 42,
    orderSource: 'admin',
    orderType: 'dine_in',
    status: 'pending',
    subtotal: 9900,
    discountTotal: 1900,
    taxTotal: 0,
    total: 8000,
    businessDay: '2026-08-31',
    employeeId: ID.empleado,
    createdAt: '2026-08-31T20:00:00.000Z',
    ticketDocument: { number: 'K1-042' },
    items: [
      {
        id: ID.linea,
        productId: ID.producto,
        qty: 2,
        unitPrice: 4650,
        variantSelection: [
          { groupId: ID.grupo, variantId: ID.variante, name: 'Extra grande', priceDelta: 300 }
        ],
        lineTotal: 9900
      }
    ],
    payments: [{ id: ID.pago, method: 'cash', amount: 8000 }],
    discounts: [
      {
        id: ID.descuento,
        kind: 'amount',
        value: 1900,
        reason: '2x1',
        amount: 1900,
        appliedBy: ID.empleado
      }
    ]
  };
}

describe('el payload de create_order', () => {
  it('acepta una orden que cuadra', () => {
    expect(createOrderPayloadSchema.safeParse(ordenValida()).success).toBe(true);
  });

  it('acepta el pago dividido entre efectivo y SINPE', () => {
    const orden = ordenValida();
    orden.payments = [
      { id: ID.pago, method: 'cash', amount: 3000 },
      { id: ID.descuento, method: 'sinpe', amount: 5000, referenceNumber: '88887777' }
    ];

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(true);
  });

  it('rechaza una orden sin lineas, que es la orden fantasma que 5.1 evita', () => {
    const orden = { ...ordenValida(), items: [] };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });
});

describe('los invariantes de dinero', () => {
  it('rechaza que los pagos no den el total, aunque sea por un colon', () => {
    const orden = ordenValida();
    orden.payments = [{ id: ID.pago, method: 'cash', amount: 7999 }];

    const leido = createOrderPayloadSchema.safeParse(orden);

    expect(leido.success).toBe(false);
    expect(JSON.stringify(leido.error?.issues)).toContain('los pagos');
  });

  it('rechaza un subtotal que no es la suma de las lineas', () => {
    const orden = ordenValida();
    orden.subtotal = 9800;

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza un discount_total que no es la suma de los descuentos', () => {
    const orden = ordenValida();
    orden.discounts[0]!.amount = 1500;

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza un total que no es subtotal menos descuento', () => {
    const orden = ordenValida();
    orden.total = 8500;
    orden.payments = [{ id: ID.pago, method: 'cash', amount: 8500 }];

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('exige que la linea cuadre con qty x (precio + variantes)', () => {
    const orden = ordenValida();
    // (4650 + 300) x 2 = 9900. Con el precio en 1, el line_total miente aunque
    // la suma siga dando el subtotal.
    orden.items[0]!.unitPrice = 1;
    orden.subtotal = 2;
    orden.total = 2;
    orden.discounts = [];
    orden.discountTotal = 0;
    orden.payments = [{ id: ID.pago, method: 'cash', amount: 2 }];

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });
});

describe('el dinero nunca es un decimal', () => {
  it('rechaza un precio con centimos en vez de truncarlo', () => {
    const orden = ordenValida();
    orden.items[0]!.unitPrice = 4650.5;

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza un monto de pago fraccionario', () => {
    const orden = ordenValida();
    orden.payments = [{ id: ID.pago, method: 'cash', amount: 8000.01 }];

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('deja tax_total solo en cero', () => {
    const orden = { ...ordenValida(), taxTotal: 13 };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });
});

describe('una orden se crea en pending', () => {
  // Los estados no se asignan, se transicionan (README 5.20). El RPC rechaza
  // cualquier otro estado, asi que aceptarlo aca solo serviria para armar un
  // payload que el servidor va a devolver — y encolarlo es como una venta
  // termina existiendo solo en esa PC.
  it('rechaza una orden que nace anulada', () => {
    const orden = { ...ordenValida(), status: 'cancelled' as 'pending', payments: [] };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza una orden que nace lista', () => {
    const orden = { ...ordenValida(), status: 'ready' as 'pending' };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza una orden que nace en preparacion', () => {
    const orden = { ...ordenValida(), status: 'preparing' as 'pending' };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });
});

describe('el vocabulario es cerrado', () => {
  it('rechaza un order_source que no esta en la lista', () => {
    const orden = { ...ordenValida(), orderSource: 'whatsapp' };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza un metodo de pago inventado', () => {
    const orden = ordenValida();
    orden.payments = [{ id: ID.pago, method: 'cripto' as 'cash', amount: 8000 }];

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('rechaza un motivo de descuento fuera de los cuatro tipificados', () => {
    const orden = ordenValida();
    orden.discounts[0]!.reason = 'porque si' as '2x1';

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });
});

describe('las columnas que hacen posible reparar despues', () => {
  it('acepta que no haya offset de reloj si la PC nunca se conecto', () => {
    const orden = { ...ordenValida(), clockOffsetMs: null };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(true);
  });

  it('exige el business_day como YYYY-MM-DD', () => {
    const orden = { ...ordenValida(), businessDay: '31/08/2026' };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('exige el instante con Z, no una fecha local suelta', () => {
    const orden = { ...ordenValida(), createdAt: '2026-08-31 14:00:00' };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });
});


/* ==========================================================================
   LAS CUENTAS ABIERTAS.

   La regla entera cabe en dos frases: una cuenta nace SIN pagos, y todo lo
   demas se rechaza igual que siempre. Lo segundo es lo que hay que probar con
   ganas — una bandera que aflojara el invariante para cualquier cantidad
   dejaria a un cobro mal calculado disfrazarse de cuenta.
   ========================================================================== */

describe('una cuenta abierta', () => {
  it('se acepta sin ningun pago', () => {
    const orden = { ...ordenValida(), abierta: true, payments: [] };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(true);
  });

  it('NO se acepta a medias: con un pago parcial se rechaza como cualquier orden', () => {
    // El caso que la bandera no puede tapar. Si esto pasara, un cobro de 3000
    // sobre una orden de 8000 se subiria como "cuenta" y la diferencia solo
    // aparecería en el arqueo.
    const orden = {
      ...ordenValida(),
      abierta: true,
      payments: [{ id: ID.pago, method: 'cash' as const, amount: 3000 }]
    };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('tampoco se acepta con los pagos completos: eso es una venta, no una cuenta', () => {
    const orden = { ...ordenValida(), abierta: true };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('sin la bandera, una orden sin pagos sigue siendo invalida', () => {
    // La bandera se PIDE. Omitirla tiene que dejar el invariante como estaba,
    // porque es la unica forma de distinguir una cuenta de un bug.
    const orden = { ...ordenValida(), payments: [] };

    expect(createOrderPayloadSchema.safeParse(orden).success).toBe(false);
  });

  it('con la bandera en false se comporta como una venta normal', () => {
    expect(
      createOrderPayloadSchema.safeParse({ ...ordenValida(), abierta: false }).success
    ).toBe(true);
    expect(
      createOrderPayloadSchema.safeParse({ ...ordenValida(), abierta: false, payments: [] })
        .success
    ).toBe(false);
  });
});

describe('el payload de settle_order', () => {
  it('acepta el id y los pagos', () => {
    const leido = settleOrderPayloadSchema.safeParse({
      id: ID.orden,
      payments: [{ id: ID.pago, method: 'cash', amount: 8000 }]
    });

    expect(leido.success).toBe(true);
  });

  it('rechaza un cobro sin pagos', () => {
    expect(
      settleOrderPayloadSchema.safeParse({ id: ID.orden, payments: [] }).success
    ).toBe(false);
  });

  it('no deja colar el total: quien dice cuanto vale la orden es la fila, no el cobro', () => {
    const leido = settleOrderPayloadSchema.safeParse({
      id: ID.orden,
      total: 1,
      payments: [{ id: ID.pago, method: 'cash', amount: 8000 }]
    });

    expect(leido.success).toBe(true);
    expect(leido.success && 'total' in leido.data).toBe(false);
  });
});
