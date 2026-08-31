-- ============================================================================
-- LA IDENTIDAD VIAJA EN EL JWT.
--
-- SPIKE.md lo dejo pendiente con nombre y apellido: el proyecto heredo del demo
-- un custom access token hook configurado a nivel de proyecto, y quedo como
-- pass-through para no bloquear el spike. "En F1 se escribe la real, la que
-- mete employee_id y el rol en el JWT". Esto es esa.
--
-- Sin el hook, las politicas RLS no tienen con que decidir: `auth.uid()` da el
-- usuario de GoTrue, pero el rol del negocio —owner o employee— vive en
-- public.employees, y una politica que consulte esa tabla en cada fila es una
-- subconsulta por fila en cada lectura del tablero.
--
-- UN EMPLEADO ES UN USUARIO: `employees.id = auth.users.id`, el mismo uuid. Es
-- la union mas simple posible y evita una tabla de enlace que solo podria
-- desincronizarse. El login por PIN (5.8) resuelve el PIN contra el empleado y
-- emite la sesion de ESE usuario.
-- ============================================================================

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
as $$
declare
  v_id       uuid;
  v_role     text;
  v_activo   boolean;
  v_claims   jsonb;
  v_app_meta jsonb;
begin
  select e.id, e.role::text, e.is_active
    into v_id, v_role, v_activo
  from public.employees e
  where e.id = (event->>'user_id')::uuid
    and e.deleted_at is null;

  v_claims   := coalesce(event->'claims', '{}'::jsonb);
  v_app_meta := coalesce(v_claims->'app_metadata', '{}'::jsonb);

  -- FALLA CERRADO, igual que roles.ts en TypeScript. Un usuario de GoTrue que
  -- no tiene empleado —o que fue desactivado— no obtiene rol, y todas las
  -- politicas de abajo le dicen que no. El caso importa: desactivar a alguien
  -- en Ajustes tiene que cerrarle la puerta en el proximo token, no cuando a
  -- alguien se le ocurra revisar.
  if v_id is null or v_activo is not true then
    v_app_meta := v_app_meta - 'employee_id' - 'employee_role';
  else
    v_app_meta := v_app_meta
      || jsonb_build_object('employee_id', v_id, 'employee_role', v_role);
  end if;

  return jsonb_set(event, '{claims}', jsonb_set(v_claims, '{app_metadata}', v_app_meta));
end;
$$;

comment on function public.custom_access_token_hook(jsonb) is
  'Mete employee_id y employee_role en el JWT. Falla cerrado: sin empleado activo, sin claims.';

-- GoTrue llama al hook con su propio rol; sin estos grants el login falla con
-- un error que no nombra al hook.
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;

grant select on table public.employees to supabase_auth_admin;


-- ----------------------------------------------------------------------------
-- LOS DOS LECTORES DEL JWT.
--
-- Todas las politicas pasan por aca. Si mañana la identidad cambia de lugar
-- —otro claim, otro proveedor— se toca en dos funciones y no en treinta
-- politicas, que es como una de las treinta se queda vieja.
--
-- STABLE y no VOLATILE para que el planificador las evalue una vez por
-- consulta y no una vez por fila.
-- ----------------------------------------------------------------------------

create or replace function public.auth_employee_id()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'employee_id', '')::uuid;
$$;

create or replace function public.auth_employee_role()
returns text
language sql
stable
as $$
  -- 'none' y no NULL: comparar contra NULL da NULL, y una politica que devuelve
  -- NULL en vez de false es una politica que no se entiende de un vistazo.
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'employee_role', 'none');
$$;

/**
 * Si quien consulta es un empleado reconocido. El espejo de isRole() de
 * @agk/core/roles.ts: los dos fallan cerrado ante un rol que no esta en la
 * matriz, para que el dia que aparezca un tercero no herede permisos.
 */
create or replace function public.es_empleado()
returns boolean
language sql
stable
as $$
  select public.auth_employee_role() in ('owner', 'employee');
$$;

create or replace function public.es_dueno()
returns boolean
language sql
stable
as $$
  select public.auth_employee_role() = 'owner';
$$;
