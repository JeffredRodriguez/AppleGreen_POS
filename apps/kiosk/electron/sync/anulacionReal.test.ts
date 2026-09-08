import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { businessDayOf } from '@agk/core';

/**
 * ANULAR, CONTRA DEV. Capa 7 de TESTING.
 *
 *   E2E=1 pnpm test apps/kiosk/electron/sync/anulacionReal
 *
 * `change_order_status` es la quinta puerta a las tablas de dinero (README
 * 5.11) y la única que además **saca plata de la caja**. Lo que se prueba acá
 * no se puede probar de otra forma:
 *
 *   - que la tabla de transiciones del servidor sea de verdad la misma que la
 *     de `transitions.ts`, y no una que se le parece;
 *   - que el reenvío del mismo cambio conteste `alreadyExisted` en vez de
 *     anular dos veces y devolver la plata dos veces;
 *   - y sobre todo **la aritmética del arqueo**: que sumar el efectivo de la
 *     orden anulada y restar su `payout` dé exactamente el cajón que hay.
 *
 * Ese último es el que no se puede deducir leyendo el código: hay que ver los
 * tres números que devuelve `close_shift`.
 */

const raw = readFileSync('.env', 'utf8');
const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, (v ?? '').trim()])
) as Record<string, string>;

const URL_ = env['SUPABASE_URL'] ?? '';
const ANON = env['SUPABASE_ANON_KEY'] ?? '';
const PRODUCTO = '01930000-5555-7000-8000-000000000002';

interface Sesion {
  token: string;
  empleado: string;
}

async function entrar(): Promise<Sesion> {
  const r = await fetch(`${URL_}/functions/v1/auth-pin`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: '483920' })
  });
  const { empleado, session } = (await r.json()) as {
    empleado: { id: string };
    session: { access_token: string };
  };
  return { token: session.access_token, empleado: empleado.id };
}

const cabeceras = (token: string): Record<string, string> => ({
  apikey: ANON,
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json'
});

async function rpc(
  funcion: string,
  payload: unknown,
  token: string
): Promise<{ status: number; cuerpo: string }> {
  const r = await fetch(`${URL_}/rest/v1/rpc/${funcion}`, {
    method: 'POST',
    headers: cabeceras(token),
    body: JSON.stringify({ payload })
  });
  return { status: r.status, cuerpo: await r.text() };
}

const leer = async (ruta: string, token: string): Promise<unknown[]> => {
  const r = await fetch(`${URL_}/rest/v1/${ruta}`, { headers: cabeceras(token) });
  return (await r.json()) as unknown[];
};

/** Una venta de ₡1 000, cobrada con un solo método. */
const unaVenta = (id: string, empleado: string, metodo: 'cash' | 'sinpe') => ({
  id,
  deviceId: 'SONDA',
  seq: Math.floor(Math.random() * 900_000),
  orderSource: 'admin' as const,
  orderType: 'dine_in' as const,
  status: 'pending' as const,
  subtotal: 1000,
  discountTotal: 0,
  taxTotal: 0,
  total: 1000,
  /*
   * EL DIA DE NEGOCIO SE CALCULA, NO SE CLAVA.
   *
   * Estaba escrito a mano y el test pasaba solo el dia que alguien lo escribio.
   * Al dia siguiente `open_shift` —que abre con `now()`— ya no adoptaba esta
   * orden, porque la adopcion es por `business_day` (README 5.6): `cashSales`
   * salia en cero y la prueba fallaba sin que nada estuviera roto.
   *
   * Es exactamente la clase de prueba que este proyecto no quiere: una que
   * afirma algo y deja de ser cierta cuando pasa el calendario. Se usa
   * `businessDayOf`, que es la MISMA funcion que el servidor tiene espejada en
   * SQL, con su test de paridad detras.
   */
  businessDay: businessDayOf(new Date()),
  employeeId: empleado,
  createdAt: new Date().toISOString(),
  items: [
    {
      id: randomUUID(),
      productId: PRODUCTO,
      qty: 1,
      unitPrice: 1000,
      variantSelection: [],
      lineTotal: 1000
    }
  ],
  payments: [{ id: randomUUID(), method: metodo, amount: 1000 }],
  discounts: [],
  ticketDocument: { number: 'SONDA-001' }
});

/**
 * EL RASTRO SE ORDENA POR `changed_at`, Y ESE INSTANTE LO MANDA EL CLIENTE.
 *
 * `create_order` y `change_order_status` hacen los dos
 * `coalesce(payload->>'...', now())`. El cliente de verdad SIEMPRE manda el
 * suyo —`changedAt` es obligatorio en `cambioDeEstadoPayloadSchema`— y sale del
 * reloj CORREGIDO (README 5.5), asi que las filas de una orden vienen todas del
 * mismo reloj y se ordenan bien.
 *
 * Este test no lo mandaba, y entonces mezclaba dos relojes: el 'pending' con la
 * hora de ESTA PC y los otros dos con `now()` del servidor. Con la PC apenas
 * adelantada, el rastro salia 'preparing', 'pending', 'ready' y la prueba
 * fallaba sin que nada estuviera roto. Ahora manda los tres, separados, como
 * hace la app.
 */
