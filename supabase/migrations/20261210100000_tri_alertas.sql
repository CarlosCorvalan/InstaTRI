-- Alertas al celular (web push) de InstaTRI.
-- tri_push_subs: una fila por celular/navegador suscripto (lo da el navegador al activar las alertas).
-- tri_alertas_enviadas: rojos de calidad ya avisados, para no repetirlos.
-- Las claves VAPID y el token de la corrida automática viven en Vault (nunca en el repo).
create table if not exists public.tri_push_subs (
  endpoint  text primary key,
  p256dh    text not null,
  auth      text not null,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  creado    timestamptz not null default now()
);
alter table public.tri_push_subs enable row level security;

create policy push_subs_own_select on public.tri_push_subs
  for select to authenticated using (user_id = (select auth.uid()));
create policy push_subs_own_insert on public.tri_push_subs
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.lm_es_operario()) and not (select private.lm_es_invitado()));
create policy push_subs_own_update on public.tri_push_subs
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy push_subs_own_delete on public.tri_push_subs
  for delete to authenticated using (user_id = (select auth.uid()));

create table if not exists public.tri_alertas_enviadas (
  clave    text primary key,
  enviado  timestamptz not null default now()
);
alter table public.tri_alertas_enviadas enable row level security;  -- sin políticas: solo la función

-- Claves VAPID (Vault "vapid_public" / "vapid_private") y token del cron (Vault "alertas_cron_token").
create or replace function public.alertas_config()
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'pub',  (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public'),
    'priv', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private'));
$$;
create or replace function public.alertas_token_ok(t text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'alertas_cron_token' and decrypted_secret = t);
$$;
revoke all on function public.alertas_config() from public, anon, authenticated;
revoke all on function public.alertas_token_ok(text) from public, anon, authenticated;
grant execute on function public.alertas_config() to service_role;
grant execute on function public.alertas_token_ok(text) to service_role;

-- Resumen diario a las 8 (Argentina) = 11:00 UTC. El job se crea aparte (ver ALERTAS.md).

-- Permisos: en este proyecto las tablas nuevas no traen select/insert para service_role por defecto.
grant select, insert, update, delete on public.tri_push_subs to service_role;
grant select, insert, update, delete on public.tri_alertas_enviadas to service_role;
revoke all on public.tri_push_subs from anon;
revoke all on public.tri_alertas_enviadas from anon, authenticated;
revoke truncate, references, trigger on public.tri_push_subs from authenticated;
