-- =====================================================================
-- WhatsApp e Instagram da loja (botões na página da loja)
-- Pode rodar de novo.
-- =====================================================================
alter table public.restaurants add column if not exists whatsapp  text;
alter table public.restaurants add column if not exists instagram text;

alter table public.restaurants drop constraint if exists restaurants_whatsapp_check;
alter table public.restaurants add constraint restaurants_whatsapp_check
  check (whatsapp is null or whatsapp ~ '^[0-9]{10,13}$');
alter table public.restaurants drop constraint if exists restaurants_instagram_check;
alter table public.restaurants add constraint restaurants_instagram_check
  check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$');

notify pgrst, 'reload schema';

-- Conferência: as duas colunas devem aparecer
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'restaurants' and column_name in ('whatsapp', 'instagram');
