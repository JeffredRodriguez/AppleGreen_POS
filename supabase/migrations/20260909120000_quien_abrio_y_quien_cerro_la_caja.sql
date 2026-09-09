-- ============================================================================
-- QUIEN ABRIO Y QUIEN CERRO LA CAJA LO ELIGE LA PANTALLA.
--
-- ----------------------------------------------------------------------------
-- POR QUE, SI HAY UNA SESION ABIERTA.
--
-- Es la misma excepcion que se declaro para `changed_by` en el rastro de una
-- orden (migracion `entregada_y_quien_la_movio`), por el mismo hecho del
-- mostrador: hay UNA sesion abierta y VARIAS manos. La caja queda logueada
-- desde que se abre a las seis de la mañana, y quien cuenta el cajon a las once
-- de la noche casi nunca es quien puso el PIN.
--
-- Con `opened_by` y `closed_by` sacados de `auth_employee_id()`, la lista de
-- cierres decia siempre el mismo nombre: en la pantalla del negocio, veinte
-- cierres seguidos firmados por la misma persona. Un dato que no distingue a
-- nadie no prueba nada, y ocupa lugar fingiendo que si.
--
-- EL COSTO, ESCRITO: estos dos campos pasan a ser una DECLARACION y no una
-- prueba. Quien esta frente a la pantalla puede cerrar la caja a nombre de
-- otro. Se acepta porque el dato que reemplaza —siempre el mismo nombre— no
-- probaba nada tampoco, y porque lo que de verdad sostiene el arqueo no es la
-- firma: es `expected_amount`, que lo calcula ESTE servidor con las ordenes que
-- existen aca (README 5.6) y que ninguna pantalla puede tocar.
--
-- ES OPCIONAL, y no es descuido: en el buzon puede haber aperturas y cierres
-- encolados antes de hoy que no traen el campo. Exigirlo los convertiria en
-- rechazos permanentes. Sin el se cae a la sesion, que es lo que decian antes.
--
-- Y SE VALIDA. Un uuid cualquiera es una clave foranea rota o, peor, un
-- empleado dado de baja al que se le atribuye el cierre de anoche. Tiene que
-- ser un empleado que exista, este activo y no este borrado.
--
-- ----------------------------------------------------------------------------
-- Y EL DESGLOSE PUEDE VENIR VACIO.
--
-- La pantalla tiene dos formas de decir cuanta plata hay: contar denominacion
-- por denominacion, o escribir el monto. La segunda existe porque hay noches en
-- que el cajon ya se conto en la mano.
--
-- Del lado del servidor no hay nada que cambiar —`coalesce(..., '[]'::jsonb)`
-- ya aceptaba la ausencia— y se deja escrito aca para que quien lea esta
-- funcion no crea que un `[]` es un error de la pantalla. La regla "o no esta,
-- o suma el monto" vive en `openShiftPayloadSchema` y en
-- `closeShiftPayloadSchema`: es un error de tecleo de quien cuenta, y se atrapa
-- con la persona ahi y la plata en la mano, no a las once de la noche desde el
-- buzon.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. open_shift — igual que antes, con el autor resuelto antes de insertar.
--
-- El resto del cuerpo no cambia: la idempotencia por el id del cliente y la
-- adopcion de las huerfanas del mismo dia de negocio quedan como estaban.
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
  v_autor     uuid;
  v_dia       date;
  v_adoptadas integer;
begin
  v_quien := public.auth_employee_id();

  if not public.es_empleado() or v_quien is null then
    raise exception 'no hay un empleado autenticado' using errcode = '42501';
  end if;

  v_id := (payload->>'id')::uuid;

  -- QUIEN LA ABRIO. Sin el campo, quien tiene la sesion: es lo que decian las
  -- aperturas encoladas antes de que este campo existiera.
  v_autor := coalesce(nullif(payload->>'openedBy', '')::uuid, v_quien);

  if v_autor <> v_quien and not exists (
    select 1 from public.employees
     where id = v_autor and is_active and deleted_at is null
  ) then
    raise exception 'el empleado % no puede figurar como quien abrio la caja', v_autor
      using errcode = '23503';
  end if;

  insert into public.cash_shifts (id, opened_at, opened_by, opening_amount, opening_breakdown)
  values (
    v_id,
    coalesce((payload->>'openedAt')::timestamptz, now()),
    v_autor,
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
  'Idempotente por el id del cliente. `openedBy` lo elige la pantalla y se valida; '
  'sin el campo, la sesion.';


-- ----------------------------------------------------------------------------
-- 2. close_shift — lo mismo, y `expected_amount` sigue saliendo de aca.
--
-- Que la firma la elija la pantalla no toca lo que sostiene el arqueo: los tres
-- numeros se siguen calculando con las ordenes que EXISTEN en este servidor, y
-- un turno ya cerrado sigue devolviendo `alreadyExisted` sin recalcular nada.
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
  v_autor    uuid;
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

  v_autor := coalesce(nullif(payload->>'closedBy', '')::uuid, v_quien);

  if v_autor <> v_quien and not exists (
    select 1 from public.employees
     where id = v_autor and is_active and deleted_at is null
  ) then
    raise exception 'el empleado % no puede figurar como quien cerro la caja', v_autor
      using errcode = '23503';
  end if;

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
         closed_by         = v_autor,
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
  'servidor (README 5.6). Un turno ya cerrado devuelve alreadyExisted=true sin recalcular. '
  '`closedBy` lo elige la pantalla y se valida; sin el campo, la sesion.';
