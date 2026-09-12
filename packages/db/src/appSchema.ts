/**
 * EL SCHEMA DE LA REPLICA LOCAL.
 *
 * EL SCHEMA LOCAL NO ES NUESTRO (README 5.3). El motor de sync ofrece tres
 * tipos —`text`, `integer`, `real`— y nada mas: sin NOT NULL, sin claves
 * foraneas, sin ON DELETE CASCADE. La integridad la garantiza Postgres.
 *
 * > Consecuencia directa: los schemas Zod de @agk/core dejan de ser
 * > opcionales. Son la unica validacion que queda entre el usuario y los datos.
 *
 * TODO MONTO ES `integer` Y NUNCA `real`. `real` es punto flotante de 64 bits
 * —el tipo donde 0.1 + 0.2 !== 0.3—, y ahi `Σ pagos == total` dejaria de ser
 * una igualdad para volverse una aproximacion. Lo cuida el test de paridad.
 *
 * `id` NO se declara: el motor lo da por sentado como clave primaria de texto
 * en toda tabla. Declararlo es un error, y por eso el chequeo de paridad lo
 * excluye a proposito en vez de reclamarlo.
 *
 * La forma —COLUMNAS como dato plano, y el Schema construido a partir de el—
 * existe para que el chequeo de paridad LEA el mismo objeto que usa el motor,
 * en vez de una copia. Una copia es lo que produjo el drift que este archivo
 * viene a evitar (TESTING 4.2).
 */
import { Schema, Table, column } from '@powersync/common';

export type TipoLocal = 'text' | 'integer' | 'real';

/**
 * Las tablas de Postgres que NO se replican, declaradas una por una.
 *
 * Esta lista existe para que el chequeo de paridad distinga "a proposito" de
 * "se me olvido": una tabla que falte y no este aca hace fallar el chequeo.
 * Hoy esta vacia — las quince bajan— y eso tambien es informacion.
 */
export const TABLAS_SOLO_DEL_SERVIDOR: readonly string[] = [];

