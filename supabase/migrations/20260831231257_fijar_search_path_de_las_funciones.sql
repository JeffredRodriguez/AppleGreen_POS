-- ============================================================================
-- SEARCH_PATH FIJO EN LAS SEIS FUNCIONES.
--
-- Lo levanto el linter de Supabase despues de aplicar RLS, y tiene razon: no es
-- cosmetico. Estas seis funciones son las que deciden TODAS las politicas. Con
-- search_path mutable, quien pueda crear objetos en un esquema que venga antes
-- en la ruta puede cambiar a que tabla resuelve `employees` dentro de la misma
-- funcion que decide quien es empleado.
--
-- search_path = '' obliga a nombrar todo con su esquema, que es como ya estaban
-- escritas (public.employees, auth.jwt()). No cambia una linea de logica, y se
-- verifico despues: business_day_of sigue dando 2026-08-28 en el corte exacto,
-- y sin JWT el rol sigue siendo 'none'.
--
-- create_order no esta en la lista porque nacio con `set search_path to
-- 'public'`, que es lo que corresponde a una SECURITY DEFINER.
-- ============================================================================

alter function public.business_day_of(timestamptz)    set search_path = '';
alter function public.custom_access_token_hook(jsonb) set search_path = '';
alter function public.auth_employee_id()              set search_path = '';
alter function public.auth_employee_role()            set search_path = '';
alter function public.es_empleado()                   set search_path = '';
alter function public.es_dueno()                      set search_path = '';
