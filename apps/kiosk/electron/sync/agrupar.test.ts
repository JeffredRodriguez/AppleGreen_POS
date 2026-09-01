import { describe, expect, it } from 'vitest';
import { agrupar } from './agrupar.js';
import type { OperacionCruda } from './agrupar.js';

/**
 * DE LA COLA AL RPC (TESTING capa 6).
 *
 * Lo que se prueba aca es la regla del README 5.11: las tablas de dinero no
 * suben por CRUD. Si esta capa se equivoca, el sintoma no es un error — es una
 * orden a medias en el servidor, o una venta que se reintenta para siempre y
 * nunca llega.
 */

const ID = {
  orden: '01930000-3333-7000-8000-000000000001',
  linea: '01930000-3333-7000-8000-000000000002',
  linea2: '01930000-3333-7000-8000-000000000003',
  pago: '01930000-3333-7000-8000-000000000004',
  dcto: '01930000-3333-7000-8000-000000000005',
  producto: '01930000-3333-7000-8000-000000000006',
  empleado: '01930000-3333-7000-8000-000000000007'
};

/** Las seis operaciones que produce guardar UNA orden en la replica local. */
function colaDeUnaOrden(cambios: Partial<Record<string, unknown>> = {}): OperacionCruda[] {
  return [
    {
      op: 'PUT',
      table: 'orders',
      id: ID.orden,
      opData: {
        device_id: 'K1',
        seq: 7,
        order_source: 'admin',
        order_type: 'dine_in',
        status: 'pending',
        subtotal: 9900,
        discount_total: 0,
        tax_total: 0,
        total: 9900,
        business_day: '2026-09-01',
        employee_id: ID.empleado,
        created_at: '2026-09-01T20:00:00.000Z',
        ticket_document: '{}',
        ...cambios
      }
    },
    {
      op: 'PUT',
      table: 'order_items',
      id: ID.linea,
      opData: {
        order_id: ID.orden,
        product_id: ID.producto,
        qty: 2,
        unit_price: 4950,
        line_total: 9900,
        variant_selection: '[]'
      }
    },
    {
      op: 'PUT',
      table: 'order_payments',
      id: ID.pago,
      opData: { order_id: ID.orden, method: 'cash', amount: 9900 }
    }
  ];
}

describe('una orden se rearma entera', () => {
  it('seis operaciones sueltas salen como UNA llamada al RPC', () => {
    const { trabajos, rechazos } = agrupar(colaDeUnaOrden());

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    expect(trabajos[0]).toMatchObject({ tipo: 'orden', ordenId: ID.orden });
  });

  it('las lineas y los pagos quedan colgando de su orden', () => {
    const { trabajos } = agrupar(colaDeUnaOrden());
    const orden = trabajos[0];

    if (orden?.tipo !== 'orden') throw new Error('no se rearmo la orden');
    expect(orden.payload.items).toHaveLength(1);
    expect(orden.payload.payments).toHaveLength(1);
    expect(orden.payload.total).toBe(9900);
  });

  it('no depende del orden en que lleguen', () => {
    // La cola no promete que la cabecera venga primero. Ordenar por tabla seria
    // confiar en algo que nadie garantiza.
    const alReves = [...colaDeUnaOrden()].reverse();

    expect(agrupar(alReves).trabajos).toHaveLength(1);
    expect(agrupar(alReves).rechazos).toEqual([]);
  });

  it('convierte el JSON que la replica guarda como texto', () => {
    const cola = colaDeUnaOrden();
    cola[1]!.opData!['variant_selection'] = JSON.stringify([
      {
        groupId: ID.producto,
        variantId: ID.linea2,
        name: 'Extra grande',
        priceDelta: 0
      }
    ]);

    const { trabajos } = agrupar(cola);
    const orden = trabajos[0];

    if (orden?.tipo !== 'orden') throw new Error('no se rearmo la orden');
    expect(orden.payload.items[0]?.variantSelection).toHaveLength(1);
  });

  it('dos ordenes en la misma transaccion salen como dos llamadas', () => {
    // Ids distintos y validos en TODA la segunda orden: un id que no es uuid lo
    // rechaza el schema, y el sintoma seria identico a "no las separo".
    const OTRA = '01930000-4444-7000-8000-000000000001';
    const otra = colaDeUnaOrden().map((o, i) => ({
      ...o,
      id: `01930000-4444-7000-8000-00000000000${i + 2}`,
      opData:
        o.table === 'orders'
          ? { ...o.opData, seq: 8 }
          : { ...o.opData, order_id: OTRA }
    }));
    otra[0] = { ...otra[0]!, id: OTRA };

    const { trabajos, rechazos } = agrupar([...colaDeUnaOrden(), ...otra]);

    expect(rechazos).toEqual([]);
    expect(trabajos.filter((t) => t.tipo === 'orden')).toHaveLength(2);
  });
});

