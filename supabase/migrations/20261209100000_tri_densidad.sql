-- Densidad poblacional de cada proyecto TRI (visitas de densidad de Cropwise).
-- Una fila por proyecto y fecha de muestreo; plantas/ha de hembra, macho 1 y macho 2.
create table if not exists public.tri_densidad (
  id          bigint generated always as identity primary key,
  proyecto    text not null,
  fecha       date not null,
  dens_h      numeric,
  dens_m1     numeric,
  dens_m2     numeric,
  puntos      int,
  recuentos   jsonb,
  cargado     timestamptz not null default now(),
  unique (proyecto, fecha)
);

alter table public.tri_densidad enable row level security;

create policy densidad_read on public.tri_densidad
  for select to authenticated
  using (not (select private.lm_es_invitado()));
