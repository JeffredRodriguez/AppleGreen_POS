-- ============================================================================
-- LA CAJA: ABRIR, MOVER Y CERRAR.
--
-- cash_shifts y cash_movements estaban en la lista de tablas de dinero desde
-- la migracion de RLS —sin policy de INSERT, o sea inescribibles— pero sin
-- ninguna funcion que las escribiera. El cliente las rechazaba con "todavia no
-- tiene su RPC". Esto son esas funciones.
--
-- Y de paso dos barandas que el README 5.6 pide con todas las letras y que no
-- estaban en ninguna migracion: el indice de un solo turno abierto y el CHECK
-- de que un cierre esta completo o no existe.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. UN TURNO ABIERTO COMO MAXIMO  (README 5.6)
--
-- > Una sola PC ⇒ un turno abierto como maximo. Se garantiza con un indice
-- > unico parcial WHERE closed_at IS NULL. Barato, y elimina una clase entera
-- > de bugs.
--
-- Se indexa la expresion `closed_at is null`, que dentro del WHERE vale
-- siempre `true`: la unicidad se vuelve "como mucho una fila abierta". Un
-- segundo turno levanta 23505 y va al buzon, que es donde un problema asi
-- tiene que ser visible y no silencioso.
-- ----------------------------------------------------------------------------

create unique index if not exists cash_shifts_un_solo_turno_abierto
  on public.cash_shifts ((closed_at is null))
  where closed_at is null;

comment on index public.cash_shifts_un_solo_turno_abierto is
  'README 5.6: una sola PC, un solo turno abierto. Dos a la vez son dos arqueos '
  'que se pisan y nadie puede explicar cual era el bueno.';


-- ----------------------------------------------------------------------------
-- 2. EL CIERRE ES TODO O NADA
--
-- Un turno con closed_at pero sin counted_amount es un arqueo a medias: la
-- columna generada `difference` queda nula y el turno se ve cerrado sin tener
-- un numero que leer. La invariante esta en TESTING 8:
--
--   ✓ cash_shifts con closed_at pero sin counted_amount → rechazado
--
-- Se escribe entera y no solo sobre counted_amount: si falta cualquiera de las
-- siete, el cierre no cuenta la historia completa.
-- ----------------------------------------------------------------------------

alter table public.cash_shifts
  add constraint cash_shifts_cierre_completo check (
    (closed_at is null
      and closed_by is null
      and counted_amount is null
      and expected_amount is null
      and closing_breakdown is null
      and cash_sales is null
      and movements_total is null)
    or
    (closed_at is not null
      and closed_by is not null
      and counted_amount is not null
      and expected_amount is not null
      and closing_breakdown is not null
      and cash_sales is not null
      and movements_total is not null)
  );

alter table public.cash_shifts
  add constraint cash_shifts_montos_no_negativos check (
    opening_amount >= 0 and (counted_amount is null or counted_amount >= 0)
  );


-- ----------------------------------------------------------------------------
-- 3. open_shift — ABRIR, Y ADOPTAR LO QUE QUEDO HUERFANO
--
-- README 5.6: se puede cobrar sin turno abierto, y esas ordenes quedan con
-- shift_id nulo. Al abrir se adjudican, con cuatro reglas. Tres viven aca:
--
--   1. Solo las del mismo business_day. Una huerfana de anteayer no entra al
--      turno de hoy.
--   2. Solo si estan huerfanas. Una orden ya adjudicada nunca se reasigna.
--   3. Un turno cerrado no adopta nunca — garantizado por construccion: solo
--      se adopta en el mismo INSERT que abre el turno, y un turno recien
--      abierto no puede estar cerrado.
--
-- La cuarta —la huerfana que nadie adopto se reporta aparte— es de la
-- reconciliacion diaria (5.19), no de aca.
-- ----------------------------------------------------------------------------

