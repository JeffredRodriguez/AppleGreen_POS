-- ============================================================================
-- LAS TABLAS DEL SPIKE, RESCATADAS ANTES DE TIRARLAS.
--
-- En F0 se crearon a mano y ningun script de spike/powersync/ las creaba: los
-- .mjs solo leen y escriben en ellas. Asi que al borrarlas de la base, volver a
-- correr el spike habria sido imposible sin reescribir esto de memoria.
--
-- SPIKE.md ya dio veredicto —los cinco criterios cumplidos, F2 desbloqueada— y
-- por eso las tablas se tiran en F1, como el propio documento manda. Este
-- archivo existe para que esa decision sea REVERSIBLE y no un acto de fe: si
-- alguna vez hay que reproducir un criterio, se corre esto y los scripts
-- vuelven a funcionar.
--
-- No es el modelo del proyecto. El modelo real es supabase/migrations/, y estas
-- tablas eran datos de juguete a proposito: sin variantes, sin empleados, sin
-- caja. Lo que probaban era el motor de sync, no el negocio.
-- ============================================================================

create table if not exists public.spike_categories (
  id            uuid primary key,
  name          text    not null,
  display_order integer not null default 0
);

create table if not exists public.spike_products (
  id           uuid primary key,
  category_id  uuid    not null references public.spike_categories(id),
  name         text    not null,
  price        integer not null,
  is_available boolean not null default true
);

create table if not exists public.spike_orders (
  id             uuid primary key,
  device_id      text    not null,
  seq            integer not null,
  business_day   date    not null,
  status         text    not null default 'pending',
  subtotal       integer not null,
  discount_total integer not null default 0,
  total          integer not null,
  created_at     timestamptz not null default now(),
  -- El mismo indice unico que lleva el modelo real: era parte de lo que el
  -- criterio 2 tenia que probar, que reenviar no duplica.
  unique (device_id, business_day, seq)
);

create table if not exists public.spike_order_items (
  id         uuid primary key,
  order_id   uuid    not null references public.spike_orders(id),
  product_id uuid    not null,
  qty        integer not null,
  unit_price integer not null,
  line_total integer not null
);

create table if not exists public.spike_order_payments (
  id       uuid primary key,
  order_id uuid    not null references public.spike_orders(id),
  method   text    not null,
  amount   integer not null
);

-- Los datos de juguete se generan con los propios scripts de criterio.
