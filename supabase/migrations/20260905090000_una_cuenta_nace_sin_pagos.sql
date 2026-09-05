-- ============================================================================
-- UNA CUENTA NACE SIN PAGOS.
--
-- La migracion anterior dejo `abierta: true` aceptando cualquier suma que no
-- pasara del total. Al cablear el cliente aparecio que eso deja al servidor y
-- al cliente con DOS DEFINICIONES de la misma palabra, y la del servidor es la
-- floja: con ella, un cobro de ₡3000 sobre una orden de ₡8000 sube marcado
-- como "cuenta" y la diferencia recien se ve en el arqueo. Justo el fallo que
-- la bandera existia para poder distinguir.
--
-- Con esto las dos dicen lo mismo y es facil de decir en voz alta:
--
--     una venta cuadra EXACTO.  una cuenta nace en CERO.  nada en el medio.
--
-- Y no se pierde nada: no hay abonos (`settle_order` cobra el resto entero, de
-- una vez), asi que una cuenta a medias no era un estado que el mostrador
-- pudiera producir. Era solo una puerta abierta sin nadie que la usara.
--
-- Se reescribe `create_order` entera porque `create or replace` no sabe
-- parchear un `if`. Lo unico distinto son cuatro lineas.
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
  v_subtotal       := (payload->>'subtotal')::integer;
  v_discount_total := coalesce((payload->>'discountTotal')::integer, 0);
  v_total          := (payload->>'total')::integer;

  insert into public.orders (
    id, device_id, seq, order_source, order_type, status, customer_name,
    subtotal, discount_total, tax_total, total,
    business_day, employee_id, shift_id, created_at, clock_offset_ms,
    ticket_document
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
    payload->'ticketDocument'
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

  -- ───────────────────────────────────────────────────────────────────────
  -- EL UNICO BLOQUE QUE CAMBIA.
  --
  -- Una venta normal cuadra EXACTO, como siempre. Una cuenta abierta nace en
  -- CERO: ni de mas, ni a medias. Ver la cabecera de esta migracion.
  -- ───────────────────────────────────────────────────────────────────────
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
  'Σ pagos == total, y con ella exige Σ pagos == 0.';
