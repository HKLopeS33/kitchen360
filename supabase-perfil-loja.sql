-- PERFIL DA LOJA MAIS COMPLETO: logo, bairro e especialidades — pode rodar de novo.
alter table public.restaurants add column if not exists logo_url text;
alter table public.restaurants add column if not exists neighborhood text;
alter table public.restaurants add column if not exists tags text[];
alter table public.restaurants drop constraint if exists restaurants_tags_check;
alter table public.restaurants add constraint restaurants_tags_check check (tags is null or cardinality(tags) <= 5);
alter table public.restaurants drop constraint if exists restaurants_neighborhood_check;
alter table public.restaurants add constraint restaurants_neighborhood_check check (neighborhood is null or char_length(neighborhood) <= 40);
notify pgrst, 'reload schema';
select count(*) filter (where logo_url is not null) as com_logo, count(*) as lojas from public.restaurants;
