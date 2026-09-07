-- ============================================================================
-- EL QUINTO ESTADO, Y QUIEN MOVIO LA ORDEN.
--
-- Dos cambios que llegan juntos porque los dos son de `change_order_status` y
-- separarlos serian dos `create or replace` de la misma funcion en el mismo
-- dia.
--
-- ----------------------------------------------------------------------------
-- 1. `delivered`.
--
-- `ready` dice "la cocina termino"; no habia como decir "el cliente se la
-- llevo". Sin ese paso, una orden lista se queda en el tablero para siempre y
-- la unica forma de sacarla de la vista era ANULARLA — o sea, contarla como
-- una perdida y devolver la plata. Es exactamente el error que el 5.12 existe
-- para evitar, y el tablero lo estaba empujando.
--
-- No toca ningun reporte: los cinco filtran por `status <> 'cancelled'`, nunca
-- por `= 'ready'`, asi que una orden entregada sigue contando como vendida.
-- `close_shift` ni siquiera mira el estado — suma los pagos en efectivo de las
-- ordenes del turno— y `settle_order` solo bloquea las anuladas.
--
-- SE PUEDE ANULAR UNA ENTREGADA. Se descubre despues: la comida salio mal, el
-- cliente vuelve. La devolucion y el motivo son los de siempre, y prohibirlo
-- dejaria ese error sin ninguna salida contable.
--
-- ----------------------------------------------------------------------------
-- 2. `changed_by` LO ELIGE LA PANTALLA, y es una excepcion declarada.
--
-- Hasta hoy salia de `auth_employee_id()`, igual que `applied_by` y
-- `cancelled_by`, y por la misma razon: un rastro que la pantalla elige se
-- puede escribir a nombre de otro.
--
-- Lo que cambia es un hecho del mostrador, no una comodidad: hay UNA sesion
-- abierta y VARIAS manos. La caja queda logueada todo el dia y la orden la
-- prepara quien este libre. Con `changed_by` sacado de la sesion, el historial
-- de las cinco columnas diria siempre el mismo nombre — y un historial que no
-- distingue a nadie no prueba nada mientras ocupa lugar fingiendo que si.
--
-- EL COSTO, escrito: este campo pasa a ser una DECLARACION y no una prueba.
-- Quien este frente a la pantalla puede anotar un avance a nombre de otro. Lo
-- que sigue siendo prueba es `cancelled_by` —que es plata— y se deja saliendo
-- de la sesion, aunque el rastro de la misma anulacion diga otro nombre.
--
-- ES OPCIONAL, y eso no es descuido. En el buzon hay cambios de estado viejos,
-- encolados antes de este dia, que no traen el campo. Exigirlo los convertiria
-- en rechazos permanentes: se cae a la sesion, que es lo que decian antes.
--
-- Y SE VALIDA. Un uuid cualquiera en `changed_by` es una clave foranea rota o,
-- peor, un empleado dado de baja al que se le atribuye trabajo de hoy. Tiene
-- que ser un empleado que exista, este activo y no este borrado.
-- ============================================================================

alter type "OrderStatus" add value if not exists 'delivered' after 'ready';

-- ============================================================================
-- Y la funcion, entera.
--
-- El cuerpo de aca es el de la migracion anterior con tres cambios: el estado
-- nuevo en la tabla de transiciones, `v_autor` resuelto antes de escribir, y
-- ese autor en la fila del rastro. El resto —la idempotencia por el id del
-- rastro, el `for update`, el payout del efectivo— queda igual.
--
-- NO se toca el enum en ningun literal de DDL de este archivo: `add value` no
-- se puede USAR en la misma transaccion que lo agrega. El cuerpo de una funcion
-- plpgsql es texto hasta que corre, y las comparaciones de la tabla son sobre
-- `text`, asi que la unica conversion —`v_nuevo::"OrderStatus"`— ocurre en
-- ejecucion, cuando el valor ya existe hace rato.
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

  -- EL ESPEJO DE `transitions.ts`. La misma tabla, de este lado, porque un
  -- evento de sync fuera de orden puede llegar con un 'preparing' emitido
  -- ANTES de una anulacion — y reviviria una orden anulada (README 5.20).
  if not (
       (v_actual = 'pending'   and v_nuevo in ('preparing', 'cancelled'))
    or (v_actual = 'preparing' and v_nuevo in ('ready', 'cancelled'))
    or (v_actual = 'ready'     and v_nuevo in ('delivered', 'cancelled'))
    or (v_actual = 'delivered' and v_nuevo = 'cancelled')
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
    -- autorizo la devolucion. El rastro puede decir otro nombre y esta bien:
    -- son dos preguntas distintas —quien lo hizo y desde donde se autorizo— y
    -- juntarlas en una sola columna era perder la segunda.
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
  'Avanza o anula una orden con la tabla de transiciones del README 5.20, incluido '
  'delivered. Anular devuelve el efectivo como cash_movement payout en el turno '
  'abierto (5.12) y deja cancelled_by en la sesion, aunque el rastro lleve el autor '
  'que declaro la pantalla. La clave de idempotencia es el id de la fila de '
  'order_status_history.';

revoke execute on function public.change_order_status(jsonb) from public, anon;
grant  execute on function public.change_order_status(jsonb) to authenticated;
