-- Calidad de lotes TRI (inspecciones de campo exportadas a Excel desde Power BI).
-- Cada carga reemplaza todos los datos: el Excel trae la campaña completa.
create table if not exists public.tri_calidad_cargas (
  id bigserial primary key,
  cargado timestamptz not null default now(),
  archivo text,
  hoja text,
  filas int not null,
  columnas jsonb not null,           -- encabezados en el orden del Excel
  usuario uuid default auth.uid(),
  email text default (auth.jwt() ->> 'email')
);

create table if not exists public.tri_calidad (
  id bigserial primary key,
  carga_id bigint not null references public.tri_calidad_cargas(id) on delete cascade,
  proyecto text,                     -- ITR001, ITR034-A …
  fecha date,                        -- fecha de la visita, si el Excel la trae
  datos jsonb not null               -- la fila completa: {"Encabezado": valor, …}
);
create index if not exists tri_calidad_proyecto on public.tri_calidad (proyecto, fecha);
create index if not exists tri_calidad_carga on public.tri_calidad (carga_id);

alter table public.tri_calidad_cargas enable row level security;
alter table public.tri_calidad enable row level security;

-- Lectura: logueados menos el invitado. Escritura: solo por la función tri_calidad_subir.
create policy calidad_cargas_read on public.tri_calidad_cargas for select to authenticated
  using (not (select private.lm_es_invitado()));
create policy calidad_read on public.tri_calidad for select to authenticated
  using (not (select private.lm_es_invitado()));
revoke insert, update, delete on public.tri_calidad, public.tri_calidad_cargas from anon, authenticated;
grant select on public.tri_calidad, public.tri_calidad_cargas to authenticated;

create or replace function public.tri_calidad_subir(p_archivo text, p_hoja text, p_columnas jsonb, p_filas jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_n int := jsonb_array_length(p_filas);
begin
  if auth.uid() is null or (select private.lm_es_invitado()) then
    raise exception 'No autorizado';
  end if;
  if v_n = 0 or v_n > 20000 then
    raise exception 'El Excel tiene % filas (máximo 20000)', v_n;
  end if;
  if jsonb_typeof(p_columnas) <> 'array' then
    raise exception 'Columnas inválidas';
  end if;

  insert into public.tri_calidad_cargas (archivo, hoja, filas, columnas)
  values (left(p_archivo, 200), left(p_hoja, 100), v_n, p_columnas)
  returning id into v_id;

  delete from public.tri_calidad where carga_id <> v_id;

  insert into public.tri_calidad (carga_id, proyecto, fecha, datos)
  select v_id,
         nullif(left(f ->> 'proyecto', 30), ''),
         case when f ->> 'fecha' ~ '^\d{4}-\d{2}-\d{2}$' then (f ->> 'fecha')::date end,
         coalesce(f -> 'datos', '{}'::jsonb)
  from jsonb_array_elements(p_filas) f;

  return v_id;
end;
$$;
revoke all on function public.tri_calidad_subir(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.tri_calidad_subir(text, text, jsonb, jsonb) to authenticated;