export const COLUMNAS: Record<string, Record<string, TipoLocal>> = {
  // --- Catalogo -------------------------------------------------------------
  categories: {
    name: 'text',
    sort_order: 'integer',
    is_active: 'integer', // no hay boolean
    deleted_at: 'text'
  },
  products: {
    category_id: 'text',
    name: 'text',
    price: 'integer',
    image_url: 'text',
    is_available: 'integer',
    is_active: 'integer',
    deleted_at: 'text'
  },
  variant_groups: {
    product_id: 'text',
    name: 'text',
    min: 'integer',
    max: 'integer',
    deleted_at: 'text'
  },
  variants: {
    group_id: 'text',
    name: 'text',
    price_delta: 'integer',
    deleted_at: 'text'
  },

  // --- Empleados ------------------------------------------------------------
  /**
   * `pin_hash` baja a la PC, y es a proposito: sin los hashes en local no hay
   * login sin red (README 5.8, `offlineAuth.ts`), y un POS que no deja entrar
   * durante un corte no sirve para nada. Son hashes, no PIN — pero conviene
   * saber que estan ahi, porque decide como se eligen el algoritmo y su costo.
   */
  employees: {
    name: 'text',
    role: 'text',
    pin_hash: 'text',
    is_active: 'integer',
    deleted_at: 'text'
  },

  // --- Ordenes --------------------------------------------------------------
  orders: {
    device_id: 'text',
    seq: 'integer',
    order_source: 'text', // los enum de Postgres bajan como texto
    order_type: 'text',
    status: 'text',
    customer_name: 'text',
    subtotal: 'integer',
    discount_total: 'integer',
    tax_total: 'integer',
    total: 'integer',
    business_day: 'text', // `date` alla; aca no hay tipo fecha
    employee_id: 'text',
    shift_id: 'text',
    created_at: 'text', // ISO-8601 con Z (README 5.5)
    clock_offset_ms: 'integer',
    ticket_document: 'text', // jsonb alla, texto aca
    cancelled_by: 'text',
    cancel_reason: 'text',
    /**
     * LA NOTA DE TODA LA ORDEN, no la de una linea.
     *
     * `order_items.notes` es de la linea —"sin azucar" es de ese cafe— y sigue
     * existiendo. Esta es la del pedido entero: "para las 3pm", "sin cebolla en
     * nada". Sin ella eso terminaba metido en la nota de una linea cualquiera.
     */
    notes: 'text',
    /**
     * LA CUENTA A LA QUE PERTENECE ESTA RONDA: el id de la PRIMERA orden.
     *
     * Nula en la primera, que ES la cuenta. Agregar algo a una cuenta abierta
     * es una orden NUEVA que apunta a esta —una orden escrita no se retoca
     * (README 5.1)— y la lista agrupa por `coalesce(tab_id, id)`.
     */
    tab_id: 'text'
  },
  order_items: {
    order_id: 'text',
    product_id: 'text',
    qty: 'integer',
    unit_price: 'integer',
    variant_selection: 'text',
    notes: 'text',
    line_total: 'integer'
  },
  order_payments: {
    order_id: 'text',
    method: 'text',
    amount: 'integer',
    reference_number: 'text'
  },
  order_discounts: {
    order_id: 'text',
    order_item_id: 'text',
    kind: 'text',
    value: 'integer',
    reason: 'text',
    amount: 'integer',
    applied_by: 'text',
    promotion_id: 'text'
  },
  order_status_history: {
    order_id: 'text',
    status: 'text',
    changed_by: 'text',
    changed_at: 'text'
  },

  // --- Promociones ----------------------------------------------------------
  // El evaluador corre offline como todo lo demas (README 5.16), asi que las
  // promos tienen que estar en la PC.
  promotions: {
    name: 'text',
    active: 'integer',
    starts_at: 'text',
    ends_at: 'text',
    days_of_week: 'text', // integer[] alla; los arreglos bajan serializados
    start_time: 'text',
    end_time: 'text',
    priority: 'integer',
    stackable: 'integer',
    rule: 'text'
  },

  // --- Caja -----------------------------------------------------------------
  cash_shifts: {
    opened_at: 'text',
    opened_by: 'text',
    opening_amount: 'integer',
    opening_breakdown: 'text',
    closed_at: 'text',
    closed_by: 'text',
    counted_amount: 'integer',
    expected_amount: 'integer',
    closing_breakdown: 'text',
    cash_sales: 'integer',
    movements_total: 'integer',
    // Generada en Postgres, columna comun aca: el motor la replica como
    // cualquier valor. Se lee, no se escribe — escribirla en local no la
    // cambiaria alla, porque las tablas de dinero solo entran por RPC.
    difference: 'integer'
  },
  cash_movements: {
    shift_id: 'text',
    kind: 'text',
    amount: 'integer',
    reason: 'text',
    order_id: 'text',
    created_at: 'text'
  },

  // --- Recordatorios --------------------------------------------------------
  // Una nota con hora. `notified` es cuantos de los cuatro avisos ya se
  // mostraron y nunca baja; la insignia NO sale de ahi, se calcula con la fecha
  // y el reloj.
  reminders: {
    title: 'text',
    due_at: 'text',
    notified: 'integer',
    done_at: 'text',
    created_at: 'text',
    created_by: 'text',
    deleted_at: 'text'
  },

  // --- La cola y el buzon ---------------------------------------------------
  // Baja para que Ajustes pueda mostrar los rechazos sin red (README 5.11).
  sync_operations: {
    kind: 'text',
    target_id: 'text',
    payload: 'text',
    attempts: 'integer',
    applied_at: 'text',
    rejected_at: 'text',
    rejection: 'text',
    created_at: 'text'
  }
};

export const AppSchema = new Schema(
  Object.fromEntries(
    Object.entries(COLUMNAS).map(([tabla, columnas]) => [
      tabla,
      new Table(
        Object.fromEntries(
          Object.entries(columnas).map(([nombre, tipo]) => [nombre, column[tipo]])
        )
      )
    ])
  )
);
