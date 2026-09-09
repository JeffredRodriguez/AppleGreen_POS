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
  empleado: '01930000-3333-7000-8000-000000000007',
  rastro: '01930000-3333-7000-8000-000000000008',
  payout: '01930000-3333-7000-8000-000000000009',
  turno: '01930000-3333-7000-8000-00000000000a'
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
    expect(trabajos[0]).toMatchObject({ tipo: 'rpc', funcion: 'create_order', id: ID.orden });
  });

  it('las lineas y los pagos quedan colgando de su orden', () => {
    const { trabajos } = agrupar(colaDeUnaOrden());
    const orden = trabajos[0];

    if (orden?.tipo !== 'rpc' || orden.funcion !== 'create_order') {
      throw new Error('no se rearmo la orden');
    }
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

    if (orden?.tipo !== 'rpc' || orden.funcion !== 'create_order') {
      throw new Error('no se rearmo la orden');
    }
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
    expect(
      trabajos.filter((t) => t.tipo === 'rpc' && t.funcion === 'create_order')
    ).toHaveLength(2);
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

  /**
   * EL EXITO SILENCIOSO. Probado contra dev antes de escribir el arreglo:
   * PostgREST responde 204 a un DELETE que RLS no deja hacer, porque lo FILTRA
   * en vez de rechazarlo. El conector lo tomaba por bueno, completaba la
   * transaccion, y el producto volvia a bajar en la siguiente sincronizacion.
   */
  it('un DELETE de verdad NO sale a la red: no hay policy que lo permita', () => {
    const op: OperacionCruda = { op: 'DELETE', table: 'products', id: ID.producto };

    const { trabajos, rechazos } = agrupar([op]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/se apaga con deleted_at/);
  });

  it('y tampoco sobre las promociones ni sobre ninguna otra tabla', () => {
    const { trabajos } = agrupar([
      { op: 'DELETE', table: 'promotions', id: ID.producto },
      { op: 'DELETE', table: 'categories', id: ID.producto },
      { op: 'DELETE', table: 'variants', id: ID.producto }
    ]);

    expect(trabajos).toEqual([]);
  });

  it('el borrado rechazado se queda con SU tabla, para poder mirarlo despues', () => {
    const { rechazos } = agrupar([{ op: 'DELETE', table: 'variants', id: ID.producto }]);
    expect(rechazos[0]?.operacion.table).toBe('variants');
    expect(rechazos[0]?.operacion.id).toBe(ID.producto);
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
  it('una linea suelta, sin su orden, no se sube a medias', () => {
    // Es el caso de §5.1: subirla dejaria una orden partida en el servidor.
    const suelta: OperacionCruda = {
      op: 'PUT',
      table: 'order_items',
      id: ID.linea,
      opData: { order_id: ID.orden, product_id: ID.producto, qty: 1 }
    };

    const { trabajos, rechazos } = agrupar([suelta]);

    expect(trabajos).toEqual([]);
    expect(rechazos).toHaveLength(1);
    expect(rechazos[0]?.motivo).toMatch(/no vino en esta transaccion/);
    expect(rechazos[0]?.operacion.table).toBe('order_items');
  });

  it('cada huerfana queda anotada con SU tabla, no con la del vecino', () => {
    // Iban las dos como 'order_items' —los mapas se recorrian juntos con la
    // tabla escrita a mano—, y el buzon existe para reenviar a mano: un
    // descuento archivado como linea de orden no se puede reenviar.
    const sueltas: OperacionCruda[] = [
      {
        op: 'PUT',
        table: 'order_items',
        id: ID.linea,
        opData: { order_id: ID.orden, product_id: ID.producto, qty: 1 }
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
      'order_items'
    ]);
    // Y cada una con su propio id, o el buzon no dice cual reenviar.
    expect(rechazos.map((r) => r.operacion.id).sort()).toEqual([ID.linea, ID.dcto].sort());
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

  /**
   * La fila del rastro de una orden RECIEN CREADA la escribe `create_order` del
   * lado del servidor. Una local llegaria duplicada al bajar.
   */
  it('una orden nueva que trae su propio rastro se rechaza', () => {
    const cola: OperacionCruda[] = [
      ...colaDeUnaOrden(),
      {
        op: 'PUT',
        table: 'order_status_history',
        id: ID.rastro,
        opData: { order_id: ID.orden, status: 'preparing', changed_at: CUANDO }
      }
    ];

    const { rechazos } = agrupar(cola);
    expect(rechazos[0]?.motivo).toMatch(/no escribe su propio rastro/);
  });
});

/* ==========================================================================
   AVANZAR Y ANULAR: la quinta puerta.
   ========================================================================== */

const CUANDO = '2026-09-02T18:00:00.000Z';

describe('cambiar el estado de una orden', () => {
  const rastro = (status: string): OperacionCruda => ({
    op: 'PUT',
    table: 'order_status_history',
    id: ID.rastro,
    opData: { order_id: ID.orden, status, changed_by: ID.empleado, changed_at: CUANDO }
  });

  const parche = (opData: Record<string, unknown>): OperacionCruda => ({
    op: 'PATCH',
    table: 'orders',
    id: ID.orden,
    opData
  });

  const devolucion: OperacionCruda = {
    op: 'PUT',
    table: 'cash_movements',
    id: ID.payout,
    opData: {
      shift_id: ID.turno,
      kind: 'payout',
      amount: -9900,
      reason: 'Devolución por anular la orden: se cayó',
      order_id: ID.orden,
      created_at: CUANDO
    }
  };

  it('avanzar sale como UNA llamada a change_order_status', () => {
    const { trabajos, rechazos } = agrupar([parche({ status: 'preparing' }), rastro('preparing')]);

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const [trabajo] = trabajos;
    expect(trabajo?.tipo).toBe('rpc');
    if (trabajo?.tipo !== 'rpc') return;
    expect(trabajo.funcion).toBe('change_order_status');
    // El id del RASTRO, no el de la orden: es la clave de idempotencia.
    expect(trabajo.payload).toMatchObject({ id: ID.rastro, orderId: ID.orden, status: 'preparing' });
  });

  /**
   * QUIEN LA MOVIO VIAJA DESDE LA FILA DEL RASTRO, no desde la sesion de sync.
   *
   * Es la diferencia que importa: el motor sube cuando hay red, que puede ser
   * horas despues y con otra persona en la caja. Sacarlo de ahi convertiria
   * todo el historial de un corte de luz en el nombre de quien abrio la app
   * a la mañana siguiente.
   */
  it('el autor del cambio sale de la fila, no de quien sube', () => {
    const { trabajos } = agrupar([parche({ status: 'preparing' }), rastro('preparing')]);
    const [trabajo] = trabajos;
    if (trabajo?.tipo !== 'rpc') throw new Error('deberia ser un rpc');
    expect(trabajo.payload).toMatchObject({ changedBy: ID.empleado });
  });

  /** Y el quinto estado sube igual que los otros tres. */
  it('entregar sale como una llamada mas', () => {
    const { trabajos, rechazos } = agrupar([parche({ status: 'delivered' }), rastro('delivered')]);

    expect(rechazos).toEqual([]);
    const [trabajo] = trabajos;
    if (trabajo?.tipo !== 'rpc') throw new Error('deberia ser un rpc');
    expect(trabajo.payload).toMatchObject({ status: 'delivered' });
  });

  /**
   * UN RASTRO SIN AUTOR NO SUBE. La columna no es nula en la base, asi que una
   * fila asi es una replica rota o un camino de escritura que se salteo la
   * pregunta — y subirla escribiria un renglon de auditoria que no dice quien.
   */
  it('un rastro sin quien lo hizo se rechaza, no sube a medias', () => {
    const sinAutor: OperacionCruda = {
      op: 'PUT',
      table: 'order_status_history',
      id: ID.rastro,
      opData: { order_id: ID.orden, status: 'preparing', changed_at: CUANDO }
    };

    const { trabajos, rechazos } = agrupar([parche({ status: 'preparing' }), sinAutor]);

    expect(trabajos).toEqual([]);
    expect(rechazos).toHaveLength(1);
  });

  /**
   * LAS TRES FILAS SALEN COMO UNA SOLA LLAMADA. Subirlas por separado deja el
   * caso de la orden anulada sin devolver la plata —o la plata devuelta con la
   * orden todavia cobrada—, y entre las dos llamadas se puede cortar la luz.
   */
  it('anular con devolucion sale como UNA sola llamada, con el payout adentro', () => {
    const { trabajos, rechazos } = agrupar([
      devolucion,
      parche({ status: 'cancelled', cancelled_by: ID.empleado, cancel_reason: 'se cayó' }),
      rastro('cancelled')
    ]);

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const [trabajo] = trabajos;
    if (trabajo?.tipo !== 'rpc') throw new Error('deberia ser un rpc');
    expect(trabajo.funcion).toBe('change_order_status');
    expect(trabajo.payload).toMatchObject({
      status: 'cancelled',
      reason: 'se cayó',
      payoutId: ID.payout
    });
  });

  /**
   * ANULAR LO QUE NO COBRO EFECTIVO — el caso que estuvo roto.
   *
   * El payout existe solo si hay efectivo que devolver: `escrituras.ts` escribe
   * esa fila `if (efectivo > 0)` y el RPC la pide solo `if v_efectivo > 0`. O
   * sea que una cuenta abierta, o una pagada con tarjeta, se anula SIN
   * payoutId — y el schema lo exigia siempre, asi que rechazaba la tanda.
   *
   * Lo que se veia: la orden quedaba anulada en la pantalla, el cambio no subia
   * NUNCA, y el rechazo caia en el buzon en silencio. Doce de esos, sobre dos
   * ordenes, antes de que alguien mirara el buzon.
   *
   * El test de `anulacionReal` no lo agarraba porque llama al RPC derecho: se
   * salta este schema, que es justo donde estaba el defecto.
   */
  it('anular una orden que no cobro efectivo sale igual, sin payout', () => {
    const { trabajos, rechazos } = agrupar([
      parche({
        status: 'cancelled',
        cancelled_by: ID.empleado,
        cancel_reason: 'Cuenta incobrable'
      }),
      rastro('cancelled')
    ]);

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const [trabajo] = trabajos;
    if (trabajo?.tipo !== 'rpc') throw new Error('deberia ser un rpc');
    expect(trabajo.funcion).toBe('change_order_status');
    expect(trabajo.payload).toMatchObject({
      status: 'cancelled',
      reason: 'Cuenta incobrable'
    });
    expect(trabajo.payload).not.toHaveProperty('payoutId');
  });

  /**
   * UNA ANULACION SIN MOTIVO SUBE IGUAL, y hasta F6 se rechazaba aca.
   *
   * El motivo dejo de ser obligatorio: lo que hace auditable la anulacion es el
   * rastro —`order_status_history` con quien y cuando— y `cancelled_by`. El
   * campo `reason` ni siquiera viaja, en vez de viajar vacio: el RPC distingue
   * ausente de vacio y guardar `''` seria un segundo valor que significa lo
   * mismo que NULL.
   */
  it('una anulacion sin motivo sube, y el motivo no viaja', () => {
    const { trabajos, rechazos } = agrupar([parche({ status: 'cancelled' }), rastro('cancelled')]);

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const [trabajo] = trabajos;
    if (trabajo?.tipo !== 'rpc') throw new Error('deberia ser un rpc');
    expect(trabajo.payload).toMatchObject({ status: 'cancelled' });
    expect(trabajo.payload).not.toHaveProperty('reason');
  });

  /** Sin la fila del rastro no hay clave de idempotencia: el reintento anularia dos veces. */
  it('un parche de estado sin su rastro se rechaza', () => {
    const { trabajos, rechazos } = agrupar([parche({ status: 'preparing' })]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/order_status_history/);
  });

  /**
   * EL PATCH DE ESTADO ES LA UNICA EXCEPCION, y solo por esas tres columnas.
   * Cualquier otra es una venta reescrita despues de cobrada.
   */
  it('un PATCH que toca el total de una orden se rechaza', () => {
    const { trabajos, rechazos } = agrupar([parche({ status: 'ready', total: 1 })]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/no se reescribe/);
  });

  /**
   * Un payout con `order_id` cuya anulacion no vino en esta tanda sigue su
   * camino de siempre: es un movimiento de caja como cualquier otro.
   */
  it('una devolucion sin su anulacion vuelve a add_cash_movement', () => {
    const { trabajos, rechazos } = agrupar([devolucion]);

    expect(rechazos).toEqual([]);
    const [trabajo] = trabajos;
    if (trabajo?.tipo !== 'rpc') throw new Error('deberia ser un rpc');
    expect(trabajo.funcion).toBe('add_cash_movement');
  });
});

/**
 * LA CAJA NO SE AGRUPA: cada fila es una llamada.
 *
 * Una orden llega partida en seis operaciones y hay que rearmarla; un turno es
 * una fila. Lo unico que hay que decidir es cual de las tres puertas.
 */
describe('la caja', () => {
  const TURNO = '01930000-4444-7000-8000-000000000001';
  const MOV = '01930000-4444-7000-8000-000000000002';
  // Como viaja de verdad en la replica: el jsonb es TEXTO en SQLite.
  const DESGLOSE = JSON.stringify([{ valor: 10000, cantidad: 5 }]);

  it('un PUT sobre cash_shifts es la apertura', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          opened_at: '2026-09-01T17:00:00.000Z',
          opening_amount: 50000,
          opening_breakdown: DESGLOSE
        }
      }
    ]);

    expect(rechazos).toEqual([]);
    expect(trabajos[0]).toMatchObject({
      tipo: 'rpc',
      funcion: 'open_shift',
      tabla: 'cash_shifts',
      id: TURNO
    });
    // Y el desglose volvio a ser un objeto: en la replica viajaba como texto.
    const t = trabajos[0];
    if (t?.tipo !== 'rpc' || t.funcion !== 'open_shift') throw new Error('no es la apertura');
    expect(t.payload.openingBreakdown).toEqual([{ valor: 10000, cantidad: 5 }]);
  });

  it('un PATCH con closed_at es el cierre', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PATCH',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          closed_at: '2026-09-02T01:00:00.000Z',
          counted_amount: 50000,
          closing_breakdown: DESGLOSE
        }
      }
    ]);

    expect(rechazos).toEqual([]);
    expect(trabajos[0]).toMatchObject({ tipo: 'rpc', funcion: 'close_shift', id: TURNO });
  });

  it('lo ESPERADO no viaja, aunque la pantalla lo haya calculado', () => {
    // La pantalla puede tener su propio expected_amount para mostrarlo. El que
    // cuenta lo calcula close_shift con las ordenes que existen en el servidor;
    // si viajara el del cliente, una venta que quedo en el buzon daria un
    // arqueo que cuadra en la PC y no en los reportes (README 5.6).
    const { trabajos } = agrupar([
      {
        op: 'PATCH',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          closed_at: '2026-09-02T01:00:00.000Z',
          counted_amount: 50000,
          closing_breakdown: DESGLOSE,
          expected_amount: 999999,
          cash_sales: 999999,
          movements_total: 0
        }
      }
    ]);

    const t = trabajos[0];
    if (t?.tipo !== 'rpc' || t.funcion !== 'close_shift') throw new Error('no es el cierre');
    expect(t.payload).not.toHaveProperty('expectedAmount');
    expect(t.payload).not.toHaveProperty('cashSales');
  });

  /*
   * QUIEN LA ABRIO SUBE CON ELLA, y sale de la FILA y no de la sesion de sync:
   * el motor sube cuando hay red, que puede ser a la mañana siguiente y con
   * otra persona en la caja.
   */
  it('quien abrio y quien cerro viajan al RPC', () => {
    const empleado = '01930000-7777-7000-8000-000000000002';

    const { trabajos: abre } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          opened_at: '2026-09-01T17:00:00.000Z',
          opened_by: empleado,
          opening_amount: 50000,
          opening_breakdown: DESGLOSE
        }
      }
    ]);
    const a = abre[0];
    if (a?.tipo !== 'rpc' || a.funcion !== 'open_shift') throw new Error('no es la apertura');
    expect(a.payload.openedBy).toBe(empleado);

    const { trabajos: cierra } = agrupar([
      {
        op: 'PATCH',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          closed_at: '2026-09-02T01:00:00.000Z',
          closed_by: empleado,
          counted_amount: 50000,
          closing_breakdown: DESGLOSE
        }
      }
    ]);
    const c = cierra[0];
    if (c?.tipo !== 'rpc' || c.funcion !== 'close_shift') throw new Error('no es el cierre');
    expect(c.payload.closedBy).toBe(empleado);
  });

  /**
   * SIN LA COLUMNA, LA CLAVE NO VIAJA — y no viaja VACIA. Un `''` en un uuid
   * opcional no es "no vino": es un uuid invalido, y convertiria una apertura
   * encolada antes de que este campo existiera en un rechazo permanente.
   */
  it('sin la columna, la firma no viaja vacia: la operacion sale igual', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          opened_at: '2026-09-01T17:00:00.000Z',
          opening_amount: 50000,
          opening_breakdown: DESGLOSE
        }
      }
    ]);

    expect(rechazos).toEqual([]);
    const t = trabajos[0];
    if (t?.tipo !== 'rpc' || t.funcion !== 'open_shift') throw new Error('no es la apertura');
    expect(t.payload).not.toHaveProperty('openedBy');
  });

  /** El monto escrito sube con el desglose vacio, que es lo que se guardo. */
  it('una apertura sin desglose sale a la red igual', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          opened_at: '2026-09-01T17:00:00.000Z',
          opening_amount: 27050,
          opening_breakdown: '[]'
        }
      }
    ]);

    expect(rechazos).toEqual([]);
    const t = trabajos[0];
    if (t?.tipo !== 'rpc' || t.funcion !== 'open_shift') throw new Error('no es la apertura');
    expect(t.payload.openingAmount).toBe(27050);
    expect(t.payload.openingBreakdown).toEqual([]);
  });

  it('un PATCH que no cierra nada se rechaza', () => {
    // Un turno no se retoca: su expected_amount ya es un numero que el dueno
    // leyo (README 5.6, regla 3).
    const { trabajos, rechazos } = agrupar([
      { op: 'PATCH', table: 'cash_shifts', id: TURNO, opData: { opening_amount: 1 } }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/solo abrir \(PUT\) y cerrar/);
  });

  it('un DELETE sobre un turno se rechaza', () => {
    const { rechazos } = agrupar([{ op: 'DELETE', table: 'cash_shifts', id: TURNO }]);
    expect(rechazos[0]?.motivo).toMatch(/solo abrir \(PUT\) y cerrar/);
  });

  it('una apertura cuyo desglose no suma no sale a la red', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          opened_at: '2026-09-01T17:00:00.000Z',
          opening_amount: 50000,
          opening_breakdown: JSON.stringify([{ valor: 1000, cantidad: 1 }])
        }
      }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/desglose de apertura/);
  });

  it('un movimiento va por su RPC', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_movements',
        id: MOV,
        opData: {
          shift_id: TURNO,
          kind: 'drop',
          amount: -20000,
          reason: 'deposito al banco',
          created_at: '2026-09-01T20:00:00.000Z'
        }
      }
    ]);

    expect(rechazos).toEqual([]);
    expect(trabajos[0]).toMatchObject({
      tipo: 'rpc',
      funcion: 'add_cash_movement',
      tabla: 'cash_movements',
      id: MOV
    });
  });

  it('un movimiento con el signo al reves falla en el mostrador', () => {
    // El mismo CHECK que tiene la tabla. Que falle aca y no en el servidor es
    // la diferencia entre corregirlo con la plata en la mano y encontrarlo en
    // el buzon a las once de la noche.
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_movements',
        id: MOV,
        opData: {
          shift_id: TURNO,
          kind: 'drop',
          amount: 20000,
          reason: 'deposito al banco',
          created_at: '2026-09-01T20:00:00.000Z'
        }
      }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/negativos/);
  });

  it('un cierre SIN el monto contado no se convierte en cero', () => {
    // El hueco: `entero(undefined)` da 0 y `leerJson(undefined)` da [], y como
    // [] suma 0, el contrato lo aceptaba. O sea que un parche al que le faltara
    // un campo —dos UPDATE en vez de uno— cerraba la caja declarando CERO
    // colones contados, con una diferencia enorme y permanente. Lista corta
    // n.o 15: un turno cerrado no cambia de numero nunca mas.
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PATCH',
        table: 'cash_shifts',
        id: TURNO,
        opData: { closed_at: '2026-09-02T01:00:00.000Z' }
      }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/le faltan campos/);
  });

  it('un cierre sin el desglose tampoco pasa', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PATCH',
        table: 'cash_shifts',
        id: TURNO,
        opData: { closed_at: '2026-09-02T01:00:00.000Z', counted_amount: 39800 }
      }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/closing_breakdown/);
  });

  it('una apertura sin monto tampoco: cero seria un fondo que no se conto', () => {
    // Abrir con caja vacia es legitimo, pero se declara: `opening_amount: 0`.
    // Que el campo FALTE es otra cosa, y confundirlas deja el arqueo corto por
    // todo el fondo de apertura.
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: { opened_at: '2026-09-01T17:00:00.000Z' }
      }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/le faltan campos/);
  });

  it('pero un cero DECLARADO si pasa', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_shifts',
        id: TURNO,
        opData: {
          opened_at: '2026-09-01T17:00:00.000Z',
          opening_amount: 0,
          opening_breakdown: '[]'
        }
      }
    ]);

    expect(rechazos).toEqual([]);
    expect(trabajos[0]).toMatchObject({ tipo: 'rpc', funcion: 'open_shift' });
  });

  it('un movimiento al que le falta el motivo no se sube sin motivo', () => {
    const { trabajos, rechazos } = agrupar([
      {
        op: 'PUT',
        table: 'cash_movements',
        id: MOV,
        opData: {
          shift_id: TURNO,
          kind: 'drop',
          amount: -20000,
          created_at: '2026-09-01T20:00:00.000Z'
        }
      }
    ]);

    expect(trabajos).toEqual([]);
    expect(rechazos[0]?.motivo).toMatch(/le faltan campos/);
  });

  it('un movimiento no se edita: se compensa con otro', () => {
    const { rechazos } = agrupar([
      { op: 'PATCH', table: 'cash_movements', id: MOV, opData: { amount: 1 } }
    ]);
    expect(rechazos[0]?.motivo).toMatch(/se compensa con otro/);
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

/* ==========================================================================
   LAS CUENTAS ABIERTAS.

   Dos caminos nuevos y opuestos por esta capa:

     una orden SIN pagos      sube como `create_order` con `abierta: true`
     pagos SIN su orden       suben como `settle_order`

   Lo delicado no es que funcionen: es que no se traguen lo que antes se
   rechazaba. Una orden a la que se le perdieron los pagos y una cuenta abierta
   llegan acá con la MISMA forma, y la diferencia la tiene que sostener la capa
   de arriba —`crearOrden`, que exige la bandera de la pantalla—, no esta.
   ========================================================================== */

describe('una cuenta abierta sube como orden sin saldar', () => {
  /** La misma orden de siempre, pero sin la fila de pago. */
  const cuenta = (): OperacionCruda[] =>
    colaDeUnaOrden().filter((o) => o.table !== 'order_payments');

  it('sube como create_order con la bandera puesta', () => {
    const { trabajos, rechazos } = agrupar(cuenta());

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const trabajo = trabajos[0];
    if (trabajo?.tipo !== 'rpc' || trabajo.funcion !== 'create_order') {
      throw new Error('no se rearmo la cuenta');
    }
    expect(trabajo.payload.abierta).toBe(true);
    expect(trabajo.payload.payments).toEqual([]);
    // Y con su total intacto: lo que falta cobrar es el total entero.
    expect(trabajo.payload.total).toBe(9900);
  });

  it('una orden CON sus pagos no lleva la bandera', () => {
    const { trabajos } = agrupar(colaDeUnaOrden());
    const trabajo = trabajos[0];

    if (trabajo?.tipo !== 'rpc' || trabajo.funcion !== 'create_order') {
      throw new Error('no se rearmo la orden');
    }
    // `undefined` y no `false`: el campo no viaja. El RPC lee `is true`, asi
    // que ausente y false dicen lo mismo, pero mandar la bandera en false en
    // cada venta seria escribir en cada payload que esto NO es una cuenta.
    expect(trabajo.payload.abierta).toBeUndefined();
  });
});

describe('cobrar una cuenta abierta', () => {
  /** El pago que llega despues, cuando la orden ya se subio hace rato. */
  const cobro: OperacionCruda = {
    op: 'PUT',
    table: 'order_payments',
    id: ID.pago,
    opData: { order_id: ID.orden, method: 'cash', amount: 9900 }
  };

  it('un pago sin su orden es un settle_order, no una orden partida', () => {
    const { trabajos, rechazos } = agrupar([cobro]);

    expect(rechazos).toEqual([]);
    expect(trabajos).toHaveLength(1);
    const trabajo = trabajos[0];
    if (trabajo?.tipo !== 'rpc' || trabajo.funcion !== 'settle_order') {
      throw new Error('el pago no salio como cobro');
    }
    expect(trabajo.id).toBe(ID.orden);
    expect(trabajo.payload.payments).toHaveLength(1);
    expect(trabajo.payload.payments[0]?.amount).toBe(9900);
  });

  it('un cobro mixto sube en UNA sola llamada, no una por pago', () => {
    // Dos filas, un cobro. Subirlas por separado dejaria la cuenta a medias
    // entre las dos llamadas, y `settle_order` exige el total exacto: la
    // primera fallaria sola.
    const { trabajos } = agrupar([
      { op: 'PUT', table: 'order_payments', id: ID.pago, opData: { order_id: ID.orden, method: 'cash', amount: 4000 } },
      { op: 'PUT', table: 'order_payments', id: ID.dcto, opData: { order_id: ID.orden, method: 'card', amount: 5900 } }
    ]);

    expect(trabajos).toHaveLength(1);
    const trabajo = trabajos[0];
    if (trabajo?.tipo !== 'rpc' || trabajo.funcion !== 'settle_order') {
      throw new Error('el cobro no salio entero');
    }
    expect(trabajo.payload.payments).toHaveLength(2);
  });

  it('los pagos que SI traen su orden siguen yendo adentro de create_order', () => {
    // La linea que separa los dos caminos. Si se cruzara, una venta normal
    // subiria como orden sin pagos MAS un cobro aparte — dos llamadas, y entre
    // una y otra una venta que no cuadra.
    const { trabajos } = agrupar(colaDeUnaOrden());

    expect(trabajos).toHaveLength(1);
    expect(trabajos.every((t) => t.tipo === 'rpc' && t.funcion !== 'settle_order')).toBe(true);
  });

  it('el cobro lleva el numero de referencia si venia', () => {
    const { trabajos } = agrupar([
      {
        op: 'PUT',
        table: 'order_payments',
        id: ID.pago,
        opData: { order_id: ID.orden, method: 'sinpe', amount: 9900, reference_number: '88887777' }
      }
    ]);

    const trabajo = trabajos[0];
    if (trabajo?.tipo !== 'rpc' || trabajo.funcion !== 'settle_order') {
      throw new Error('el pago no salio como cobro');
    }
    expect(trabajo.payload.payments[0]?.referenceNumber).toBe('88887777');
  });
});
