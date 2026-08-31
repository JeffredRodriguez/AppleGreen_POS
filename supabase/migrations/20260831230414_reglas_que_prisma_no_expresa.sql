-- ============================================================================
-- LO QUE PRISMA NO SABE DECLARAR.
--
-- Va en su propio archivo a proposito: regenerar el schema desde Prisma
-- reescribe la migracion anterior entera, y si esto viviera ahi se perderia en
-- silencio la primera vez que alguien agregue una columna.
--
-- Las tres cosas son del README y son de la PRIMERA migracion, no de despues.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. EL ESPEJO SQL DE businessDayOf()  (README 5.5)
--
-- La misma regla que packages/core/src/time.ts: hora local de Costa Rica, y si
-- todavia no son las 5 de la mañana la venta es del dia anterior.
--
-- Restar el corte ANTES de tomar la fecha hace las dos cosas de una: a las
-- 04:59 locales, menos cinco horas cae en las 23:59 del dia anterior; a las
-- 05:00 en punto cae en las 00:00 del mismo dia. Ese borde exacto es el que un
-- '<' de mas corre entero, y el test de paridad lo comprueba en los dos lados.
--
-- STABLE y no IMMUTABLE: `at time zone` depende de la base de datos de zonas
-- horarias, que puede actualizarse. Alcanza — business_day se MATERIALIZA al
-- insertar (README 7), asi que esta funcion sirve para que los reportes
-- agrupen en la base, no para una columna generada.
-- ----------------------------------------------------------------------------

create or replace function public.business_day_of(instant timestamptz)
returns date
language sql
stable
as $$
  select ((instant at time zone 'America/Costa_Rica') - interval '5 hours')::date;
$$;

comment on function public.business_day_of(timestamptz) is
  'Dia de negocio del README 5.5. Espejo de businessDayOf() en @agk/core/time.ts. '
  'Si divergen, los totales del mes se corren de a una venta y nadie lo detecta '
  'hasta que el dueño reclama: el test de paridad es obligatorio.';


-- ----------------------------------------------------------------------------
-- 2. cash_shifts.difference ES COLUMNA GENERADA  (README 7)
--
-- No se calcula en el cliente: una sola definicion, imposible de
-- desincronizar. Prisma la emitio como columna normal, asi que se reemplaza.
-- ----------------------------------------------------------------------------

alter table public.cash_shifts drop column if exists difference;

alter table public.cash_shifts
  add column difference integer
  generated always as (counted_amount - expected_amount) stored;

comment on column public.cash_shifts.difference is
  'Generada: counted_amount - expected_amount. Nula mientras el turno este abierto.';


-- ----------------------------------------------------------------------------
-- 3. EL SIGNO LO LLEVA EL MONTO  (README 7)
--
-- 'add' entra plata, 'drop' y 'payout' la sacan. Con el signo garantizado, el
-- total del turno es sum(amount) y no un `case` por tipo repetido en cada
-- consulta — que es como una de esas consultas termina olvidando un tipo.
-- ----------------------------------------------------------------------------

alter table public.cash_movements
  add constraint cash_movements_signo_segun_kind check (
    (kind = 'add'    and amount > 0) or
    (kind in ('drop', 'payout') and amount < 0)
  );


-- ----------------------------------------------------------------------------
-- 4. EL DINERO NUNCA ES NEGATIVO DONDE NO PUEDE SERLO
--
-- No esta pedido con estas palabras en el README, pero si lo esta el
-- invariante que protege: `total >= 0` sin importar cuantas promos se apilen
-- (5.16), y montos enteros en todas las columnas de dinero (5.15). El tipo
-- integer ya da lo segundo; esto da lo primero en la base, no solo en el
-- cliente.
-- ----------------------------------------------------------------------------

alter table public.orders
  add constraint orders_montos_no_negativos check (
    subtotal >= 0 and discount_total >= 0 and total >= 0 and tax_total = 0
  );

alter table public.orders
  add constraint orders_total_es_subtotal_menos_descuento check (
    total = subtotal - discount_total
  );

alter table public.order_items
  add constraint order_items_montos_no_negativos check (
    qty > 0 and unit_price >= 0 and line_total >= 0
  );

alter table public.order_payments
  add constraint order_payments_monto_no_negativo check (amount >= 0);

alter table public.order_discounts
  add constraint order_discounts_monto_no_negativo check (amount >= 0);
