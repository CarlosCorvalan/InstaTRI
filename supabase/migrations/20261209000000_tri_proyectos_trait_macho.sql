alter table public.tri_proyectos add column if not exists trait_macho boolean;
comment on column public.tri_proyectos.trait_macho is 'Trait en el macho (calidad: umbrales de panojas con polen y aislamiento). Null = sin dato, se usa sin trait.';
