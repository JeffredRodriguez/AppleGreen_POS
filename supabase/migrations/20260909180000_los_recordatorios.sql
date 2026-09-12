-- ============================================================================
-- LOS RECORDATORIOS: una nota con hora.
--
-- El alquiler, la patente, el agua, un salario, una deuda. No es una tabla de
-- tareas con estados ni un calendario: es lo minimo para que algo con fecha no
-- se pase, y lo unico que la app hace con ella es avisar cuatro veces antes.
--
-- ----------------------------------------------------------------------------
-- POR QUE ES UNA TABLA DEL NEGOCIO Y NO UN ARCHIVO EN LA PC.
--
-- Guardarlo local seria mas barato hoy —una sola maquina— y estaria mal por dos
-- motivos. El primero: reinstalar la app borraria los pagos programados, y ese
-- es justo el momento en que a nadie se le ocurre que habia uno. El segundo: el
-- proyecto tiene UNA forma de guardar cosas —la replica y su motor de sync— y
-- una segunda, aunque sea un JSON, es una segunda copia de seguridad que
-- mantener, un segundo formato que migrar y un lugar mas donde mirar cuando
-- algo falta.
--
-- ----------------------------------------------------------------------------
-- `notified` Y LA INSIGNIA SON DOS PREGUNTAS DISTINTAS.
--
-- `notified` es cuantos de los cuatro avisos YA SE MOSTRARON, y nunca baja: es
-- lo unico que evita que el aviso de "faltan tres dias" vuelva a saltar en cada
-- arranque de la app.
--
-- El numero de la insignia NO sale de esta columna: se calcula con `due_at` y
-- el reloj, en el cliente. Guardarlo seria guardar algo que cambia solo con el
-- paso del tiempo — una columna que habria que reescribir todos los dias para
-- que siga siendo cierta.
--
-- ----------------------------------------------------------------------------
-- CRUD NORMAL, COMO EL CATALOGO.
--
-- No es una tabla de dinero: no toca ningun total, ningun arqueo y ninguna
-- venta. Entra por policies de insert y update, sin RPC — igual que
-- `categories`, `products` y `promotions` (README 5.11).
--
-- Y sin policy de DELETE, como todas: sacar un recordatorio de la lista es
-- marcarlo con `deleted_at`, no borrarlo.
-- ============================================================================

create table if not exists public.reminders (
  id         uuid primary key,
  title      text        not null,
  -- Un INSTANTE y no una fecha: "el 22 a las 12" es una hora concreta, y de
  -- ella salen los cuatro avisos.
  due_at     timestamptz not null,
  notified   integer     not null default 0,
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid        not null references public.employees(id),
  deleted_at timestamptz,

  -- Cuatro avisos: siete dias, tres, uno y el mismo dia. Un numero fuera de
  -- rango no es un aviso de mas: es un contador roto que dejaria de frenar los
  -- avisos repetidos, o los frenaria todos.
  constraint reminders_avisos_en_rango check (notified between 0 and 4),
  -- Un titulo vacio es un recordatorio que no recuerda nada.
  constraint reminders_titulo_no_vacio check (btrim(title) <> '')
);

comment on table public.reminders is
  'Notas con hora del negocio (alquiler, patente, servicios). Cuatro avisos antes '
  'de la fecha: 7 dias, 3, 1 y el mismo dia.';

comment on column public.reminders.notified is
  'Cuantos de los cuatro avisos ya se mostraron. Nunca baja. La insignia NO sale '
  'de aca: se calcula con due_at y el reloj.';

-- Lo que se consulta es "los pendientes, del mas proximo al mas lejano".
create index if not exists reminders_por_fecha on public.reminders (due_at);


-- ----------------------------------------------------------------------------
-- RLS — lectura y escritura para los dos roles, como el catalogo.
--
-- El empleado tambien puede anotar y marcar: en un negocio de dos personas, un
-- permiso que el empleado no tiene obliga al dueño a estar presente para todo.
-- El control es el rastro (`created_by`), no la puerta (README 5.8).
-- ----------------------------------------------------------------------------

alter table public.reminders enable row level security;

create policy recordatorios_lee on public.reminders
  for select to authenticated using (public.es_empleado());
create policy recordatorios_escribe on public.reminders
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());