const enSegundos = (base: Date, segundos: number): string =>
  new Date(base.getTime() + segundos * 1000).toISOString();

describe.skipIf(process.env['E2E'] !== '1')('avanzar y anular contra dev', () => {
  it('la tabla de transiciones del servidor es la misma, y el reenvio no repite', async () => {
    const { token, empleado } = await entrar();
    const orden = randomUUID();
    const arranque = new Date();
    expect(
      (
        await rpc(
          'create_order',
          { ...unaVenta(orden, empleado, 'sinpe'), createdAt: enSegundos(arranque, 0) },
          token
        )
      ).status
    ).toBe(200);

    const cambio = randomUUID();
    const primero = await rpc(
      'change_order_status',
      { id: cambio, orderId: orden, status: 'preparing', changedAt: enSegundos(arranque, 1) },
      token
    );
    expect(primero.status).toBe(200);
    expect(primero.cuerpo).toContain('"alreadyExisted": false');

    // EL MISMO cambio otra vez: la cola reintenta, se corta la luz, alguien
    // toca dos veces. Tiene que decir que ya estaba.
    const otraVez = await rpc(
      'change_order_status',
      { id: cambio, orderId: orden, status: 'preparing', changedAt: enSegundos(arranque, 1) },
      token
    );
    expect(otraVez.status).toBe(200);
    expect(otraVez.cuerpo).toContain('"alreadyExisted": true');

    expect(
      (
        await rpc(
          'change_order_status',
          {
            id: randomUUID(),
            orderId: orden,
            status: 'ready',
            changedAt: enSegundos(arranque, 2)
          },
          token
        )
      ).status
    ).toBe(200);

    // Y el salto que la tabla no permite.
    const atras = await rpc(
      'change_order_status',
      { id: randomUUID(), orderId: orden, status: 'preparing' },
      token
    );
    expect(atras.status).toBe(400);
    expect(atras.cuerpo).toMatch(/no puede pasar a preparing/);

    const rastro = (await leer(
      `order_status_history?order_id=eq.${orden}&select=status&order=changed_at`,
      token
    )) as { status: string }[];
    expect(rastro.map((h) => h.status)).toEqual(['pending', 'preparing', 'ready']);
  }, 60_000);

  /**
   * EL MOTIVO ES OPCIONAL DESDE F6. Antes el RPC rechazaba la anulacion sin
   * texto; ahora la acepta y `cancel_reason` queda en NULL.
   *
   * Lo que sigue siendo obligatorio es el rastro: `cancelled_by` con la sesion
   * que autorizo y una fila en `order_status_history`. Eso es lo que separa una
   * anulacion de un borrado (README 5.12), y por eso se comprueban las dos
   * cosas en el mismo test — sin ellas, "el motivo es opcional" seria otra
   * frase para "se puede borrar sin dejar nada".
   */
  it('una anulacion sin motivo se hace, y el rastro queda igual', async () => {
    const { token, empleado } = await entrar();
    const orden = randomUUID();
    await rpc('create_order', unaVenta(orden, empleado, 'sinpe'), token);

    const sinMotivo = await rpc(
      'change_order_status',
      { id: randomUUID(), orderId: orden, status: 'cancelled' },
      token
    );
    expect(sinMotivo.status).toBe(200);

    const cabecera = (await leer(
      `orders?id=eq.${orden}&select=status,cancelled_by,cancel_reason`,
      token
    )) as { status: string; cancelled_by: string | null; cancel_reason: string | null }[];
    expect(cabecera[0]?.status).toBe('cancelled');
    expect(cabecera[0]?.cancelled_by).toBe(empleado);
    expect(cabecera[0]?.cancel_reason).toBeNull();

    const rastro = (await leer(
      `order_status_history?order_id=eq.${orden}&select=status`,
      token
    )) as { status: string }[];
    expect(rastro.map((h) => h.status)).toContain('cancelled');
  }, 60_000);

  /** Un SINPE devuelto no sale del cajón: anotarlo descuadraría el arqueo. */
  it('anular una pagada por SINPE no mueve la caja', async () => {
    const { token, empleado } = await entrar();
    const orden = randomUUID();
    await rpc('create_order', unaVenta(orden, empleado, 'sinpe'), token);

    const anulada = await rpc(
      'change_order_status',
      { id: randomUUID(), orderId: orden, status: 'cancelled', reason: 'se equivocaron' },
      token
    );
    expect(anulada.status).toBe(200);

    const cabecera = (await leer(
      `orders?id=eq.${orden}&select=status,cancelled_by,cancel_reason`,
      token
    )) as { status: string; cancelled_by: string | null; cancel_reason: string | null }[];
    expect(cabecera[0]?.status).toBe('cancelled');
    expect(cabecera[0]?.cancelled_by).toBe(empleado);
    expect(cabecera[0]?.cancel_reason).toBe('se equivocaron');

    expect(await leer(`cash_movements?order_id=eq.${orden}&select=id`, token)).toEqual([]);
  }, 60_000);

  /**
   * EL NÚMERO QUE NO SE PUEDE DEDUCIR LEYENDO EL CÓDIGO.
   *
   * `close_shift` suma el efectivo de TODAS las órdenes del turno, anuladas
   * incluidas —la plata entró de verdad— y el `payout`, que es negativo, la
   * saca. Apertura + ventas − devolución tiene que dar la apertura otra vez.
   *
   * Y sin caja abierta la anulación se rechaza: "el dinero que sale de la caja
   * siempre deja rastro" no admite un caso sin rastro.
   */
  it('la devolucion en efectivo cuadra el arqueo en cero', async () => {
    const { token, empleado } = await entrar();

    const abiertos = (await leer('cash_shifts?closed_at=is.null&select=id', token)) as {
      id: string;
    }[];
    // Este test necesita el turno que abre él. Si otra prueba dejó uno abierto,
    // se salta en vez de cerrar plata que no es suya.
    if (abiertos.length > 0) return;

    const orden = randomUUID();
    await rpc('create_order', unaVenta(orden, empleado, 'cash'), token);

    const sinCaja = await rpc(
      'change_order_status',
      {
        id: randomUUID(),
        orderId: orden,
        status: 'cancelled',
        reason: 'prueba',
        payoutId: randomUUID()
      },
      token
    );
    expect(sinCaja.status).toBe(400);
    expect(sinCaja.cuerpo).toMatch(/no hay caja abierta/);

    const turno = randomUUID();
    const apertura = await rpc(
      'open_shift',
      {
        id: turno,
        openedAt: new Date().toISOString(),
        openingAmount: 10_000,
        openingBreakdown: [{ valor: 10_000, cantidad: 1 }]
      },
      token
    );
    expect(apertura.status).toBe(200);

    const payout = randomUUID();
    const anulada = await rpc(
      'change_order_status',
      {
        id: randomUUID(),
        orderId: orden,
        status: 'cancelled',
        reason: 'se cayó el plato',
        payoutId: payout
      },
      token
    );
    expect(anulada.status).toBe(200);

    const movimiento = (await leer(
      `cash_movements?id=eq.${payout}&select=kind,amount,shift_id`,
      token
    )) as { kind: string; amount: number; shift_id: string }[];
    expect(movimiento[0]?.kind).toBe('payout');
    expect(movimiento[0]?.amount).toBe(-1000);
    expect(movimiento[0]?.shift_id).toBe(turno);

    const cierre = await rpc(
      'close_shift',
      {
        id: turno,
        closedAt: new Date().toISOString(),
        countedAmount: 10_000,
        closingBreakdown: [{ valor: 10_000, cantidad: 1 }]
      },
      token
    );
    expect(cierre.status).toBe(200);

    const arqueo = JSON.parse(cierre.cuerpo) as {
      expectedAmount: number;
      cashSales: number;
      movementsTotal: number;
    };

    /*
     * LOS NÚMEROS ABSOLUTOS NO SIRVEN ACÁ, y la razón vale escribirla: al abrir,
     * el turno ADOPTA las órdenes huérfanas del mismo día de negocio (README
     * 5.6), y en dev hay las que dejaron otras pruebas. `cashSales` incluye las
     * de ellas.
     *
     * Lo que sí es estable —y es lo que hay que demostrar— son dos cosas: que
     * la identidad del arqueo se cumpla, y que ESTA orden aporte +1 000 al
     * efectivo y −1 000 a los movimientos. O sea, cero.
     */
    expect(arqueo.expectedAmount).toBe(10_000 + arqueo.cashSales + arqueo.movementsTotal);

    const suyo = (await leer(
      `order_payments?order_id=eq.${orden}&method=eq.cash&select=amount`,
      token
    )) as { amount: number }[];
    expect(suyo[0]?.amount).toBe(1000);
    expect(arqueo.cashSales).toBeGreaterThanOrEqual(1000);
    expect(arqueo.movementsTotal).toBeLessThanOrEqual(-1000);

    // La orden anulada entró y salió: su par suma cero dentro del arqueo.
    expect(suyo[0]?.amount ?? 0).toBe(-(movimiento[0]?.amount ?? 0));
  }, 90_000);
});
