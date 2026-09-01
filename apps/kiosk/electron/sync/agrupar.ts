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
import type { ZodType } from 'zod';
import {
  cashMovementPayloadSchema,
  closeShiftPayloadSchema,
  createOrderPayloadSchema,
  openShiftPayloadSchema
} from '@agk/core';
import type {
  CashMovementPayload,
  CloseShiftPayload,
  CreateOrderPayload,
  OpenShiftPayload
} from '@agk/core';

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

/**
 * LAS CUATRO PUERTAS A LAS TABLAS DE DINERO.
 *
 * Una por operacion y no una generica, porque cada una tiene su invariante y
 * su idempotencia. Todas devuelven `alreadyExisted` ante un reenvio, que el
 * cliente trata como exito (lista corta n.o 9).
 */
export type FuncionRpc = 'create_order' | 'open_shift' | 'close_shift' | 'add_cash_movement';

/**
 * Lo que sale de agrupar: llamadas listas para hacer.
 *
 * `rpc` y `crudo` y nada mas. Antes habia un `tipo: 'orden'` con su propio
 * campo `ordenId`, y agregarle uno por cada operacion de caja habria dejado el
 * conector con cuatro ramas casi iguales — que es como un archivo que dice ser
 * "corto a proposito" deja de serlo.
 */
export type Trabajo =
  | {
      tipo: 'rpc';
      funcion: 'create_order';
      tabla: 'orders';
      id: string;
      payload: CreateOrderPayload;
    }
  | {
      tipo: 'rpc';
      funcion: 'open_shift';
      tabla: 'cash_shifts';
      id: string;
      payload: OpenShiftPayload;
    }
  | {
      tipo: 'rpc';
      funcion: 'close_shift';
      tabla: 'cash_shifts';
      id: string;
      payload: CloseShiftPayload;
    }
  | {
      tipo: 'rpc';
      funcion: 'add_cash_movement';
      tabla: 'cash_movements';
      id: string;
      payload: CashMovementPayload;
    }
  /** Catalogo y demas: van por CRUD normal, como cualquier tabla. */
  | { tipo: 'crudo'; operacion: OperacionCruda };

export interface Rechazo {
  operacion: OperacionCruda;
  /** Por que no se puede subir. Va al buzon con esto escrito (README 5.11). */
  motivo: string;
  /**
   * EL AGREGADO QUE SE IBA A MANDAR, cuando el rechazo lo produjo el servidor.
   *
   * Sin esto el buzon no sirve para lo unico que existe: reenviar a mano. Una
   * orden rechazada llega a la cola partida en seis filas, y el conector la
   * rearma antes de tocar la red; si al buzon solo va el id, esas seis filas ya
   * salieron de la cola y el agregado no esta en ninguna parte.
   *
   * Fue exactamente el estado del buzon hasta que alguien intento reenviar.
   */
  rpc?: { funcion: FuncionRpc; payload: unknown };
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

/**
 * QUE CAMPOS LE FALTAN. Y por que hay que preguntarlo antes de convertir nada.
 *
 * `entero(undefined)` da 0 y `leerJson(undefined)` da [], y como [] suma 0, un
 * cierre al que le faltara el monto contado VALIDABA: cerraba la caja
 * declarando cero colones contados, con una diferencia enorme y permanente
 * —lista corta n.o 15, un turno cerrado no cambia de numero nunca mas—.
 *
 * El motor manda en un PATCH solo las columnas que cambiaron, asi que "el campo
 * no vino" es un estado que existe de verdad y no una hipotesis. Un cero
 * DECLARADO sigue siendo valido: abrir con la caja vacia es legitimo. Lo que no
 * puede pasar es que la ausencia se lea como un cero.
 */
const camposQueFaltan = (
  d: Record<string, unknown>,
  necesarios: readonly string[]
): string[] => necesarios.filter((campo) => leer(d, campo) == null);
const entero = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));