describe('el catalogo si va por CRUD', () => {
  it('un producto editado pasa tal cual', () => {
    const op: OperacionCruda = {
      op: 'PATCH',
      table: 'products',
      id: ID.producto,
      opData: { price: 5200 }
    };

    expect(agrupar([op])).toEqual({
      trabajos: [{ tipo: 'crudo', operacion: op }],
      rechazos: []
    });
  });

  it('una categoria borrada tambien: el soft delete es un UPDATE', () => {
    const op: OperacionCruda = {
      op: 'PATCH',
      table: 'categories',
      id: ID.producto,
      opData: { deleted_at: '2026-09-01T00:00:00.000Z' }
    };

    expect(agrupar([op]).trabajos).toHaveLength(1);
    expect(agrupar([op]).rechazos).toEqual([]);
  });
});

describe('lo que NUNCA sube por CRUD', () => {
  it('un pago suelto, sin su orden, no se sube a medias', () => {
    // Es el caso de §5.1: subirlo dejaria un pago sin orden en el servidor.
    const suelto: OperacionCruda = {
      op: 'PUT',
      table: 'order_payments',
      id: ID.pago,
      opData: { order_id: ID.orden, method: 'cash', amount: 9900 }
    };

    const { trabajos, rechazos } = agrupar([suelto]);

    expect(trabajos).toEqual([]);
    expect(rechazos).toHaveLength(1);
    expect(rechazos[0]?.motivo).toMatch(/no vino en esta transaccion/);
    // Y anotado como PAGO. Iba como 'order_items' —los tres mapas se recorrian
    // juntos con la tabla escrita a mano—, y el buzon existe para reenviar a
    // mano: un pago archivado como linea de orden no se puede reenviar.
    expect(rechazos[0]?.operacion.table).toBe('order_payments');
  });

  it('cada huerfana queda anotada con SU tabla, no con la del vecino', () => {
    const sueltas: OperacionCruda[] = [
      {
        op: 'PUT',
        table: 'order_items',
        id: ID.linea,
        opData: { order_id: ID.orden, product_id: ID.producto, qty: 1 }
      },
      {
        op: 'PUT',
        table: 'order_payments',
        id: ID.pago,
        opData: { order_id: ID.orden, method: 'cash', amount: 9900 }
      },
      {
        op: 'PUT',
        table: 'order_discounts',
        id: ID.dcto,
        opData: { order_id: ID.orden, kind: 'amount', value: 100, amount: 100 }
      }
    ];

    const { rechazos } = agrupar(sueltas);

    expect(rechazos.map((r) => r.operacion.table).sort()).toEqual([
      'order_discounts',
      'order_items',
      'order_payments'
    ]);
    // Y cada una con su propio id, o el buzon no dice cual reenviar.
    expect(rechazos.map((r) => r.operacion.id).sort()).toEqual(
      [ID.linea, ID.pago, ID.dcto].sort()
    );
  });

  it('un DELETE sobre una orden se rechaza: se anula, no se borra', () => {
    const borrado: OperacionCruda = { op: 'DELETE', table: 'orders', id: ID.orden };

    const { trabajos, rechazos } = agrupar([borrado]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/solo se escriben por RPC/);
  });

  it('un PATCH sobre un pago se rechaza', () => {
    const parche: OperacionCruda = {
      op: 'PATCH',
      table: 'order_payments',
      id: ID.pago,
      opData: { amount: 1 }
    };

    expect(agrupar([parche]).rechazos).toHaveLength(1);
  });

  it('caja todavia no tiene RPC, asi que no se sube mal', () => {
    const turno: OperacionCruda = {
      op: 'PUT',
      table: 'cash_shifts',
      id: ID.orden,
      opData: { opening_amount: 50000 }
    };

    expect(agrupar([turno]).rechazos[0]?.motivo).toMatch(/todavia no tiene su RPC/);
  });
});

describe('los invariantes se comprueban ANTES de encolar', () => {
  it('una orden cuyos pagos no cuadran no sale a la red', () => {
    const cola = colaDeUnaOrden();
    cola[2]!.opData!['amount'] = 9899;

    const { trabajos, rechazos } = agrupar(cola);

    // Encolarla seria una venta cobrada que se reintenta para siempre y solo
    // existe en esa PC (README 5.11).
    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/invariantes/);
  });

  it('una orden sin lineas se rechaza, no se manda', () => {
    const cola = colaDeUnaOrden().filter((o) => o.table !== 'order_items');
    cola[1]!.opData!['amount'] = 9900;

    expect(agrupar(cola).trabajos).toEqual([]);
  });

  it('un line_total que no cuadra con qty x precio se rechaza aca', () => {
    const cola = colaDeUnaOrden();
    cola[1]!.opData!['unit_price'] = 1;

    expect(agrupar(cola).rechazos).toHaveLength(1);
  });

  it('un motivo de descuento inventado se rechaza', () => {
    const cola = colaDeUnaOrden();
    cola[0]!.opData!['discount_total'] = 100;
    cola[0]!.opData!['total'] = 9800;
    cola[2]!.opData!['amount'] = 9800;
    cola.push({
      op: 'PUT',
      table: 'order_discounts',
      id: ID.dcto,
      opData: {
        order_id: ID.orden,
        kind: 'amount',
        value: 100,
        reason: 'porque si',
        amount: 100,
        applied_by: ID.empleado
      }
    });

    expect(agrupar(cola).rechazos).toHaveLength(1);
  });
});
