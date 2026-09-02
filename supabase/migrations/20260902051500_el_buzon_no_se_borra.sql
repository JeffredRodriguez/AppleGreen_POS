-- ============================================================================
-- EL BUZÓN NO SE BORRA.
--
-- `cola_escribe` era `for all`, y `all` incluye DELETE. O sea que cualquiera
-- con un token de empleado podia hacer
--
--     DELETE /rest/v1/sync_operations
--
-- y desaparecer el registro de TODAS las ventas que no se pudieron subir. Es
-- exactamente lo que el README 5.11 promete que no puede pasar:
--
--   > nada se descarta jamas en silencio
--
-- Nadie lo hacia: `descartarDelBuzon` marca con un PATCH —deja el motivo, la
-- fecha y el rechazo original escritos— y ninguna otra parte del cliente toca
-- esa tabla. La puerta estaba abierta sin que nadie la usara, que es la peor
-- forma de estar abierta: no se nota hasta que alguien pasa.
--
-- Aparecio al escribir el test que afirma "ninguna tabla de public tiene policy
-- de DELETE" — la misma afirmacion sobre la que se apoya el rechazo de todo
-- DELETE en `agrupar.ts`. La afirmacion era falsa por una tabla.
--
-- Se reemplaza por select + insert + update, igual que se hizo con el catalogo
-- en `arreglos_de_la_revision`. La ausencia de la policy de delete ES la regla.
-- ============================================================================

drop policy cola_escribe on public.sync_operations;

create policy cola_agrega on public.sync_operations
  for insert to authenticated with check (public.es_empleado());

-- El UPDATE es lo que usa el buzon de verdad: `applied_at` para cerrar un
-- elemento resuelto, y `rejection` para dejar escrito por que se descarto.
create policy cola_edita on public.sync_operations
  for update to authenticated
  using (public.es_empleado())
  with check (public.es_empleado());
