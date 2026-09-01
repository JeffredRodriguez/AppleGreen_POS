-- ============================================================================
-- EL HOOK TENIA QUE PODER LEER employees. NO PODIA.
--
-- Al activar RLS quedo un cierre total que no se veia. GoTrue llama al
-- custom_access_token_hook con el rol `supabase_auth_admin`, que no es
-- superusuario, no evade RLS y no es dueno de la tabla. Las tres politicas de
-- employees eran `to authenticated`, asi que a ese rol NO LE APLICABA NINGUNA
-- y su SELECT devolvia cero filas.
--
-- La cadena completa: el hook no encontraba al empleado -> ningun token salia
-- con employee_role -> es_empleado() era falso para todo el mundo -> todas las
-- politicas denegaban -> la aplicacion entera cerrada. Desde el primer login,
-- en la PC del negocio.
--
-- Y lo peor era el sintoma. "Todo denegado" se lee como un problema de
-- politicas, y ahi es donde uno se pone a buscar. Es el mismo pozo que
-- documenta SPIKE.md con el `Database error querying schema`: la primera
-- hipotesis era plausible, encajaba con los sintomas, y era falsa.
--
-- OJO CON LO QUE NO ALCANZABA: el GRANT ya estaba puesto desde la migracion de
-- identidad. Tener el privilegio y que RLS te deje son dos cosas distintas, y
-- es justo la distincion que hace que este bug sea invisible al leer el codigo.
--
-- Se arregla con una policy explicita para ese rol, que es como lo documenta
-- Supabase, y no volviendo el hook SECURITY DEFINER: la policy dice exactamente
-- que puede leer, mientras que SECURITY DEFINER le daria esta tabla entera y
-- todas las demas, para siempre.
--
-- QUEDA POR COMPROBAR DE VERDAD: esto se prueba iniciando sesion y mirando el
-- JWT. Va con auth-pin, que es lo que sigue.
-- ============================================================================

grant usage on schema public to supabase_auth_admin;
grant select on table public.employees to supabase_auth_admin;

create policy el_hook_de_token_lee_empleados on public.employees
  as permissive for select to supabase_auth_admin
  using (true);
