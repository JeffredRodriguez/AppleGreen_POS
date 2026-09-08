-- ============================================================================
-- EL MOTIVO DE LA ANULACION: LIBRE Y OPCIONAL.
--
-- Hasta ahora el RPC rechazaba una anulacion sin texto, y la pantalla ofrecia
-- seis frases cerradas. El argumento de la lista era el reporte de fin de mes:
-- con texto libre, "se equivoco" y "error" son dos cosas distintas y el dueño
-- no puede contar cuanto se pierde por errores de cocina.
--
-- Lo que ese argumento no miraba es lo que pasa en el mostrador. Quien anula
-- tiene a alguien enfrente esperando, y ninguna de las seis dice lo que de
-- verdad paso: se elige la mas parecida, y el reporte termina contando frases
-- que nadie eligio por su significado. Un numero limpio de datos sucios.
--
-- ----------------------------------------------------------------------------
-- LO QUE HACE AUDITABLE UNA ANULACION NO ES EL MOTIVO, y eso no cambia:
--
--   `order_status_history`  quien la anulo y cuando
--   `cancelled_by`          desde que sesion se autorizo la devolucion
--   `cash_movements`        la plata que salio del cajon, con su turno
--
-- Eso es lo que la separa de un borrado (README 5.12). El motivo ayuda a
-- ENTENDERLA despues; no es lo que la hace contable.
--
-- EL COSTO, escrito: no hay como agrupar las anulaciones por causa. El dia que
-- ese numero haga falta habra que leer los textos a mano, o volver a cerrar la
-- lista — y esta vez con las frases que la gente escribio, que es mejor punto
-- de partida que seis inventadas de antemano.
--
-- ----------------------------------------------------------------------------
-- El movimiento de caja SI sigue llevando texto siempre: es plata saliendo del
-- cajon y su `reason` es lo que se lee en el arqueo. Sin motivo escrito dice
-- que fue, aunque no diga por que.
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
    -- Vacio y ausente son lo mismo, y los dos terminan en NULL: dos valores
    -- que significan lo mismo obligan a preguntar por los dos en cada consulta.
    v_motivo := nullif(btrim(coalesce(payload->>'reason', '')), '');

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
        coalesce(
          'Devolución por anular la orden: ' || v_motivo,
          'Devolución por anular la orden'
        ),
        v_orden, v_cuando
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
  'tiene vuelta. El motivo es libre y opcional: lo que hace auditable la anulacion es el '
  'rastro y cancelled_by, no el texto. La clave de idempotencia es el id de la fila de '
  'order_status_history.';

revoke execute on function public.change_order_status(jsonb) from public, anon;
grant  execute on function public.change_order_status(jsonb) to authenticated;
