-- ============================================================================
-- UNA CUENTA SON VARIAS ORDENES. CADA UNA ES UNA RONDA.
--
-- "Don Beto pidio otra cerveza" no puede reescribir la orden de antes. Una
-- orden se escribe completa y no se retoca (README 5.1): sus lineas viajan con
-- ella en una transaccion, y una linea suelta va al buzon. Eso no es una
-- limitacion que haya que rodear — es lo que hace que una venta escrita sea un
-- documento y no un carrito. Esa orden ya salio a la cocina, ya tiene su
-- ticket impreso y ya esta en los reportes del dia.
--
-- Asi que agregar es una ORDEN NUEVA que apunta a la primera. Es como funciona
-- una comanda de restaurante: la mesa acumula rondas, no se tacha la primera.
--
-- LA PRIMERA RONDA NO LLEVA `tab_id`. La cuenta ES esa orden, asi que su id
-- alcanza como identidad — y no hay que volver a escribirla para "ligarla",
-- que seria un UPDATE sobre una orden ya escrita. La segunda apunta a la
-- primera, la tercera tambien, y se agrupa por `coalesce(tab_id, id)`.
--
-- QUE NO CAMBIA, Y ES LO IMPORTANTE:
--
--   * `settle_order` sigue cobrando UNA orden, exacta. La cuenta se cobra
--     ronda por ronda y el reparto lo hace el cliente (`repartirEntreLasOrdenes`).
--   * `create_order` sigue siendo la unica puerta a las tablas de dinero.
--   * No hay columna `pagada` ni columna `cuenta`: una cuenta abierta sigue
--     siendo una orden cuyos pagos no llegan a su total.
--   * Ninguna fila existente se toca. La columna nace nula y `coalesce` hace
--     que cada orden de antes sea su propia cuenta, que es lo que era.
--
-- QUITAR NO ESTA ACA, y no falta: una ronda equivocada se ANULA, con su motivo,
-- que es el rastro que el negocio necesita. Una cuenta sin pagos se anula con
-- la caja cerrada porque se salta el bloque del payout (README 5.24).
-- ============================================================================

alter table public.orders
  add column if not exists tab_id uuid;

-- LA REFERENCIA ES A OTRA ORDEN, y se comprueba. Sin esto, un `tab_id` mal
-- escrito crea una cuenta fantasma: rondas agrupadas bajo un id que no existe,
-- que no se pueden cobrar juntas porque no hay primera orden.
--
-- Que una ronda suba antes que su cabecera no puede pasar: la cola de sync
-- respeta el orden en que se escribieron, y la cabecera se escribio primero.
-- Si aun asi pasara, el rechazo cae en el buzon con el motivo escrito — que es
-- donde tiene que terminar, y no en una fila colgada de la nada.
alter table public.orders
  drop constraint if exists orders_tab_id_fkey;
alter table public.orders
  add constraint orders_tab_id_fkey
  foreign key (tab_id) references public.orders(id);

-- NADIE ES RONDA DE SI MISMO. Con `tab_id = id`, `coalesce(tab_id, id)` sigue
-- dando el mismo grupo, pero la fila diria a la vez "soy la cuenta" y "soy la
-- continuacion de algo". El cliente lo rechaza tambien; los dos comprueban.
alter table public.orders
  drop constraint if exists orders_tab_id_no_es_ella_misma;
alter table public.orders
  add constraint orders_tab_id_no_es_ella_misma check (tab_id is null or tab_id <> id);

-- El indice es para la agrupacion de la lista de cuentas, que corre cada vez
-- que alguien mira Ordenes. Parcial: las ordenes con `tab_id` son la minoria
-- —la mayoria de las ventas se cobran y punto— asi que un indice sobre toda la
-- tabla seria casi todo nulos.
create index if not exists orders_tab_id_idx on public.orders(tab_id) where tab_id is not null;

