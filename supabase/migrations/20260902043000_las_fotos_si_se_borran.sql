-- ============================================================================
-- LAS FOTOS SÍ SE BORRAN.
--
-- La migracion anterior dejo el bucket sin policy de DELETE, por analogia con
-- las tablas de dinero: "la ausencia de la policy ES la regla". La analogia
-- estaba mal, y el dueño del negocio la corrigio con un argumento concreto:
-- el plan de Supabase da poco almacenamiento, y cambiarle la foto a un
-- producto no puede dejar la anterior ocupando espacio para siempre.
--
-- Y la analogia no se sostiene mirando que se pierde en cada caso:
--
--   una fila de dinero borrada   -> una venta que ya no existe en ningun lado
--   una foto borrada             -> hay que volver a subirla
--
-- Lo primero es irreversible y no tiene quien lo note. Lo segundo se ve en la
-- pantalla el mismo dia y lo arregla quien la subio.
--
-- ----------------------------------------------------------------------------
-- LO QUE **SI** SIGUE VALIENDO DE LA REGLA VIEJA: nadie borra a ciegas.
--
-- El cliente no manda un DELETE porque cambio una foto. Lo que hace es
-- RECOLECTAR: pide la lista del bucket, pide al SERVIDOR que columnas
-- `image_url` existen, y borra lo que no aparece en ninguna — con un periodo
-- de gracia para no pisar una subida que todavia no escribio su fila.
--
-- Esa diferencia importa por el offline. Si se borrara la llave vieja en el
-- momento de cambiar la foto, y el UPDATE de la fila se quedara en la cola y
-- despues fuera rechazado, el servidor seguiria apuntando a un objeto que ya
-- no existe: la foto desapareceria en TODAS las PC. Preguntandole primero al
-- servidor, eso no puede pasar — mientras la fila diga la llave vieja, la
-- llave vieja se queda.
--
-- Ademas la recoleccion limpia lo que un borrado inmediato nunca veria: la
-- foto que se subio y despues se cancelo el formulario.
-- ============================================================================

create policy fotos_borra on storage.objects
  for delete to authenticated
  using (bucket_id = 'menu' and public.es_empleado());