create or replace function public.open_shift(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id        uuid;
  v_quien     uuid;
  v_dia       date;
  v_adoptadas integer;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id := (payload->>'id')::uuid;

  -- El turno se atribuye a QUIEN LO ABRE y no a quien diga el payload, igual
  -- que la orden en create_order: el rastro es todo el control que tiene el
  -- negocio (README 5.8).
  insert into public.cash_shifts (id, opened_at, opened_by, opening_amount, opening_breakdown)
  values (
    v_id,
    coalesce((payload->>'openedAt')::timestamptz, now()),
    v_quien,
    (payload->>'openingAmount')::integer,
    coalesce(payload->'openingBreakdown', '[]'::jsonb)
  )
  on conflict (id) do nothing;

  if not found then
    -- Reenvio. No es un error, y devolverlo como clave duplicada es lo que
    -- traba la cola para siempre (lista corta n.o 9). Tampoco se vuelve a
    -- adoptar: las huerfanas de la primera vez ya tienen shift_id.
    return jsonb_build_object('id', v_id, 'alreadyExisted', true, 'adopted', 0);
  end if;

  select public.business_day_of(opened_at) into v_dia
  from public.cash_shifts where id = v_id;

  update public.orders
     set shift_id = v_id
   where shift_id is null
     and business_day = v_dia;

  get diagnostics v_adoptadas = row_count;

  return jsonb_build_object('id', v_id, 'alreadyExisted', false, 'adopted', v_adoptadas);
end;
$$;

comment on function public.open_shift(jsonb) is
  'Abre el turno y adopta las ordenes huerfanas del mismo dia de negocio (README 5.6). '
  'Idempotente por el id del cliente.';


-- ----------------------------------------------------------------------------
-- 4. add_cash_movement — ENTRADAS Y SALIDAS DE PLATA
--
-- El signo lo lleva el monto y lo garantiza un CHECK de la tabla, asi que aca
-- no hay ningun `case` por tipo: el total del turno es sum(amount).
--
-- Un movimiento NO entra a un turno cerrado. Es la misma regla que la adopcion
-- (5.6, regla 3): el expected_amount de un turno cerrado ya es un numero que
-- el dueno leyo, y cambiarlo en retrospectiva convierte un arqueo que cuadro
-- en uno que dejo de cuadrar solo.
-- ----------------------------------------------------------------------------

create or replace function public.add_cash_movement(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id    uuid;
  v_turno uuid;
  v_quien uuid;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id    := (payload->>'id')::uuid;
  v_turno := (payload->>'shiftId')::uuid;

  if not exists (
    select 1 from public.cash_shifts where id = v_turno and closed_at is null
  ) then
    raise exception 'el turno % no esta abierto: un arqueo cerrado no se retoca', v_turno
      using errcode = '23514';
  end if;

  insert into public.cash_movements (id, shift_id, kind, amount, reason, order_id, created_at)
  values (
    v_id,
    v_turno,
    (payload->>'kind')::"CashMovementKind",
    (payload->>'amount')::integer,
    payload->>'reason',
    nullif(payload->>'orderId', '')::uuid,
    coalesce((payload->>'createdAt')::timestamptz, now())
  )
  on conflict (id) do nothing;

  if not found then
    return jsonb_build_object('id', v_id, 'alreadyExisted', true);
  end if;

  return jsonb_build_object('id', v_id, 'alreadyExisted', false);
end;
$$;

comment on function public.add_cash_movement(jsonb) is
  'Entrada o salida de plata de un turno ABIERTO (README 5.6). Idempotente por el id.';


-- ----------------------------------------------------------------------------
-- 5. close_shift — Y LO ESPERADO SALE DE ESTE SERVIDOR, NO DEL PAYLOAD
--
-- Es la decision que sostiene todo el cierre diferido del cliente.
--
-- El cliente PODRIA mandar su propio expected_amount, calculado con lo que
-- tiene en la replica local. Seria mas simple y estaria mal: si alguna venta
-- del turno no llego al servidor —porque se rechazo y quedo en el buzon—, ese
-- numero describiria una caja que este servidor no puede sostener. El arqueo
-- cuadraria en la PC y no cuadraria en los reportes, que es exactamente el
-- clasico "la caja no cuadra con el reporte" que el 5.6 quiere evitar.
--
-- Calculandolo aca, el numero siempre concuerda con las ordenes que existen. Y
-- por eso el cliente tiene que ESPERAR a que suban todas antes de cerrar: es
-- la dependencia que ningun motor de sync conoce, y vive en el conector.
--
-- LAS VENTAS EN EFECTIVO INCLUYEN LAS ORDENES ANULADAS, y no es un descuido.
-- La plata de una orden cobrada y despues anulada ENTRO al cajon; lo que la
-- saca es el movimiento 'payout' que genera la anulacion (README 5.12).
-- Excluir la orden Y restar el payout descontaria el mismo dinero dos veces, y
-- el arqueo cerraria con una diferencia que nadie puede explicar.
-- ----------------------------------------------------------------------------

create or replace function public.close_shift(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id       uuid;
  v_quien    uuid;
  v_abierto  boolean;
  v_apertura integer;
  v_ventas   integer;
  v_movs     integer;
  v_esperado integer;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id := (payload->>'id')::uuid;

  -- `for update` porque entre leer y escribir cabe otro intento, y dos cierres
  -- simultaneos del mismo turno dan dos expected_amount distintos.
  select (closed_at is null), opening_amount
    into v_abierto, v_apertura
    from public.cash_shifts
   where id = v_id
     for update;

  if v_abierto is null then
    raise exception 'el turno % no existe', v_id using errcode = '23503';
  end if;

  if not v_abierto then
    -- YA ESTABA CERRADO. Reenvio, no error — y NO se recalcula nada. Lista
    -- corta n.o 15: "un turno cerrado no cambia de numero nunca mas". Un
    -- reintento que recalculara el arqueo con ventas que llegaron despues es
    -- justo la forma de que un cierre que cuadro deje de cuadrar solo.
    return jsonb_build_object('id', v_id, 'alreadyExisted', true);
  end if;

  select coalesce(sum(p.amount), 0)
    into v_ventas
    from public.order_payments p
    join public.orders o on o.id = p.order_id
   where o.shift_id = v_id
     and p.method = 'cash';

  select coalesce(sum(amount), 0)
    into v_movs
    from public.cash_movements
   where shift_id = v_id;

  v_esperado := v_apertura + v_ventas + v_movs;

  update public.cash_shifts
     set closed_at         = coalesce((payload->>'closedAt')::timestamptz, now()),
         closed_by         = v_quien,
         counted_amount    = (payload->>'countedAmount')::integer,
         closing_breakdown = coalesce(payload->'closingBreakdown', '[]'::jsonb),
         expected_amount   = v_esperado,
         cash_sales        = v_ventas,
         movements_total   = v_movs
   where id = v_id;

  -- `difference` no se devuelve calculada a mano: es una columna generada, y
  -- escribirla aca seria una segunda definicion de la misma resta.
  return jsonb_build_object(
    'id', v_id,
    'alreadyExisted', false,
    'expectedAmount', v_esperado,
    'cashSales', v_ventas,
    'movementsTotal', v_movs
  );
end;
$$;

comment on function public.close_shift(jsonb) is
  'Cierra el turno calculando expected_amount con las ordenes que EXISTEN en este '
  'servidor (README 5.6). Un turno ya cerrado devuelve alreadyExisted=true sin recalcular.';


-- ----------------------------------------------------------------------------
-- 6. QUIEN PUEDE LLAMARLAS
--
-- Ni public ni anon. Cerrar caja no es del dueno: el 5.8 deja solo dos cosas
-- fuera del alcance del empleado, y ninguna es esta.
-- ----------------------------------------------------------------------------

revoke execute on function public.open_shift(jsonb)        from public, anon;
revoke execute on function public.add_cash_movement(jsonb)  from public, anon;
revoke execute on function public.close_shift(jsonb)        from public, anon;

grant execute on function public.open_shift(jsonb)        to authenticated;
grant execute on function public.add_cash_movement(jsonb)  to authenticated;
grant execute on function public.close_shift(jsonb)        to authenticated;
