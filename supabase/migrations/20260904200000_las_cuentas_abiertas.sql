-- ============================================================================
-- LAS CUENTAS ABIERTAS.
--
-- Un cliente se sienta, pide, la cocina prepara, come, y paga al irse. Entre
-- que pide y que paga hay una orden REAL —con numero, con ticket y en el
-- tablero de la cocina— que todavia no tiene la plata.
--
-- Hasta acá una orden solo podia existir pagada: `create_order` exigia
-- `Σ pagos == total` y sin eso no escribia nada. Es la regla que sostiene todo
-- el dinero del sistema (README 5.11 y 5.15) y NO se afloja para todos.
--
-- ────────────────────────────────────────────────────────────────────────────
-- LA EXCEPCION SE PIDE, NO SE DEDUCE.
--
-- El payload trae `abierta: true` y solo entonces se acepta una orden sin
-- saldar. Sin la bandera, el invariante es exactamente el de antes: exacto, y
-- una orden que llegue con los pagos mal cuadrados se rechaza y va al buzon.
--
-- La diferencia importa porque el fallo que hay que impedir no es "alguien
-- abre una cuenta": es "un error del cliente escribe una venta cobrada de
-- menos y nadie se entera hasta el arqueo". Con la bandera, esas dos cosas se
-- distinguen del lado del servidor. Sin ella, serian la misma.
-- ────────────────────────────────────────────────────────────────────────────
--
-- NO HAY COLUMNA NUEVA. Una cuenta abierta es una orden cuya suma de pagos es
-- menor que su total, y eso ya se puede preguntar. Una columna `pagada` seria
-- una segunda definicion de lo mismo, y la que se quedaria vieja el dia que un
-- pago entre por otro lado. `esta_saldada()` da la respuesta en un solo sitio.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. SI UNA ORDEN YA ESTA SALDADA.
--
-- STABLE y no IMMUTABLE: depende de filas. La usan `settle_order`, la vista de
-- cuentas y el cierre de caja, y por eso vive acá y no repetida en tres
-- consultas — que es como una de las tres se queda con otra idea de lo que
-- significa "pagada".
-- ----------------------------------------------------------------------------

create or replace function public.esta_saldada(p_orden uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select sum(amount) from public.order_payments where order_id = p_orden), 0)
       >= (select total from public.orders where id = p_orden);
$$;

comment on function public.esta_saldada(uuid) is
  'Si los pagos de la orden cubren su total. Una cuenta abierta es la que dice false.';

revoke execute on function public.esta_saldada(uuid) from public, anon;
grant execute on function public.esta_saldada(uuid) to authenticated;


-- ----------------------------------------------------------------------------
-- 2. create_order ACEPTA UNA CUENTA, Y SOLO SI SE LA PIDEN.
--
-- Es la funcion de `anular_y_avanzar_una_orden` con una sola diferencia: el
-- bloque que compara los pagos contra el total. Se reescribe entera porque
-- `create or replace` no sabe parchear un `if`.
-- ----------------------------------------------------------------------------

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
  -- Una venta normal cuadra EXACTO, como siempre. Una cuenta abierta puede
  -- traer menos —incluso cero— pero NUNCA de mas: cobrar de mas no es abrir
  -- una cuenta, es un error, y de acá no puede salir un `Σ pagos > total`.
  -- ───────────────────────────────────────────────────────────────────────
  if v_abierta then
    if v_suma_pagos > v_total then
      raise exception 'una cuenta abierta no puede traer mas pagos (%) que su total (%)',
        v_suma_pagos, v_total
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
  'Con `abierta: true` acepta una orden sin saldar —una cuenta— y sin la bandera exige Σ pagos == total.';


