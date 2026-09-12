-- ============================================================================
-- LOS RECORDATORIOS NO SE BORRAN EN DURO.
--
-- La migracion anterior (`los_recordatorios`) creo la policy de escritura como
-- `for all`, copiada de la primera migracion de RLS. Y `for all` INCLUYE
-- DELETE: el comentario de esa migracion decia "sin policy de DELETE, como
-- todas", y el codigo decia lo contrario.
--
-- Es exactamente el error que el catalogo ya tuvo y corrigio en
-- `arreglos_de_la_revision` (seccion 4), por la razon del README 7: un DELETE
-- duro nunca llega a una replica que estaba desconectada. La PC que estuvo sin
-- red se queda con el recordatorio para siempre —y avisandolo—, porque nadie le
-- puede contar lo que ya no existe.
--
-- Lo atrapo `espejoDeRls.test.ts` ("ninguna tabla de public tiene policy de
-- DELETE") antes de que saliera del repositorio. Se corrige con una migracion
-- nueva y no editando la anterior porque la anterior ya esta aplicada en dev:
-- asi los archivos y el historial de la base dicen lo mismo, y prod recibe las
-- dos en orden y termina en el mismo lugar.
--
-- Se reemplaza por select + insert + update. La ausencia de una policy de
-- delete ES la regla, igual que en el catalogo y en las tablas de dinero.
-- ============================================================================

drop policy if exists recordatorios_escribe on public.reminders;

create policy recordatorios_agrega on public.reminders
  for insert to authenticated with check (public.es_empleado());
create policy recordatorios_edita on public.reminders
  for update to authenticated using (public.es_empleado()) with check (public.es_empleado());
