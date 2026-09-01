-- ============================================================================
-- EL CATALOGO Y SUS FOTOS.  (README 8, F3)
--
-- Dos cosas que faltaban y que se descubrieron mirando, no leyendo:
--
--   1. El catalogo NO tenia ni un CHECK. Todas las tablas de dinero recibieron
--      el suyo en F1 —`orders_montos_no_negativos`, `order_items_...`— y la
--      tabla donde NACE el precio se quedo sin ninguno. Un producto con
--      precio -1500 entraba sin protestar, y de ahi salia a `unit_price`, a
--      `line_total` y al total de la orden.
--
--   2. El bucket de imagenes existia SOLO en el dashboard de dev, sin una sola
--      policy. O sea: no existe en produccion, y en dev nadie puede ni subir
--      ni leer. Comprobado contra la API, no deducido:
--
--        subir  -> 403 "new row violates row-level security policy"
--        leer   -> 404 "Object not found"   (que es como Storage dice 403)
--
--      Es el mismo agujero que tuvieron las sync rules durante toda F1
--      apuntando a las tablas `spike_*`: la pieza vivia en una consola web y
--      no habia nada contra que compararla.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. EL PRECIO ES DINERO, Y EL DINERO TIENE REGLAS.
--
-- `price` es entero de colones, como todo el dinero del proyecto (README 5.4).
-- Que no pueda ser negativo se valida tambien del lado del cliente, en
-- `@agk/core/schemas/catalogo`, y las dos comprobaciones tienen que decir lo
-- mismo — la de aca es la que vale, porque es la unica que no se puede saltar.
--
-- `price_delta` de las variantes NO lleva este freno, y es a proposito: "sin
-- queso -200" es una variante legitima y su delta es negativo de verdad. Lo
-- que no puede pasar es que el PRECIO BASE lo sea.
-- ----------------------------------------------------------------------------

alter table public.products
  add constraint products_precio_no_negativo check (price >= 0);

alter table public.categories
  add constraint categories_orden_no_negativo check (sort_order >= 0);


-- ----------------------------------------------------------------------------
-- 2. UN NOMBRE VACIO NO ES UN NOMBRE.
--
-- Sin esto, guardar el formulario con el campo en blanco crea un producto que
-- en la pantalla de tomar orden es un boton sin texto: imposible de reconocer
-- y —peor— imposible de buscar para arreglarlo. `btrim` porque un nombre de
-- tres espacios es igual de vacio y pasa cualquier `<> ''`.
-- ----------------------------------------------------------------------------

alter table public.products
  add constraint products_nombre_no_vacio check (btrim(name) <> '');

alter table public.categories
  add constraint categories_nombre_no_vacio check (btrim(name) <> '');


-- ----------------------------------------------------------------------------
-- 3. EL BUCKET DE LAS FOTOS, ESTA VEZ EN UNA MIGRACION.
--
-- `menu` en minuscula. En dev hay uno llamado `Menu` creado a mano durante el
-- spike, con seis webp huerfanos adentro; no se toca desde aca —borrar
-- archivos de alguien mas no es trabajo de una migracion— pero tampoco se
-- adopta: el que vale es el que esta escrito.
--
-- PRIVADO. Las fotos de un menu no son un secreto, pero un bucket publico es
-- una URL que responde a cualquiera para siempre, y no hace falta: el proceso
-- principal ya tiene el token de la sesion y descarga con el (README 5.2).
--
-- 2 MB y solo webp. El limite es del servidor y no un consejo de la pantalla:
-- lo que el recorte manda ronda los 30 KB, asi que 2 MB solo frena a alguien
-- subiendo un original de camara por otro camino. `image/webp` a secas porque
-- el recorte del cliente SIEMPRE encoda webp — aceptar jpeg y png ademas seria
-- permitir formatos que ninguna parte de la app produce.
--
-- `on conflict do nothing` para que aplicarla dos veces no falle, y para que en
-- produccion (F6) cree el bucket que alla todavia no existe.
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu', 'menu', false, 2097152, array['image/webp'])
on conflict (id) do nothing;


-- ----------------------------------------------------------------------------
-- 4. QUIEN PUEDE HACER QUE CON LAS FOTOS.
--
-- Mismo criterio que el catalogo (README 5.8): el empleado tambien administra
-- productos, asi que tambien sube fotos. El control es el rastro, no la puerta.
--
-- Y LA MISMA REGLA DE SIEMPRE: no hay policy de DELETE. La ausencia ES la
-- regla, igual que en las tablas de dinero y en el catalogo. Una foto borrada
-- no vuelve, y la PC que estaba sin red se queda con una fila apuntando a un
-- objeto que ya no existe.
--
-- El costo de no borrar es que cambiar la foto de un producto deja la anterior
-- huerfana. Es a proposito y se banca: cada foto pesa ~30 KB y cambiarlas es
-- raro. Si algun dia sobran, las limpia un trabajo del servidor con
-- `service_role` — que es quien puede, porque no depende de estas policies.
--
-- El UPDATE existe por una sola razon: Storage lo pide para el `upsert`, y el
-- upsert es lo que hace que reintentar una subida cortada no falle con 409.
-- ----------------------------------------------------------------------------

create policy fotos_lee on storage.objects
  for select to authenticated
  using (bucket_id = 'menu' and public.es_empleado());

create policy fotos_agrega on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu' and public.es_empleado());

create policy fotos_reemplaza on storage.objects
  for update to authenticated
  using (bucket_id = 'menu' and public.es_empleado())
  with check (bucket_id = 'menu' and public.es_empleado());
