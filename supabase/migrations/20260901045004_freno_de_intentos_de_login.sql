-- ============================================================================
-- EL FRENO DEL LOGIN.
--
-- `auth-pin` es la UNICA funcion que no puede exigir un JWT: el login ocurre
-- antes de que exista uno. Eso la deja publica, y un PIN son 10^6
-- combinaciones — sin freno, cualquiera con la anon key (que es publica por
-- diseno) puede probarlas todas desde afuera.
--
-- El costo de PBKDF2 ya es un freno: cada intento cuesta ~650 ms de CPU por
-- empleado, medido. Pero eso solo lo hace LENTO, y lento en paralelo sigue
-- siendo posible. Esto lo hace acotado.
--
-- Se cuenta por IP y no por dispositivo: el atacante elige su device_id, no su
-- origen. Y no se guarda el PIN probado, ni nada derivado de el.
--
-- CONSECUENCIA ACEPTADA: frenar una IP frena tambien al empleado de verdad que
-- este detras de ella. Se eligio asi porque el login SIN RED no pasa por aca —
-- valida contra los hashes de la replica local—, de modo que una IP frenada no
-- deja a nadie fuera del mostrador. Y son cinco minutos.
-- ============================================================================

create table public.auth_attempts (
  id uuid primary key default gen_random_uuid(),
  ip text not null,
  ok boolean not null,
  at timestamptz not null default now()
);

create index auth_attempts_ip_at_idx on public.auth_attempts (ip, at desc);

alter table public.auth_attempts enable row level security;

-- Sin NINGUNA policy: nadie la lee ni la escribe desde el cliente. Solo entra
-- por la edge function, que usa service_role. La ausencia de policies es el
-- mecanismo, igual que en las tablas de dinero (README 5.11).

comment on table public.auth_attempts is
  'Freno de fuerza bruta de auth-pin. Solo la escribe la edge function. Se poda con borrar_intentos_viejos().';

/**
 * Cuantos intentos FALLIDOS lleva esa IP en la ventana. La edge function decide
 * con esto; el numero de corte vive alla y no aca, porque es politica y no dato.
 */
create or replace function public.fallos_recientes(p_ip text, p_ventana interval)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.auth_attempts
  where ip = p_ip and not ok and at > now() - p_ventana;
$$;

revoke execute on function public.fallos_recientes(text, interval) from public, anon, authenticated;

/**
 * La poda. NADIE LA LLAMA TODAVIA, y conviene que este dicho: la funcion existe
 * y es correcta, pero no hay nada que la ejecute — pg_cron no esta instalado en
 * el proyecto (verificado).
 *
 * No urge: `fallos_recientes` solo mira los ultimos cinco minutos, asi que las
 * filas viejas no afectan a nadie salvo por el espacio, y un negocio de dos
 * personas genera unos pocos miles de filas al anio. Programarla va con el
 * endurecimiento de F6, junto con el respaldo nocturno.
 */
create or replace function public.borrar_intentos_viejos()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.auth_attempts where at < now() - interval '1 day';
$$;

revoke execute on function public.borrar_intentos_viejos() from public, anon, authenticated;