/**
 * Valida contra el MISMO schema que corre en el RPC, y si no cuadra lo manda al
 * buzon con el motivo escrito.
 *
 * Que el rechazo pase por aca y no llegue del servidor no es cosmetico: una
 * operacion que el servidor va a rechazar se reintentaria para siempre y nunca
 * llegaria — una venta cobrada que solo existe en esa PC (README 5.11).
 */
function leerPayload<T>(
  schema: ZodType<T>,
  crudo: unknown,
  operacion: OperacionCruda,
  que: string,
  rechazos: Rechazo[]
): T | null {
  const leido = schema.safeParse(crudo);
  if (leido.success) return leido.data;
  rechazos.push({
    operacion,
    motivo: que + ': ' + leido.error.issues.map((i) => i.message).join('; ')
  });
  return null;
}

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
      /**
       * UN BORRADO NO SE SUBE NUNCA, Y NO POR PRUDENCIA.
       *
       * NINGUNA tabla de `public` tiene policy de DELETE — ni el catalogo, ni
       * las promociones, ni el dinero. La ausencia ES la regla, y esta escrita
       * en la migracion `arreglos_de_la_revision`: un producto borrado de
       * verdad no le llega jamas a una replica que estaba desconectada, asi
       * que se apaga con `deleted_at` en vez de borrarse.
       *
       * Lo que pasaba sin esto es peor que un error, porque no se ve. Probado
       * contra dev, no deducido:
       *
       *     DELETE /rest/v1/products?id=eq.<id>   ->  204
       *     GET    /rest/v1/products?id=eq.<id>   ->  [{ ... sigue ahi }]
       *
       * RLS no rechaza un DELETE que no puede hacer: lo FILTRA. Cero filas
       * borradas es un 204 igual de contento que uno que borro. El conector lo
       * daba por bueno, completaba la transaccion, y la fila —que ya no estaba
       * en la replica— volvia a bajar en la siguiente sincronizacion. El
       * producto reaparecia solo, sin una linea en el log.
       */
      if (op === 'DELETE') {
        rechazos.push({
          operacion,
          motivo: `DELETE sobre ${table}: nada se borra de verdad, se apaga con deleted_at`
        });
        continue;
      }

      // Catalogo, promociones, la cola. Van tal cual.
      trabajos.push({ tipo: 'crudo', operacion });
      continue;
    }

    const d = opData ?? {};

    // --- La caja: cada operacion es UNA llamada, no se agrupa nada ---------
    // Una orden llega partida en seis filas y hay que rearmarla; un turno es
    // una fila y ya. Lo unico que hay que decidir es cual de las tres puertas.
    if (table === 'cash_shifts') {
      // PUT es la apertura —la fila nace— y PATCH con closed_at es el cierre.
      // La distincion la da el motor de sync sin que nadie se la pida: el
      // cierre es un UPDATE sobre la fila que ya existe.
      if (op === 'PUT') {
        const sinCampo = camposQueFaltan(d, ['opened_at', 'opening_amount', 'opening_breakdown']);
        if (sinCampo.length > 0) {
          rechazos.push({
            operacion,
            motivo: `a la apertura de caja le faltan campos: ${sinCampo.join(', ')}`
          });
          continue;
        }
        const apertura = leerPayload(
          openShiftPayloadSchema,
          {
            id,
            openedAt: texto(leer(d, 'opened_at')),
            openingAmount: entero(leer(d, 'opening_amount')),
            openingBreakdown: leerJson(leer(d, 'opening_breakdown'))
          },
          operacion,
          'la apertura de caja no cumple su contrato',
          rechazos
        );
        if (apertura !== null) {
          trabajos.push({
            tipo: 'rpc',
            funcion: 'open_shift',
            tabla: 'cash_shifts',
            id,
            payload: apertura
          });
        }
      } else if (op === 'PATCH' && leer(d, 'closed_at') != null) {
        // expected_amount, cash_sales y movements_total pueden venir en el
        // parche si la pantalla los calculo para mostrarlos. NO se mandan: los
        // calcula el servidor con las ordenes que existen alla, y el schema
        // los descarta. Ver el comentario de close_shift en la migracion.
        const sinCampo = camposQueFaltan(d, ['counted_amount', 'closing_breakdown']);
        if (sinCampo.length > 0) {
          rechazos.push({
            operacion,
            motivo: `al cierre de caja le faltan campos: ${sinCampo.join(', ')}`
          });
          continue;
        }
        const cierre = leerPayload(
          closeShiftPayloadSchema,
          {
            id,
            closedAt: texto(leer(d, 'closed_at')),
            countedAmount: entero(leer(d, 'counted_amount')),
            closingBreakdown: leerJson(leer(d, 'closing_breakdown'))
          },
          operacion,
          'el cierre de caja no cumple su contrato',
          rechazos
        );
        if (cierre !== null) {
          trabajos.push({
            tipo: 'rpc',
            funcion: 'close_shift',
            tabla: 'cash_shifts',
            id,
            payload: cierre
          });
        }
      } else {
        // Un PATCH que no cierra nada, o un DELETE. Un turno no se borra ni se
        // retoca: su expected_amount ya es un numero que el dueno leyo
        // (README 5.6, regla 3).
        rechazos.push({
          operacion,
          motivo: op + ' sobre cash_shifts: solo abrir (PUT) y cerrar (PATCH con closed_at)'
        });
      }
      continue;
    }

    if (table === 'cash_movements') {
      if (op !== 'PUT') {
        rechazos.push({
          operacion,
          motivo: op + ' sobre cash_movements: un movimiento no se edita, se compensa con otro'
        });
        continue;
      }
      const sinCampo = camposQueFaltan(d, ['shift_id', 'kind', 'amount', 'reason', 'created_at']);
      if (sinCampo.length > 0) {
        rechazos.push({
          operacion,
          motivo: `al movimiento de caja le faltan campos: ${sinCampo.join(', ')}`
        });
        continue;
      }
      const movimiento = leerPayload(
        cashMovementPayloadSchema,
        {
          id,
          shiftId: texto(leer(d, 'shift_id')),
          kind: leer(d, 'kind'),
          amount: entero(leer(d, 'amount')),
          reason: texto(leer(d, 'reason')),
          ...(leer(d, 'order_id') == null ? {} : { orderId: texto(leer(d, 'order_id')) }),
          createdAt: texto(leer(d, 'created_at'))
        },
        operacion,
        'el movimiento de caja no cumple su contrato',
        rechazos
      );
      if (movimiento !== null) {
        trabajos.push({
          tipo: 'rpc',
          funcion: 'add_cash_movement',
          tabla: 'cash_movements',
          id,
          payload: movimiento
        });
      }
      continue;
    }

    // --- Y las ordenes, que si se agrupan ---------------------------------
    // Una orden no se borra ni se parchea desde la cola: se anula, y eso es
    // otra operacion con su propia clave de idempotencia (README 5.12 y 5.17).
    if (op !== 'PUT') {
      rechazos.push({
        operacion,
        motivo: `'${op}' sobre ${table}: las tablas de dinero solo se escriben por RPC`
      });
      continue;
    }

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
        // Solo queda order_status_history. Avanzar y anular son operaciones
        // aparte, cada una con su clave de idempotencia (README 5.17), y
        // llegan con el tablero de ordenes en F4. Hasta entonces se rechaza en
        // vez de subirse mal, porque subirla mal es dinero escrito a medias.
        //
        // OJO PARA F4: la orden escrita en local NO tiene que incluir su fila
        // de order_status_history — create_order la escribe del lado del
        // servidor. Una local se rechazaria aca y ademas llegaria duplicada al
        // bajar.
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

    trabajos.push({
      tipo: 'rpc',
      funcion: 'create_order',
      tabla: 'orders',
      id: ordenId,
      payload: leido.data
    });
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
