-- ============================================================================
-- LO QUE APARECIO AL REVISAR EL RPC Y LAS POLITICAS.
--
-- Cinco sospechas, cuatro defectos. Ninguno lo habria encontrado el linter: son
-- huecos entre lo que el README exige y lo que quedo escrito.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. UNA ORDEN SE CREA EN 'pending'. PUNTO.
--
-- El RPC aceptaba cualquier estado, y una orden podia nacer directamente en
-- 'ready'. Eso se salta la tabla de transiciones del README 5.20 —"los estados
-- no se asignan, se transicionan"— y deja un order_status_history de UNA fila
-- que dice 'ready', como si la orden nunca hubiera estado pendiente. El rastro
-- no se equivoca a medias: o cuenta la historia o no sirve.
--
-- Y traia un segundo defecto pegado: aceptaba status='cancelled' sin escribir
-- cancelled_by ni cancel_reason, que el 5.12 exige. Una anulacion sin autor es
-- exactamente lo que la anulacion existe para evitar.
--
-- Avanzar y anular son operaciones APARTE, cada una con su clave de
-- idempotencia en sync_operations (README 5.17), porque son UPDATE y no traen
-- id nuevo. Una orden creada y avanzada sin red se sube como un create y N
-- cambios de estado, no como un create que miente sobre su pasado.
--
-- 2. line_total SE VERIFICA CONTRA SUS PROPIOS NUMEROS.
--
-- Aceptaba qty=2 x unit_price=1 con line_total=9900 mientras la suma diera el
-- subtotal. El cliente ya lo revisa en money.ts; el servidor no, y el 5.11 dice
-- que los invariantes se comprueban de los dos lados. greatest(0, ...) es el
-- espejo del Math.max(0, ...) de unitPriceWithVariants: un delta negativo
-- grande no deja la linea bajo cero.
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

  -- Cada linea contra sus propios numeros, antes de mirar las sumas.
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

  -- Sin excepcion por anulada: una orden nace en pending y se cobra.
  if v_suma_pagos <> v_total then
    raise exception 'los pagos (%) no suman el total (%)', v_suma_pagos, v_total
      using errcode = '23514';
  end if;

  insert into public.order_status_history (id, order_id, status, changed_by, changed_at)
  values (gen_random_uuid(), v_id, 'pending'::"OrderStatus", v_quien,
          coalesce((payload->>'createdAt')::timestamptz, now()));

  return jsonb_build_object('id', v_id, 'alreadyExisted', false);
end;
$$;


-- ----------------------------------------------------------------------------
-- 3. UN DESCUENTO DE LINEA APUNTA A UNA LINEA QUE EXISTE.
--
-- order_item_id no tenia clave foranea, asi que un descuento podia quedar
-- colgando de una linea inexistente. Se acepto y se guardo. Un descuento
-- huerfano no se ve en el ticket ni en el reporte por producto, pero SI resta
-- del total: es la clase de dato que cuadra en la orden y no cuadra en ningun
-- otro lado.
-- ----------------------------------------------------------------------------

alter table public.order_discounts
  add constraint order_discounts_order_item_id_fkey
  foreign key (order_item_id) references public.order_items(id) on delete cascade;


-- ----------------------------------------------------------------------------
-- 4. EL CATALOGO NO SE BORRA EN DURO.
--
-- Las policies eran `for all`, que incluye DELETE. El README 7 pide soft delete
-- justamente porque "un DELETE duro nunca llega a una replica que estaba
-- desconectada": la PC que estuvo sin red se queda con el producto para
-- siempre, porque nadie le puede contar lo que ya no existe.
--
-- Que hoy lo frene una clave foranea no vale: la frena para un producto CON
-- ordenes. Un producto recien creado se borraba sin protesta.
--
-- Se reemplazan por select + insert + update. La ausencia de una policy de
-- delete ES la regla, igual que en las tablas de dinero.
-- ----------------------------------------------------------------------------

drop policy catalogo_escribe   on public.categories;
drop policy productos_escribe  on public.products;
drop policy grupos_escribe     on public.variant_groups;
drop policy variantes_escribe  on public.variants;
drop policy promociones_escribe on public.promotions;

create policy catalogo_agrega on public.categories
  for insert to authenticated with check (public.es_empleado());
create policy catalogo_edita on public.categories
  for update to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy productos_agrega on public.products
  for insert to authenticated with check (public.es_empleado());
create policy productos_edita on public.products
  for update to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy grupos_agrega on public.variant_groups
  for insert to authenticated with check (public.es_empleado());
create policy grupos_edita on public.variant_groups
  for update to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy variantes_agrega on public.variants
  for insert to authenticated with check (public.es_empleado());
create policy variantes_edita on public.variants
  for update to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy promociones_agrega on public.promotions
  for insert to authenticated with check (public.es_empleado());
create policy promociones_edita on public.promotions
  for update to authenticated using (public.es_empleado()) with check (public.es_empleado());

-- Un empleado tampoco se borra, se desactiva (README 7): borrarlo dejaria meses
-- de historial sin autor.
drop policy empleados_los_gestiona_el_dueno on public.employees;

create policy empleados_los_agrega_el_dueno on public.employees
  for insert to authenticated with check (public.es_dueno());
create policy empleados_los_edita_el_dueno on public.employees
  for update to authenticated using (public.es_dueno()) with check (public.es_dueno());
