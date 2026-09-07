-- ============================================================================
-- LOS CUATRO ESTADOS VIVOS SE MUEVEN LIBREMENTE ENTRE SI.
--
-- La tabla de transiciones era un camino de una sola mano:
--
--   pending -> preparing -> ready -> delivered
--
-- La idea era que los estados cuentan lo que paso y lo que paso no se deshace.
-- Usandolo se ve el problema: quien toca "Empezar" en la orden equivocada
-- —dos tarjetas seguidas, un mostrador lleno— no tenia NINGUNA forma de
-- arreglarlo. La orden quedaba en preparacion para siempre, o habia que
-- anularla: contarla como perdida y devolver la plata por un toque de mas. El
-- tablero empujaba a mentir el rastro o a mentir la caja.
--
-- Moverse entre los cuatro no cuesta nada: son estados de COCINA, no de dinero.
-- Nadie cobra ni devuelve por pasar de "lista" a "en preparacion", y el
-- historial guarda las dos vueltas — mas honesto que un camino perfecto que
-- nadie pudo corregir.
--
-- ----------------------------------------------------------------------------
-- `cancelled` SIGUE SIENDO EL FINAL, y no es una inconsistencia.
--
--   - anular MUEVE PLATA: sale un `payout` del cajon (README 5.12), y volver
--     atras tendria que volver a cobrar — una operacion que no existe y que
--     ninguna pantalla deberia poder hacer de un toque.
--
--   - es lo unico que esta tabla tiene que hacer IMPOSIBLE. Un evento de sync
--     atrasado con un 'preparing' emitido ANTES de la anulacion reviviria una
--     orden anulada, y nadie entenderia por que reaparecio en el tablero. Ese
--     es el caso para el que la tabla se escribio.
--
-- O sea que se abre el movimiento sin consecuencias y sigue cerrado con llave
-- lo que las tiene.
--
-- ----------------------------------------------------------------------------
-- Y NO SE PUEDE PASAR AL MISMO ESTADO. Antes lo impedia la forma de la tabla;
-- ahora hay que decirlo, porque "cualquier vivo a cualquier vivo" incluiria
-- quedarse donde esta. Un cambio que no cambia nada escribiria un renglon de
-- historial que no paso.
-- ============================================================================

create or replace function public.change_order_status(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_quien    uuid;
  v_autor    uuid;
  v_id       uuid;
  v_orden    uuid;
  v_nuevo    text;
  v_actual   text;
  v_cuando   timestamptz;
  v_motivo   text;
  v_efectivo integer;
  v_turno    uuid;
  v_payout   uuid;
  v_vivos    text[] := array['pending', 'preparing', 'ready', 'delivered'];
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

  -- QUIEN LO HIZO. Sin el campo, quien tiene la sesion: es lo que decian los
  -- cambios encolados antes de que este campo existiera.
  v_autor := coalesce(nullif(payload->>'changedBy', '')::uuid, v_quien);

  if v_autor <> v_quien and not exists (
    select 1 from public.employees
     where id = v_autor and is_active and deleted_at is null
  ) then
    raise exception 'el empleado % no puede figurar como autor del cambio', v_autor
      using errcode = '23503';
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

  -- EL ESPEJO DE `transitions.ts`. La misma tabla, de este lado.
  if not (
       (v_actual = any(v_vivos) and v_nuevo = any(v_vivos) and v_actual <> v_nuevo)
    or (v_actual = any(v_vivos) and v_nuevo = 'cancelled')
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

    -- `cancelled_by` NO es el autor declarado: es la sesion. Anular mueve
    -- plata, y esa columna es lo que queda cuando alguien pregunta quien
    -- autorizo la devolucion.
    update public.orders
       set status = 'cancelled', cancelled_by = v_quien, cancel_reason = v_motivo
     where id = v_orden;
  else
    update public.orders set status = v_nuevo::"OrderStatus" where id = v_orden;
  end if;

  insert into public.order_status_history (id, order_id, status, changed_by, changed_at)
  values (v_id, v_orden, v_nuevo::"OrderStatus", v_autor, v_cuando);

  return jsonb_build_object('id', v_id, 'alreadyExisted', false);
end;
$$;

comment on function public.change_order_status(jsonb) is
  'Mueve una orden entre los cuatro estados vivos en cualquier direccion, o la anula. '
  'Anular es el final: devuelve el efectivo como cash_movement payout en el turno abierto '
  '(5.12), deja cancelled_by en la sesion aunque el rastro lleve el autor declarado, y no '
  'tiene vuelta. La clave de idempotencia es el id de la fila de order_status_history.';

revoke execute on function public.change_order_status(jsonb) from public, anon;
grant  execute on function public.change_order_status(jsonb) to authenticated;
