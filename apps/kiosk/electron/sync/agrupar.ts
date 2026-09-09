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
  cambioDeEstadoPayloadSchema,
  cashMovementPayloadSchema,
  closeShiftPayloadSchema,
  createOrderPayloadSchema,
  openShiftPayloadSchema,
  settleOrderPayloadSchema
} from '@agk/core';
import type {
  CambioDeEstadoPayload,
  CashMovementPayload,
  CloseShiftPayload,
  CreateOrderPayload,
  OpenShiftPayload,
  SettleOrderPayload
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
 * LAS SEIS PUERTAS A LAS TABLAS DE DINERO.
 *
 * Una por operacion y no una generica, porque cada una tiene su invariante y
 * su idempotencia. Todas devuelven `alreadyExisted` ante un reenvio, que el
 * cliente trata como exito (lista corta n.o 9).
 */
export type FuncionRpc =
  | 'create_order'
  | 'settle_order'
  | 'change_order_status'
  | 'open_shift'
  | 'close_shift'
  | 'add_cash_movement';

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
      funcion: 'settle_order';
      tabla: 'orders';
      id: string;
      payload: SettleOrderPayload;
    }
  | {
      tipo: 'rpc';
      funcion: 'change_order_status';
      tabla: 'orders';
      id: string;
      payload: CambioDeEstadoPayload;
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
 * UN CAMPO OPCIONAL, SOLO SI DE VERDAD VINO.
 *
 * `texto(undefined)` da `''`, y un `''` en un uuid opcional NO es "no vino":
 * es un uuid invalido, y hace rechazar el payload entero — o sea que una
 * columna que falta convertiria la operacion en un elemento del buzon en vez
 * de dejar que el servidor caiga a su valor por omision.
 */
const siVino = (v: unknown, clave: string): Record<string, string> =>
  typeof v === 'string' && v !== '' ? { [clave]: v } : {};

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

  /*
   * UN CAMBIO DE ESTADO LLEGA EN TRES FILAS, no en una.
   *
   *   el rastro       INSERT en order_status_history   (su id ES la idempotencia)
   *   el parche       UPDATE de orders                 (trae el motivo al anular)
   *   la devolucion   INSERT en cash_movements payout  (solo si se pago en efectivo)
   *
   * Se juntan y se arma UNA llamada a `change_order_status`. Subirlas por
   * separado seria tres llamadas que se pueden cortar entre medio: una orden
   * anulada sin devolver la plata, o la plata devuelta dos veces.
   */
  const rastros = new Map<string, Record<string, unknown>>();
  const parches = new Map<string, Record<string, unknown>>();
  const devoluciones = new Map<string, Record<string, unknown>>();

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
            openingBreakdown: leerJson(leer(d, 'opening_breakdown')),
            /* QUIEN LO ELIGIO EN LA PANTALLA. La fila local ya lo trae —o trae
               la sesion, que es donde cae cuando nadie eligio— y de aca sube
               tal cual. Sacarlo de la sesion de sync seria peor que no
               mandarlo: el motor sube cuando hay red, que puede ser a la
               mañana siguiente y con otra persona en la caja. */
            ...siVino(leer(d, 'opened_by'), 'openedBy')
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
            closingBreakdown: leerJson(leer(d, 'closing_breakdown')),
            /* Lo mismo que en la apertura. Ver ahi arriba. */
            ...siVino(leer(d, 'closed_by'), 'closedBy')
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
      /*
       * LA DEVOLUCION DE UNA ANULACION NO ES UN MOVIMIENTO SUELTO.
       *
       * Un `payout` con `order_id` lo escribe la anulacion, y quien lo sube es
       * `change_order_status` — que lo hace en la MISMA transaccion en que
       * anula. Mandarlo aparte por `add_cash_movement` dejaria el caso de la
       * plata devuelta con la orden todavia cobrada.
       *
       * Se aparta y se decide al final: si en esta tanda no vino ninguna
       * anulacion para esa orden, sigue por su camino de siempre.
       */
      if (op === 'PUT' && leer(d, 'kind') === 'payout' && leer(d, 'order_id') != null) {
        devoluciones.set(texto(leer(d, 'order_id')), { ...d, id });
        continue;
      }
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
    /*
     * EL UNICO PATCH QUE SE ACEPTA EN UNA TABLA DE DINERO: el estado de una
     * orden. Y solo esas tres columnas.
     *
     * Cualquier otra —el total, la fecha, el empleado— es una venta reescrita
     * despues de cobrada, que es exactamente lo que "las tablas de dinero solo
     * se escriben por RPC" existe para impedir. El estado se deja pasar porque
     * tiene su propio RPC, con su tabla de transiciones y su rastro.
     */
    if (op === 'PATCH' && table === 'orders') {
      const columnas = Object.keys(d).filter((c) => c !== 'id');
      const permitidas = ['status', 'cancelled_by', 'cancel_reason'];
      const deMas = columnas.filter((c) => !permitidas.includes(c));
      if (deMas.length > 0 || columnas.length === 0) {
        rechazos.push({
          operacion,
          motivo:
            deMas.length > 0
              ? `PATCH sobre orders toca ${deMas.join(', ')}: una venta cobrada no se reescribe`
              : 'PATCH sobre orders sin ninguna columna'
        });
        continue;
      }
      parches.set(id, { ...d, id });
      continue;
    }

    // Una orden no se borra: se anula, y eso es otra operacion con su propia
    // clave de idempotencia (README 5.12 y 5.17).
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
        /*
         * order_status_history. Su id ES la clave de idempotencia del cambio
         * (README 5.17): en un UPDATE no nace ningun id nuevo, y sin uno el
         * reintento de una anulacion devolveria la plata dos veces.
         *
         * OJO: la orden RECIEN CREADA no lleva fila de rastro. Esa la escribe
         * `create_order` del lado del servidor; una local llegaria duplicada
         * al bajar. Lo cuida un test.
         */
        rastros.set(texto(leer(d, 'order_id')), { ...d, id });
    }
  }

  // --- Los cambios de estado --------------------------------------------------
  for (const [ordenId, rastro] of rastros) {
    // Una orden nueva no lleva rastro local: lo escribe `create_order` del otro
    // lado. Si vinieran los dos, la fila llegaria duplicada al bajar.
    if (cabeceras.has(ordenId)) {
      rechazos.push({
        operacion: { op: 'PUT', table: 'order_status_history', id: texto(rastro['id']), opData: rastro },
        motivo: 'una orden recien creada no escribe su propio rastro: lo hace create_order'
      });
      continue;
    }

    const parche = parches.get(ordenId);
    const devolucion = devoluciones.get(ordenId);
    const estado = leer(rastro, 'status');

    const cambio = leerPayload(
      cambioDeEstadoPayloadSchema,
      {
        id: texto(rastro['id']),
        orderId: ordenId,
        status: estado,
        changedAt: texto(leer(rastro, 'changed_at')),
        /*
         * QUIEN LO HIZO viaja desde la fila del rastro, que ya lo tiene: es la
         * misma columna que se escribio en la replica, no un dato que este
         * modulo elija. Sacarlo de la sesion de sync seria peor que no
         * mandarlo — el motor sube cuando hay red, que puede ser horas
         * despues y con otra persona en la caja.
         */
        changedBy: texto(leer(rastro, 'changed_by')),
        ...(parche === undefined || leer(parche, 'cancel_reason') == null
          ? {}
          : { reason: texto(leer(parche, 'cancel_reason')) }),
        ...(devolucion === undefined ? {} : { payoutId: texto(devolucion['id']) })
      },
      { op: 'PUT', table: 'order_status_history', id: texto(rastro['id']), opData: rastro },
      'el cambio de estado no cumple su contrato',
      rechazos
    );

    if (cambio !== null) {
      trabajos.push({
        tipo: 'rpc',
        funcion: 'change_order_status',
        tabla: 'orders',
        id: ordenId,
        payload: cambio
      });
    }
    parches.delete(ordenId);
    devoluciones.delete(ordenId);
  }

  // Un parche de estado SIN su fila de rastro es un cambio sin idempotencia: el
  // reintento no tendria como saber que ya paso.
  for (const [ordenId, parche] of parches) {
    rechazos.push({
      operacion: { op: 'PATCH', table: 'orders', id: ordenId, opData: parche },
      motivo: 'un cambio de estado sin su fila de order_status_history no se puede reintentar'
    });
  }

  // Y una devolucion cuya anulacion no vino en esta tanda vuelve a su camino de
  // siempre: es un movimiento de caja como cualquier otro.
  for (const [, devolucion] of devoluciones) {
    const movimiento = leerPayload(
      cashMovementPayloadSchema,
      {
        id: texto(devolucion['id']),
        shiftId: texto(leer(devolucion, 'shift_id')),
        kind: leer(devolucion, 'kind'),
        amount: entero(leer(devolucion, 'amount')),
        reason: texto(leer(devolucion, 'reason')),
        orderId: texto(leer(devolucion, 'order_id')),
        createdAt: texto(leer(devolucion, 'created_at'))
      },
      { op: 'PUT', table: 'cash_movements', id: texto(devolucion['id']), opData: devolucion },
      'el movimiento de caja no cumple su contrato',
      rechazos
    );
    if (movimiento !== null) {
      trabajos.push({
        tipo: 'rpc',
        funcion: 'add_cash_movement',
        tabla: 'cash_movements',
        id: texto(devolucion['id']),
        payload: movimiento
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

  /* --- UN PAGO SIN SU ORDEN ES UN COBRO, NO UNA ORDEN PARTIDA -------------
   *
   * Hasta acá `order_payments` estaba en la lista de arriba y un pago huerfano
   * iba al buzon con "pertenece a la orden X, que no vino en esta
   * transaccion". Con las cuentas abiertas eso deja de ser cierto: cobrar una
   * cuenta escribe pagos sobre una orden que se creo HORAS ANTES, y su
   * cabecera no tiene por que volver a pasar.
   *
   * Una linea o un descuento huerfano siguen siendo un rechazo, y la
   * diferencia no es un capricho: las lineas de una orden se escriben UNA vez,
   * con la orden, en la misma transaccion (§5.1). Los pagos no — una cuenta
   * los recibe despues, y esa es toda la funcion que tiene.
   *
   * QUIEN COMPRUEBA QUE ESTO CIERRA. Acá no se puede: `agrupar` es pura, no
   * consulta la replica, y no hay forma de saber el total de una orden que no
   * vino. Lo comprueban los dos lados que SI pueden — `cobrarCuenta` contra la
   * replica antes de encolar, y `settle_order` contra la fila, que exige
   * `Σ pagos == total` y aborta si no. Un pago que de verdad fuera el pedazo de
   * una orden rota no se cuela: cae en el "esa cuenta no existe" del RPC y va
   * al buzon con el motivo escrito, que es donde tenia que terminar.
   */
  for (const [ordenId, sueltos] of pagos) {
    if (cabeceras.has(ordenId)) continue;

    const cobro = leerPayload(
      settleOrderPayloadSchema,
      {
        id: ordenId,
        payments: sueltos.map((p) => ({
          id: texto(p['id']),
          method: p['method'],
          amount: entero(p['amount']),
          ...(p['reference_number'] == null
            ? {}
            : { referenceNumber: texto(p['reference_number']) })
        }))
      },
      {
        op: 'PUT',
        table: 'order_payments',
        id: texto(sueltos[0]?.['id'] ?? ''),
        opData: sueltos[0] ?? null
      },
      'el cobro de la cuenta no cumple su contrato',
      rechazos
    );

    if (cobro !== null) {
      trabajos.push({
        tipo: 'rpc',
        funcion: 'settle_order',
        tabla: 'orders',
        id: ordenId,
        payload: cobro
      });
    }
  }

  // --- Y las ordenes completas ------------------------------------------------
  for (const [ordenId, cabecera] of cabeceras) {
    /* LA BANDERA DE CUENTA ABIERTA, Y POR QUE ACA SE DEDUCE.
     *
     * `orders` no tiene columna `abierta` —ni la va a tener: seria una segunda
     * definicion de "pagada", y la que se queda vieja—. Asi que lo unico que
     * llega a esta capa es la evidencia: la orden viene sin un solo pago.
     *
     * Deducirlo acá no afloja nada, porque el permiso ya se pidio ANTES y en
     * el unico sitio que puede escribir estas filas. `nuevaOrdenSchema` exige
     * la bandera explicita de la pantalla, y `crearOrden` valida el agregado
     * con `createOrderPayloadSchema` —que rechaza una orden sin pagos que no
     * la traiga— antes de tocar la replica. Una orden en cero que nadie pidio
     * no llega a existir en SQLite, asi que no puede llegar acá.
     *
     * Lo que esta capa hace es TRANSPORTAR esa decision, no tomarla. Y el
     * servidor la vuelve a comprobar por su cuenta: con la bandera exige cero
     * pagos exactos, sin ella exige el total exacto. Ninguno de los tres
     * eslabones se la cree solo. */
    const sinUnSoloPago = (pagos.get(ordenId) ?? []).length === 0;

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
      ...(sinUnSoloPago ? { abierta: true } : {}),
      /* LA CUENTA A LA QUE PERTENECE, si esta orden es otra ronda. Se copia de
         la fila y no se deduce de nada: la primera ronda la tiene nula porque
         la cuenta ES ella, y eso ya viene decidido desde la pantalla. */
      ...(leer(cabecera, 'tab_id') == null ? {} : { tabId: texto(leer(cabecera, 'tab_id')) }),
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
