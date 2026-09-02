-- ============================================================================
-- LAS VARIANTES TAMBIEN SE APAGAN.
--
-- `variant_groups` y `variants` bajaron a la replica desde F1 y tienen sus
-- policies de insert y de update desde `arreglos_de_la_revision`. Lo que nunca
-- tuvieron es COMO SACAR UNA: no hay policy de DELETE en ninguna tabla —y
-- `agrupar.ts` rechaza el DELETE de todas, porque RLS lo FILTRA en vez de
-- rechazarlo y PostgREST contesta 204 sin haber borrado nada— asi que el
-- borrado suave es el unico borrado que existe en este proyecto.
--
-- Sin `deleted_at`, un tamaño cargado por error se quedaba para siempre en el
-- selector del mostrador. Se podia crear y no se podia sacar.
--
-- La columna viaja hasta la replica igual que la de products (sync-streams):
-- un DELETE de verdad nunca le llega a una PC que estaba desconectada, asi que
-- la fila baja MARCADA y el cliente la esconde. Que llegue es lo que hace que
-- el borrado se propague.
--
-- NO SE AGREGA `is_active`. En products son dos cosas distintas —"se acabo
-- hoy" y "ya no se vende"— y por eso son dos columnas. Una variante no se
-- acaba: o esta en la carta o no esta. Una sola columna, sin la regla de
-- "las dos siempre juntas" que products necesita.
-- ============================================================================

alter table public.variant_groups add column if not exists deleted_at timestamptz(6);
alter table public.variants       add column if not exists deleted_at timestamptz(6);

comment on column public.variant_groups.deleted_at is
  'Borrado suave. Viaja a la replica para que el borrado se propague.';
comment on column public.variants.deleted_at is
  'Borrado suave. Viaja a la replica para que el borrado se propague.';


-- ----------------------------------------------------------------------------
-- LOS CHECK QUE FALTABAN.
--
-- Es el mismo agujero que tenia el catalogo antes de `el_catalogo_y_sus_fotos`:
-- las tablas se escriben por CRUD normal, o sea que del otro lado NO hay un RPC
-- que valide. Entre un formulario mal llenado y la base solo estan los schemas
-- de Zod —que corren en la maquina de quien escribe— y estos CHECK, que son los
-- unicos que no se pueden saltar.
--
-- `min` y `max` van entre comillas: son nombres de funcion de agregacion, y sin
-- comillas el parser los toma como tales adentro de la expresion del CHECK.
--
-- `price_delta` SIGUE SIN FRENO, y es a proposito: "sin queso −200" es una
-- variante legitima y su delta es negativo de verdad. Lo que protege el total
-- es `unitPriceWithVariants`, con su piso en cero, y el espejo `greatest(0,...)`
-- del RPC.
-- ----------------------------------------------------------------------------

alter table public.variant_groups
  add constraint variant_groups_nombre_no_vacio check (btrim(name) <> '');

alter table public.variants
  add constraint variants_nombre_no_vacio check (btrim(name) <> '');

-- `min <= max` y `max >= 1`. Un grupo con max 0 no deja elegir nada y ocupa
-- lugar en la pantalla; uno con min > max no se puede satisfacer nunca — el
-- mostrador quedaria pidiendo una eleccion imposible para poder agregar el
-- producto.
alter table public.variant_groups
  add constraint variant_groups_rango_sano check (
    "min" >= 0 and "max" >= 1 and "min" <= "max"
  );

comment on constraint variant_groups_rango_sano on public.variant_groups is
  'min 0 = opcional, min 1 = obligatorio. max es cuantas se pueden elegir a la vez.';