-- ----------------------------------------------------------------------------
-- 3. settle_order — LA CUENTA SE CIERRA, Y SE CIERRA ENTERA.
--
-- ────────────────────────────────────────────────────────────────────────────
-- POR QUE NO ADMITE ABONOS.
--
-- Se paga lo que falta, exacto, de una vez. Un abono parcial suena util y
-- traeria una cola entera atras: cuanto queda debiendo, en que turno entro
-- cada parte, y que pasa con el arqueo de un turno que cobro la mitad de una
-- cuenta que se salda al dia siguiente. Nada de eso lo pide el mostrador —el
-- cliente come y paga— y todo eso se puede agregar despues sin romper esto.
-- ────────────────────────────────────────────────────────────────────────────
--
-- ────────────────────────────────────────────────────────────────────────────
-- UNA CUENTA NO SE COBRA EN UN TURNO CERRADO.
--
-- Es la misma regla que ya tiene `add_cash_movement`: el `expected_amount` de
-- un turno cerrado es un numero que el dueño ya leyo, y meterle plata despues
-- convierte un arqueo que cuadro en uno que dejo de cuadrar solo.
--
-- Como `close_shift` suma los pagos de las ordenes DEL TURNO, cobrar una
-- cuenta de un turno ya cerrado le agregaria efectivo por la espalda. Asi que
-- se rechaza, y la consecuencia es una regla de mostrador sana y facil de
-- decir: **las cuentas se cierran antes que la caja**.
--
-- Una orden sin turno (se cobro sin caja abierta, §5.6) SI se puede saldar: no
-- hay ningun arqueo al que le cambie el numero, y la adopcion del proximo
-- `open_shift` la va a recoger con sus pagos ya puestos.
-- ────────────────────────────────────────────────────────────────────────────

create or replace function public.settle_order(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id      uuid;
  v_quien   uuid;
  v_total   integer;
  v_estado  text;
  v_turno   uuid;
  v_cerrado boolean;
  v_suma    integer;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id := (payload->>'id')::uuid;

  -- `for update` porque entre leer y escribir cabe otro intento, y dos cobros
  -- simultaneos de la misma cuenta insertarian los dos sus pagos.
  select o.total, o.status::text, o.shift_id
    into v_total, v_estado, v_turno
    from public.orders o
   where o.id = v_id
     for update;

  if v_total is null then
    raise exception 'esa cuenta no existe' using errcode = '23503';
  end if;

  if v_estado = 'cancelled' then
    raise exception 'una orden anulada no se cobra' using errcode = '23514';
  end if;

  if v_turno is not null then
    select (closed_at is not null) into v_cerrado
      from public.cash_shifts where id = v_turno;
    if v_cerrado then
      raise exception
        'esa cuenta es de un turno ya cerrado: su arqueo no se retoca (README 5.6)'
        using errcode = '23514';
    end if;
  end if;

  /* IDEMPOTENCIA (README 5.17): la clave son los ids de los pagos, que los
     genera el cliente y no cambian entre reintentos. Reenviar el mismo cobro
     no duplica plata; `do nothing` y despues se revisa la suma, que es lo que
     de verdad importa. */
  insert into public.order_payments (id, order_id, method, amount, reference_number)
  select
    (p->>'id')::uuid, v_id, (p->>'method')::"PaymentMethod",
    (p->>'amount')::integer, p->>'referenceNumber'
  from jsonb_array_elements(coalesce(payload->'payments', '[]'::jsonb)) p
  on conflict (id) do nothing;

  select coalesce(sum(amount), 0) into v_suma
  from public.order_payments where order_id = v_id;

  /* EXACTO, igual que en una venta normal. Es el mismo invariante del 5.15 y
     el mismo momento: despues de esto la orden ya no se arregla. */
  if v_suma <> v_total then
    raise exception 'la cuenta quedaria en % y su total es %', v_suma, v_total
      using errcode = '23514';
  end if;

  return jsonb_build_object('id', v_id, 'saldada', true);
end;
$$;

comment on function public.settle_order(jsonb) is
  'Cobra una cuenta abierta, entera y exacta (README 5.15). Idempotente por los ids de los pagos. '
  'Rechaza si el turno de la orden ya cerro: un arqueo cerrado no cambia de numero.';

revoke execute on function public.settle_order(jsonb) from public, anon;
grant execute on function public.settle_order(jsonb) to authenticated;