comment on column public.orders.tab_id is
  'La cuenta a la que pertenece esta ronda: el id de la PRIMERA orden. Nulo en la primera, '
  'que ES la cuenta. Se agrupa por coalesce(tab_id, id). Solo lo lleva una orden que nace '
  'sin pagos: una venta cobrada no pertenece a ninguna cuenta.';


-- ============================================================================
-- `create_order` acepta `tabId`.
--
-- Se reescribe entera porque `create or replace` no sabe parchear un insert.
-- Lo unico distinto son la columna, su valor, y la comprobacion de abajo.
-- ============================================================================

create or replace function public.create_order(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id             uuid;
  v_employee       uuid;
  v_quien          uuid;
  v_status         text;
  v_subtotal       integer;
  v_discount_total integer;
  v_total          integer;
  v_suma_lineas    integer;
  v_suma_dctos     integer;
  v_suma_pagos     integer;
  v_linea_mala     record;
  v_abierta        boolean;
  v_tab            uuid;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id       := (payload->>'id')::uuid;
  v_employee := (payload->>'employeeId')::uuid;

  if v_employee is distinct from v_quien then
    raise exception 'la orden dice ser de otro empleado' using errcode = '42501';
  end if;

  v_status := coalesce(payload->>'status', 'pending');

  if v_status <> 'pending' then
    raise exception
      'una orden se crea en pending, no en %. Avanzar y anular son operaciones aparte (README 5.20)',
      v_status
      using errcode = '23514';
  end if;

  -- LA BANDERA. `is true` y no `= true`: un payload sin el campo da NULL, y
  -- NULL tiene que significar "no, esta es una venta normal" y no "quien sabe".
  v_abierta        := (payload->>'abierta')::boolean is true;
  v_tab            := nullif(payload->>'tabId', '')::uuid;
  v_subtotal       := (payload->>'subtotal')::integer;
  v_discount_total := coalesce((payload->>'discountTotal')::integer, 0);
  v_total          := (payload->>'total')::integer;

  -- UNA VENTA COBRADA NO PERTENECE A NINGUNA CUENTA. Colgada de una, su plata
  -- se contaria dos veces: una en la venta del dia y otra en el total de la
  -- cuenta que alguien va a ir a cobrar. El cliente lo rechaza tambien.
  if v_tab is not null and not v_abierta then
    raise exception 'solo una cuenta abierta puede ser la ronda de otra'
      using errcode = '23514';
  end if;

  insert into public.orders (
    id, device_id, seq, order_source, order_type, status, customer_name,
    subtotal, discount_total, tax_total, total,
    business_day, employee_id, shift_id, created_at, clock_offset_ms,
    ticket_document, tab_id
  )
  values (
    v_id,
    payload->>'deviceId',
    (payload->>'seq')::integer,
    (payload->>'orderSource')::"OrderSource",
    (payload->>'orderType')::"OrderType",
    'pending'::"OrderStatus",
    payload->>'customerName',
    v_subtotal,
    v_discount_total,
    0,
    v_total,
    (payload->>'businessDay')::date,
    v_employee,
    nullif(payload->>'shiftId', '')::uuid,
    coalesce((payload->>'createdAt')::timestamptz, now()),
    nullif(payload->>'clockOffsetMs', '')::integer,
    payload->'ticketDocument',
    v_tab
  )
  on conflict (id) do nothing;

  if not found then
    return jsonb_build_object('id', v_id, 'alreadyExisted', true);
  end if;

  insert into public.order_items (
    id, order_id, product_id, qty, unit_price, variant_selection, notes, line_total
  )
  select
    (i->>'id')::uuid, v_id, (i->>'productId')::uuid,
    (i->>'qty')::integer, (i->>'unitPrice')::integer,
    coalesce(i->'variantSelection', '[]'::jsonb),
    i->>'notes',
    (i->>'lineTotal')::integer
  from jsonb_array_elements(coalesce(payload->'items', '[]'::jsonb)) i;

  if not exists (select 1 from public.order_items where order_id = v_id) then
    raise exception 'una orden sin lineas es la orden fantasma que 5.1 evita'
      using errcode = '23514';
  end if;

  select oi.id, oi.qty, oi.unit_price, oi.line_total,
         oi.qty * greatest(0, oi.unit_price + coalesce((
           select sum((v->>'priceDelta')::integer)
           from jsonb_array_elements(oi.variant_selection) v), 0)) as esperado
    into v_linea_mala
  from public.order_items oi
  where oi.order_id = v_id
    and oi.line_total <> oi.qty * greatest(0, oi.unit_price + coalesce((
          select sum((v2->>'priceDelta')::integer)
          from jsonb_array_elements(oi.variant_selection) v2), 0))
  limit 1;

  if found then
    raise exception 'la linea % dice %, pero qty x precio con variantes da %',
      v_linea_mala.id, v_linea_mala.line_total, v_linea_mala.esperado
      using errcode = '23514';
  end if;

  insert into public.order_discounts (
    id, order_id, order_item_id, kind, value, reason, amount, applied_by, promotion_id
  )
  select
    (d->>'id')::uuid, v_id, nullif(d->>'orderItemId', '')::uuid,
    (d->>'kind')::"DiscountKind",
    (d->>'value')::integer,
    (d->>'reason')::"DiscountReason",
    (d->>'amount')::integer,
    (d->>'appliedBy')::uuid,
    nullif(d->>'promotionId', '')::uuid
  from jsonb_array_elements(coalesce(payload->'discounts', '[]'::jsonb)) d;

  insert into public.order_payments (id, order_id, method, amount, reference_number)
  select
    (p->>'id')::uuid, v_id, (p->>'method')::"PaymentMethod",
    (p->>'amount')::integer, p->>'referenceNumber'
  from jsonb_array_elements(coalesce(payload->'payments', '[]'::jsonb)) p;

  select coalesce(sum(line_total), 0) into v_suma_lineas
  from public.order_items where order_id = v_id;

  if v_suma_lineas <> v_subtotal then
    raise exception 'el subtotal (%) no es la suma de las lineas (%)', v_subtotal, v_suma_lineas
      using errcode = '23514';
  end if;

  select coalesce(sum(amount), 0) into v_suma_dctos
  from public.order_discounts where order_id = v_id;

  if v_suma_dctos <> v_discount_total then
    raise exception 'discount_total (%) no es la suma de los descuentos (%)', v_discount_total, v_suma_dctos
      using errcode = '23514';
  end if;

  select coalesce(sum(amount), 0) into v_suma_pagos
  from public.order_payments where order_id = v_id;

  -- Una venta normal cuadra EXACTO. Una cuenta abierta nace en CERO: ni de
  -- mas, ni a medias.
  if v_abierta then
    if v_suma_pagos <> 0 then
      raise exception
        'una cuenta abierta nace sin pagos, y esta trae % — un cobro incompleto no es una cuenta',
        v_suma_pagos
        using errcode = '23514';
    end if;
  elsif v_suma_pagos <> v_total then
    raise exception 'los pagos (%) no suman el total (%)', v_suma_pagos, v_total
      using errcode = '23514';
  end if;

  insert into public.order_status_history (id, order_id, status, changed_by, changed_at)
  values (gen_random_uuid(), v_id, 'pending'::"OrderStatus", v_quien,
          coalesce((payload->>'createdAt')::timestamptz, now()));

  return jsonb_build_object('id', v_id, 'alreadyExisted', false, 'abierta', v_abierta);
end;
$$;

comment on function public.create_order(jsonb) is
  'La unica puerta a las tablas de dinero (README 5.1 y 5.11). Idempotente por el id del cliente. '
  'Con `abierta: true` acepta una orden que nace SIN pagos —una cuenta—; sin la bandera exige '
  'Σ pagos == total, y con ella exige Σ pagos == 0. Con `tabId` la orden es una RONDA de la '
  'cuenta que empezo esa otra orden, y eso solo lo puede pedir una cuenta abierta.';
