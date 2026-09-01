/**
 * DE LA COLA AL RPC.
 *
 * Aca vive el trabajo que ningun motor de sync hace por vos, y es el que el
 * README 5.11 nombra con todas las letras:
 *
 * > El motor de sync NO PUEDE subir estas tablas por CRUD normal. Su cola tiene
 * > que mapearlas al RPC.
 *
 * PowerSync entrega la cola como operaciones SUELTAS: un PUT por fila. Una
 * orden con dos lineas, dos pagos y un descuento llega como SEIS operaciones
 * sobre cuatro tablas. Subirlas asi, una por una, es exactamente el patron que
 * §5.1 prohibe — un corte de red a la mitad deja una orden sin lineas, y no hay
 * forma limpia de detectarla ni de repararla despues.
 *
 * Y aunque quisieras, no se puede: `orders` y `order_payments` no tienen policy
 * de INSERT. Un PUT directo vuelve con 42501. Rearmar el agregado no es una
 * optimizacion, es el unico camino que existe.
 *
 * Esta funcion es PURA: operaciones entran, trabajo sale. Lo que habla con la
 * red esta en otro archivo, para que la regla de arriba se pueda probar con un
 * expect (TESTING capa 6).
 */
import { createOrderPayloadSchema } from '@agk/core';
import type { CreateOrderPayload } from '@agk/core';

export interface OperacionCruda {
  op: 'PUT' | 'PATCH' | 'DELETE';
  table: string;
  id: string;
  opData?: Record<string, unknown> | null;
}

/**
 * Las tablas que SOLO entran por RPC. La lista es el espejo exacto de las que
 * no tienen policy de INSERT en la migracion de RLS; si alguna se agrega alla y
 * no aca, esta capa la dejaria pasar y el rechazo llegaria del servidor — o
 * peor, pasaria a medias.
 */
export const TABLAS_DE_DINERO = [
  'orders',
  'order_items',
  'order_payments',
  'order_discounts',
  'order_status_history',
  'cash_shifts',
  'cash_movements'
] as const;

const esDeDinero = (tabla: string): boolean =>
  (TABLAS_DE_DINERO as readonly string[]).includes(tabla);

export type Trabajo =
  /** Una orden entera, lista para `create_order`. */
  | { tipo: 'orden'; ordenId: string; payload: CreateOrderPayload }
  /** Catalogo y demas: van por CRUD normal, como cualquier tabla. */
  | { tipo: 'crudo'; operacion: OperacionCruda };

export interface Rechazo {
  operacion: OperacionCruda;
  /** Por que no se puede subir. Va al buzon con esto escrito (README 5.11). */
  motivo: string;
}

export interface Agrupado {
  trabajos: Trabajo[];
  /** Lo que no se puede subir y NO se reintenta en un bucle: va al buzon. */
  rechazos: Rechazo[];
}

/** Lee un campo del opData sin repetir el cast en cada linea. */
const leer = (d: Record<string, unknown> | null | undefined, campo: string): unknown =>
  d?.[campo];

const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const entero = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));

/**
 * Rearma las ordenes y separa lo que va por CRUD.
 *
 * Lo que NO hace, a proposito: no valida contra el catalogo ni consulta nada.
 * Lo unico que revisa son los invariantes de dinero, y esos ya los sabe
 * `createOrderPayloadSchema` — que es el MISMO schema que corre en el RPC.
 */
