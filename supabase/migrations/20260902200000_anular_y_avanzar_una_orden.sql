-- ============================================================================
-- AVANZAR Y ANULAR UNA ORDEN.
--
-- La quinta puerta a las tablas de dinero. `create_order` la dejo anunciada con
-- todas las letras:
--
--   > Avanzar y anular son operaciones APARTE, cada una con su clave de
--   > idempotencia en sync_operations, porque son UPDATE y no traen id nuevo.
--
-- Una sola funcion para las tres transiciones y no una por cada una: la parte
-- dificil —la tabla de transiciones, el rastro, el bloqueo de la fila— es la
-- misma, y lo unico que agrega `cancelled` es la devolucion. Tres funciones
-- serian tres copias de lo mismo con una diferencia.
--
-- ----------------------------------------------------------------------------
-- LA CLAVE DE IDEMPOTENCIA ES LA FILA DEL RASTRO.
--
-- No hay id nuevo en un UPDATE, asi que el id que manda el cliente es el de la
-- fila de `order_status_history`. Reenviar el mismo cambio —la cola reintenta,
-- se corta la luz a la mitad— encuentra esa fila y contesta que ya estaba, en
-- vez de anular dos veces y devolver la plata dos veces.
--
-- ----------------------------------------------------------------------------
-- EL EFECTIVO QUE SALE, Y POR QUE NO SE TOCA `close_shift`.
--
-- El 5.12 pide que una anulacion cobrada genere un `payout` con el monto
-- devuelto. Solo el EFECTIVO: un SINPE devuelto no sale del cajon, y meterlo
-- descuadraria el arqueo por el monto de la devolucion.
--
-- `close_shift` sigue sumando los pagos en efectivo de TODAS las ordenes del
-- turno, anuladas incluidas, y esta bien: la plata entro de verdad. El `payout`
-- —negativo— la saca. Sumar la entrada y restar la salida da el cajon que hay,
-- que es lo que el arqueo compara contra lo contado. Excluir la orden Y anotar
-- el payout restaria dos veces.
--
-- Y el payout va al turno ABIERTO HOY, no al turno en que se cobro: la plata
-- sale del cajon en el momento de devolverla. Por eso, si hay efectivo que
-- devolver y no hay caja abierta, la anulacion se RECHAZA. "El dinero que sale
-- de la caja siempre deja rastro" (5.12) no admite un caso sin rastro.
-- ============================================================================

create or replace function public.change_order_status(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_quien    uuid;
  v_id       uuid;
  v_orden    uuid;
  v_nuevo    text;
  v_actual   text;
  v_cuando   timestamptz;
  v_motivo   text;
  v_efectivo integer;
  v_turno    uuid;
  v_payout   uuid;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id     := (payload->>'id')::uuid;
  v_orden  := (payload->>'orderId')::uuid;
  v_nuevo  := payload->>'status';
  v_cuando := coalesce((payload->>'changedAt')::timestamptz, now());

  if v_id is null or v_orden is null then
    raise exception 'falta el id del cambio o el de la orden' using errcode = '23514';
  end if;

  -- IDEMPOTENCIA (README 5.17): la fila del rastro ya existe = ya paso.
  if exists (select 1 from public.order_status_history where id = v_id) then
    return jsonb_build_object('id', v_id, 'alreadyExisted', true);
  end if;

  -- `for update` para que dos cambios simultaneos de la misma orden se
  -- ordenen: sin el, los dos leen 'pending' y los dos se creen validos.
  select status::text into v_actual from public.orders where id = v_orden for update;

  if v_actual is null then
    raise exception 'esa orden no existe' using errcode = '23503';
  end if;

  -- EL ESPEJO DE `transitions.ts`. La misma tabla, de este lado, porque un
  -- evento de sync fuera de orden puede llegar con un 'preparing' emitido
  -- ANTES de una anulacion — y reviviria una orden anulada (README 5.20).
  if not (
       (v_actual = 'pending'   and v_nuevo in ('preparing', 'cancelled'))
    or (v_actual = 'preparing' and v_nuevo in ('ready', 'cancelled'))
    or (v_actual = 'ready'     and v_nuevo = 'cancelled')
  ) then
    raise exception 'una orden en % no puede pasar a %', v_actual, v_nuevo
      using errcode = '23514';
  end if;

  if v_nuevo = 'cancelled' then
    v_motivo := nullif(btrim(coalesce(payload->>'reason', '')), '');
    if v_motivo is null then
      raise exception 'una anulacion sin motivo no deja rastro' using errcode = '23514';
    end if;

    select coalesce(sum(amount), 0) into v_efectivo
      from public.order_payments
     where order_id = v_orden and method = 'cash';

    if v_efectivo > 0 then
      select id into v_turno from public.cash_shifts where closed_at is null limit 1;

      if v_turno is null then
        raise exception
          'hay % en efectivo que devolver y no hay caja abierta donde anotarlo', v_efectivo
          using errcode = '23514';
      end if;

      v_payout := (payload->>'payoutId')::uuid;
      if v_payout is null then
        raise exception 'falta el id del movimiento de caja de la devolucion'
          using errcode = '23514';
      end if;

      insert into public.cash_movements (id, shift_id, kind, amount, reason, order_id, created_at)
      values (
        v_payout, v_turno, 'payout', -v_efectivo,
        'Devolución por anular la orden: ' || v_motivo, v_orden, v_cuando
      )
      on conflict (id) do nothing;
    end if;

    update public.orders
       set status = 'cancelled', cancelled_by = v_quien, cancel_reason = v_motivo
     where id = v_orden;
  else
    update public.orders set status = v_nuevo::"OrderStatus" where id = v_orden;
  end if;

  insert into public.order_status_history (id, order_id, status, changed_by, changed_at)
  values (v_id, v_orden, v_nuevo::"OrderStatus", v_quien, v_cuando);

  return jsonb_build_object('id', v_id, 'alreadyExisted', false);
end;
$$;

comment on function public.change_order_status(jsonb) is
  'Avanza o anula una orden con la tabla de transiciones del README 5.20. Anular '
  'devuelve el efectivo como cash_movement payout en el turno abierto (5.12). La '
  'clave de idempotencia es el id de la fila de order_status_history.';

revoke execute on function public.change_order_status(jsonb) from public, anon;
grant  execute on function public.change_order_status(jsonb) to authenticated;
