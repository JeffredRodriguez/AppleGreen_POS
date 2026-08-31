-- ============================================================================
-- ROW LEVEL SECURITY.
--
-- La matriz del README 5.8, aplicada en la base. Es la MISMA matriz que
-- alimenta a @agk/core/roles.ts y al gating de navigation.ts, y por eso es casi
-- plana: los dos roles hacen lo mismo salvo gestionar empleados.
--
-- LA REGLA QUE ORDENA TODO ESTE ARCHIVO (README 5.11):
--
--   Las tablas de dinero NO TIENEN POLICY DE INSERT.
--
-- orders, order_items, order_payments, order_discounts, cash_shifts y
-- cash_movements se escriben unicamente desde funciones SECURITY DEFINER. El
-- cliente no puede insertar un pago suelto ni aunque quiera.
--
-- Por que: es lo que hace cumplible el invariante `Σ pagos == total`. Si el
-- cliente pudiera insertar en order_payments, un error de red a la mitad
-- dejaria una orden cobrada de mas o de menos, y ninguna restriccion de la base
-- lo impediria.
--
-- Consecuencia directa, y esta escrita para que nadie la descubra depurando: el
-- motor de sync NO PUEDE subir estas tablas por CRUD normal. Su cola tiene que
-- mapearlas al RPC, en app/uploadHandlers.ts.
--
-- El catalogo si se escribe directo: no es dinero, es un agregado suelto, y sus
-- ediciones ni siquiera se difieren offline (README 5.1).
-- ============================================================================

alter table public.categories           enable row level security;
alter table public.products             enable row level security;
alter table public.variant_groups       enable row level security;
alter table public.variants             enable row level security;
alter table public.employees            enable row level security;
alter table public.orders               enable row level security;
alter table public.order_items          enable row level security;
alter table public.order_payments       enable row level security;
alter table public.order_discounts      enable row level security;
alter table public.order_status_history enable row level security;
alter table public.promotions           enable row level security;
alter table public.cash_shifts          enable row level security;
alter table public.cash_movements       enable row level security;
alter table public.sync_operations      enable row level security;


-- ----------------------------------------------------------------------------
-- CATALOGO — lectura y escritura para los dos roles.
--
-- El empleado SI puede editar precios (README 5.8). No es un descuido: en un
-- negocio de dos personas, un permiso que el empleado no tiene obliga al dueño
-- a estar presente para todo. El control es el rastro, no la puerta.
-- ----------------------------------------------------------------------------

create policy catalogo_lee on public.categories
  for select to authenticated using (public.es_empleado());
create policy catalogo_escribe on public.categories
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy productos_lee on public.products
  for select to authenticated using (public.es_empleado());
create policy productos_escribe on public.products
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy grupos_lee on public.variant_groups
  for select to authenticated using (public.es_empleado());
create policy grupos_escribe on public.variant_groups
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy variantes_lee on public.variants
  for select to authenticated using (public.es_empleado());
create policy variantes_escribe on public.variants
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());

create policy promociones_lee on public.promotions
  for select to authenticated using (public.es_empleado());
create policy promociones_escribe on public.promotions
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());


-- ----------------------------------------------------------------------------
-- EMPLEADOS — la UNICA celda de la matriz que separa a los dos roles.
--
-- Todos leen: el tablero muestra quien tomo cada orden, y sin lectura los
-- nombres del rastro no se pueden resolver. Solo el dueño escribe: dar de alta,
-- editar, desactivar y cambiar PIN.
--
-- pin_hash queda expuesto a la lectura de cualquier empleado, y es a proposito:
-- Ajustes tiene que poder comparar contra los hashes existentes para hacer
-- cumplir que los PIN sean unicos (README 5.8), y un hash salteado no se puede
-- imponer con un indice unico. Es un hash, no un PIN.
-- ----------------------------------------------------------------------------

create policy empleados_lee on public.employees
  for select to authenticated using (public.es_empleado());

create policy empleados_los_gestiona_el_dueno on public.employees
  for all to authenticated using (public.es_dueno()) with check (public.es_dueno());


-- ----------------------------------------------------------------------------
-- LAS TABLAS DE DINERO — SOLO LECTURA.
--
-- Sin INSERT, sin UPDATE, sin DELETE. No es un olvido: es la decision del
-- README 5.11, y la ausencia de esas policies ES el mecanismo. Todo lo que
-- escribe aca entra por create_order() y las demas funciones SECURITY DEFINER,
-- que corren como dueñas de la tabla y por eso no las frena RLS.
--
-- Si alguien agrega una policy de INSERT aca, rompe el invariante sin darse
-- cuenta. Por eso queda dicho en este comentario y no solo en el README.
-- ----------------------------------------------------------------------------

create policy ordenes_lee on public.orders
  for select to authenticated using (public.es_empleado());

create policy lineas_lee on public.order_items
  for select to authenticated using (public.es_empleado());

create policy pagos_lee on public.order_payments
  for select to authenticated using (public.es_empleado());

create policy descuentos_lee on public.order_discounts
  for select to authenticated using (public.es_empleado());

create policy historial_lee on public.order_status_history
  for select to authenticated using (public.es_empleado());

create policy turnos_lee on public.cash_shifts
  for select to authenticated using (public.es_empleado());

create policy movimientos_lee on public.cash_movements
  for select to authenticated using (public.es_empleado());


-- ----------------------------------------------------------------------------
-- LA COLA Y EL BUZON.
--
-- sync_operations es bookkeeping del cliente: las claves de idempotencia de los
-- UPDATE y los rechazos permanentes. No es dinero —no hay monto— asi que se
-- escribe directo. Aparece en Ajustes y en la reconciliacion diaria.
-- ----------------------------------------------------------------------------

create policy cola_lee on public.sync_operations
  for select to authenticated using (public.es_empleado());
create policy cola_escribe on public.sync_operations
  for all to authenticated using (public.es_empleado()) with check (public.es_empleado());


-- ----------------------------------------------------------------------------
-- Y SE VA EL RESTO DEL SPIKE.
-- La funcion quedo huerfana cuando se tiraron sus tablas.
-- ----------------------------------------------------------------------------

drop function if exists public.spike_create_order(jsonb);
