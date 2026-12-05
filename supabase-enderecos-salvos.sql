-- ENDEREÇOS SALVOS DO CLIENTE (Casa, Trabalho...) — pode rodar de novo.
-- Lista em profiles.saved_addresses: [{label, street, number, reference}]. Máx. 5.
alter table public.profiles add column if not exists saved_addresses jsonb not null default '[]'::jsonb;
alter table public.profiles drop constraint if exists profiles_saved_addresses_check;
alter table public.profiles add constraint profiles_saved_addresses_check
  check (jsonb_typeof(saved_addresses) = 'array' and jsonb_array_length(saved_addresses) <= 5);
notify pgrst, 'reload schema';
select count(*) as perfis from public.profiles;
