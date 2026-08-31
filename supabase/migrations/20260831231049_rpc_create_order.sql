-- ============================================================================
-- create_order — LA ORDEN ENTRA COMPLETA O NO ENTRA.
--
-- Una orden es Order + OrderItems + pagos + descuentos, y se escribe en UNA
-- transaccion (README 5.1). Nunca una cabecera insertada y despues N lineas: un
-- corte de red a la mitad deja una orden fantasma sin lineas, y no hay forma
-- limpia de detectarla ni de repararla despues.
--
-- Esta funcion es la continuacion directa de spike_create_order, que ya probo
-- en F0 las dos partes dificiles: que reenviar no duplica, y que un rechazo por
-- invariante no deja basura. Lo demas es el modelo completo.
--
-- SECURITY DEFINER: corre como dueña de las tablas, asi que RLS no la frena.
-- Eso la convierte en LA UNICA PUERTA a las tablas de dinero, y por eso tiene
-- que revisar la identidad ella misma — abajo lo hace, antes que nada.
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
begin
  -- --- Quien pide ----------------------------------------------------------
  -- SECURITY DEFINER apaga RLS, asi que aca no hay red de seguridad detras.
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id       := (payload->>'id')::uuid;
  v_employee := (payload->>'employeeId')::uuid;

  -- La orden se atribuye a QUIEN LA ESTA CREANDO y no a quien diga el payload.
  -- Sin esto, cualquiera con una sesion podria firmar ordenes con el nombre de
  -- otro, y el rastro —que segun el README 5.8 es todo el control que tiene el
  -- negocio— dejaria de significar nada.
  if v_employee is distinct from v_quien then
    raise exception 'la orden dice ser de otro empleado' using errcode = '42501';
  end if;

  v_status         := coalesce(payload->>'status', 'pending');
  v_subtotal       := (payload->>'subtotal')::integer;
  v_discount_total := coalesce((payload->>'discountTotal')::integer, 0);
  v_total          := (payload->>'total')::integer;

  -- --- Idempotencia (README 5.17) -------------------------------------------
  -- El id lo genero el cliente y NO CAMBIA entre reintentos, asi que el id ES
  -- la clave; no hace falta un idempotency_key al lado. `on conflict do
  -- nothing` y no un `select exists` previo, porque entre el select y el insert
  -- cabe otro intento.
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
    v_status::"OrderStatus",
    payload->>'customerName',
    v_subtotal,
    v_discount_total,
    0,                                   -- tax_total: el IVA ya viene en el precio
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
    -- Ya estaba. NO ES UN ERROR: es un reintento, y devolverlo como clave
    -- duplicada es lo que traba la cola para siempre. El cliente trata
    -- alreadyExisted como exito y saca el elemento de la cola (TESTING, lista
    -- corta n.o 9).
    return jsonb_build_object('id', v_id, 'alreadyExisted', true);
  end if;

  -- Un choque en (device_id, business_day, seq) con OTRO id no se silencia: no
  -- es un reenvio, son dos ordenes peleando por el mismo numero. El indice
  -- unico lo levanta como 23505 y el elemento va al buzon de rechazos, que es
  -- donde un problema asi tiene que ser visible (README 5.11).

  -- --- Las lineas -----------------------------------------------------------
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

  -- --- Los descuentos -------------------------------------------------------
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

  -- --- Los pagos ------------------------------------------------------------
  insert into public.order_payments (id, order_id, method, amount, reference_number)
  select
    (p->>'id')::uuid, v_id, (p->>'method')::"PaymentMethod",
    (p->>'amount')::integer, p->>'referenceNumber'
  from jsonb_array_elements(coalesce(payload->'payments', '[]'::jsonb)) p;

  -- --- LOS INVARIANTES ------------------------------------------------------
  -- Se comprueban leyendo lo que quedo escrito, no lo que decia el payload: es
  -- la unica forma de que la comprobacion valga algo. Si falla, la excepcion
  -- deshace la transaccion entera y no queda ni una fila — probado en el spike.
  --
  -- Comparaciones EXACTAS. Con enteros de colones eso es una igualdad de
  -- verdad; en punto flotante seria una aproximacion y el arqueo fallaria por
  -- un centimo que nadie puede explicar (README 5.15).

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

  -- `total = subtotal - discount_total` no se revisa aca: ya lo garantiza el
  -- CHECK de la tabla, y repetirlo seria una segunda definicion de lo mismo.

  select coalesce(sum(amount), 0) into v_suma_pagos
  from public.order_payments where order_id = v_id;

  -- Una orden anulada pudo no llegar a cobrarse nunca. El resto tiene que
  -- cuadrar exacto: es el invariante n.o 1 de la lista corta.
  if v_status <> 'cancelled' and v_suma_pagos <> v_total then
    raise exception 'los pagos (%) no suman el total (%)', v_suma_pagos, v_total
      using errcode = '23514';
  end if;

  -- --- El rastro ------------------------------------------------------------
  -- Auditoria, no lujo: cuando el dueño pregunte por que una orden quedo en
  -- preparing cuarenta minutos, esta tabla es la unica forma de responder.
  insert into public.order_status_history (id, order_id, status, changed_by, changed_at)
  values (gen_random_uuid(), v_id, v_status::"OrderStatus", v_quien,
          coalesce((payload->>'createdAt')::timestamptz, now()));

  return jsonb_build_object('id', v_id, 'alreadyExisted', false);
end;
$$;

comment on function public.create_order(jsonb) is
  'La unica puerta a las tablas de dinero (README 5.1 y 5.11). Idempotente por el id del cliente; '
  'devuelve alreadyExisted=true ante un reenvio, que el cliente trata como exito.';

revoke execute on function public.create_order(jsonb) from public, anon;
grant execute on function public.create_order(jsonb) to authenticated;