export function agrupar(operaciones: readonly OperacionCruda[]): Agrupado {
  const trabajos: Trabajo[] = [];
  const rechazos: Rechazo[] = [];

  // Se junta primero y se decide despues: las lineas pueden llegar antes que su
  // cabecera, y ordenar por tabla seria confiar en un orden que nadie promete.
  const cabeceras = new Map<string, Record<string, unknown>>();
  const lineas = new Map<string, Record<string, unknown>[]>();
  const pagos = new Map<string, Record<string, unknown>[]>();
  const descuentos = new Map<string, Record<string, unknown>[]>();

  const agregar = (
    donde: Map<string, Record<string, unknown>[]>,
    ordenId: string,
    fila: Record<string, unknown>
  ): void => {
    const lista = donde.get(ordenId) ?? [];
    lista.push(fila);
    donde.set(ordenId, lista);
  };

  for (const operacion of operaciones) {
    const { op, table, id, opData } = operacion;

    if (!esDeDinero(table)) {
      // Catalogo, promociones, la cola. Van tal cual.
      trabajos.push({ tipo: 'crudo', operacion });
      continue;
    }

    // Una orden no se borra ni se parchea desde la cola: se anula, y eso es
    // otra operacion con su propia clave de idempotencia (README 5.12 y 5.17).
    if (op !== 'PUT') {
      rechazos.push({
        operacion,
        motivo: `'${op}' sobre ${table}: las tablas de dinero solo se escriben por RPC`
      });
      continue;
    }

    const d = opData ?? {};
    switch (table) {
      case 'orders':
        cabeceras.set(id, { ...d, id });
        break;
      case 'order_items':
        agregar(lineas, texto(leer(d, 'order_id')), { ...d, id });
        break;
      case 'order_payments':
        agregar(pagos, texto(leer(d, 'order_id')), { ...d, id });
        break;
      case 'order_discounts':
        agregar(descuentos, texto(leer(d, 'order_id')), { ...d, id });
        break;
      default:
        // order_status_history, cash_shifts, cash_movements: cada una tiene su
        // propio RPC y llegan en F2/F5. Hasta entonces se rechazan en vez de
        // subirse mal, porque subirlas mal es dinero escrito a medias.
        rechazos.push({
          operacion,
          motivo: `${table} todavia no tiene su RPC: no se sube por CRUD`
        });
    }
  }

  // --- Las lineas sueltas -----------------------------------------------------
  // Una linea sin su cabecera en la MISMA transaccion es una orden partida, que
  // es justo lo que §5.1 no permite. No se sube a medias: va al buzon.
  // Y cada una vuelve con SU tabla. Iban todas como 'order_items' porque los
  // tres mapas se recorrian juntos: un pago huerfano quedaba anotado en el
  // buzon como si fuera una linea de la orden. El buzon existe para reenviar a
  // mano (README 5.11), y no se puede reenviar lo que esta mal nombrado.
  const HUERFANAS = [
    ['order_items', lineas],
    ['order_payments', pagos],
    ['order_discounts', descuentos]
  ] as const;

  for (const [tabla, donde] of HUERFANAS) {
    for (const [ordenId, sueltas] of donde) {
      if (cabeceras.has(ordenId)) continue;
      for (const fila of sueltas) {
        rechazos.push({
          operacion: { op: 'PUT', table: tabla, id: texto(fila['id']), opData: fila },
          motivo: `pertenece a la orden ${ordenId || '(sin id)'}, que no vino en esta transaccion`
        });
      }
    }
  }

  // --- Y las ordenes completas ------------------------------------------------
  for (const [ordenId, cabecera] of cabeceras) {
    const payload = {
      id: ordenId,
      deviceId: texto(leer(cabecera, 'device_id')),
      seq: entero(leer(cabecera, 'seq')),
      orderSource: leer(cabecera, 'order_source'),
      orderType: leer(cabecera, 'order_type'),
      status: leer(cabecera, 'status') ?? 'pending',
      ...(leer(cabecera, 'customer_name') == null
        ? {}
        : { customerName: texto(leer(cabecera, 'customer_name')) }),
      subtotal: entero(leer(cabecera, 'subtotal')),
      discountTotal: entero(leer(cabecera, 'discount_total')),
      taxTotal: 0,
      total: entero(leer(cabecera, 'total')),
      businessDay: texto(leer(cabecera, 'business_day')),
      employeeId: texto(leer(cabecera, 'employee_id')),
      ...(leer(cabecera, 'shift_id') == null
        ? {}
        : { shiftId: texto(leer(cabecera, 'shift_id')) }),
      createdAt: texto(leer(cabecera, 'created_at')),
      // PARA F4: la pantalla que escriba la orden tiene que sellar esta
      // columna con `offsetConocido()` de electron/clockOffset.ts. Aca solo se
      // copia lo que traiga la fila; si la pantalla no lo escribe, sube null y
      // esas ordenes quedan sin forma de saber si su hora era buena — que es
      // justo el caso que el README 5.5 pide poder identificar y recalcular.
      clockOffsetMs:
        leer(cabecera, 'clock_offset_ms') == null
          ? null
          : entero(leer(cabecera, 'clock_offset_ms')),
      // En la replica el jsonb viaja como texto. Sin esto la orden llegaba con
      // ticket_document en null y Postgres la rechazaba con 23502 — que es como
      // aparecio: recien al mandarla de verdad, porque el schema no lo pedia.
      ticketDocument: leerJsonObjeto(leer(cabecera, 'ticket_document')),

      items: (lineas.get(ordenId) ?? []).map((l) => ({
        id: texto(l['id']),
        productId: texto(l['product_id']),
        qty: entero(l['qty']),
        unitPrice: entero(l['unit_price']),
        // En la replica el JSON viaja como texto: aca vuelve a ser objeto.
        variantSelection: leerJson(l['variant_selection']),
        ...(l['notes'] == null ? {} : { notes: texto(l['notes']) }),
        lineTotal: entero(l['line_total'])
      })),
      payments: (pagos.get(ordenId) ?? []).map((p) => ({
        id: texto(p['id']),
        method: p['method'],
        amount: entero(p['amount']),
        ...(p['reference_number'] == null
          ? {}
          : { referenceNumber: texto(p['reference_number']) })
      })),
      discounts: (descuentos.get(ordenId) ?? []).map((x) => ({
        id: texto(x['id']),
        ...(x['order_item_id'] == null
          ? {}
          : { orderItemId: texto(x['order_item_id']) }),
        kind: x['kind'],
        value: entero(x['value']),
        reason: x['reason'],
        amount: entero(x['amount']),
        appliedBy: texto(x['applied_by']),
        ...(x['promotion_id'] == null ? {} : { promotionId: texto(x['promotion_id']) })
      }))
    };

    // EL MISMO schema que valida el RPC, corriendo ANTES de encolar. Una orden
    // que el servidor va a rechazar se reintentaria para siempre y nunca
    // llegaria: una venta cobrada que solo existe en esa PC (README 5.11).
    const leido = createOrderPayloadSchema.safeParse(payload);
    if (!leido.success) {
      rechazos.push({
        operacion: { op: 'PUT', table: 'orders', id: ordenId, opData: cabecera },
        motivo: `la orden no cumple sus invariantes: ${leido.error.issues
          .map((i) => i.message)
          .join('; ')}`
      });
      continue;
    }

    trabajos.push({ tipo: 'orden', ordenId, payload: leido.data });
  }

  return { trabajos, rechazos };
}

/** El JSON de la replica llega como texto; si viene roto, se trata como vacio. */
function leerJson(valor: unknown): unknown {
  if (typeof valor !== 'string') return valor ?? [];
  try {
    return JSON.parse(valor);
  } catch {
    return [];
  }
}

/** Lo mismo, pero para un objeto: un ticket roto no es una lista vacia. */
function leerJsonObjeto(valor: unknown): unknown {
  const leido = leerJson(valor);
  return typeof leido === 'object' && leido !== null && !Array.isArray(leido) ? leido : {};
}
