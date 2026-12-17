-- Foto do cardápio que o robô do WhatsApp manda para o cliente, uma por dia da semana.
-- Pode rodar mais de uma vez. Não apaga as fotos já escolhidas.
begin;

-- {"0": domingo, ..., "6": sábado, "all": serve para os dias sem foto própria}
alter table public.whatsapp_bots add column if not exists menu_photos jsonb not null default '{}'::jsonb;

create or replace function public.chatbot_menu_photos(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (coalesce(public.is_admin(), false) or exists (select 1 from public.restaurants where id = p_restaurant and owner_id = auth.uid())) then
    raise exception 'Loja não encontrada.';
  end if;
  return coalesce((select b.menu_photos from public.whatsapp_bots b where b.restaurant_id = p_restaurant), '{}'::jsonb);
end $$;

-- p_url vazio = tira a foto do dia. O WhatsApp só aceita JPG e PNG.
create or replace function public.chatbot_set_menu_photo(p_restaurant uuid, p_day text, p_url text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_url text := nullif(trim(coalesce(p_url, '')), '');
begin
  if not (coalesce(public.is_admin(), false) or exists (select 1 from public.restaurants where id = p_restaurant and owner_id = auth.uid())) then
    raise exception 'Loja não encontrada.';
  end if;
  if p_day is null or p_day !~ '^([0-6]|all)$' then raise exception 'Escolha o dia da foto.'; end if;
  if v_url is not null and (length(v_url) > 500 or v_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/imagens/[A-Za-z0-9/_.-]+\.(jpg|jpeg|png)$') then
    raise exception 'Envie a foto em JPG ou PNG.';
  end if;
  update public.whatsapp_bots
     set menu_photos = case when v_url is null then menu_photos - p_day else menu_photos || jsonb_build_object(p_day, v_url) end, updated_at = now()
   where restaurant_id = p_restaurant returning menu_photos into v;
  if not found then raise exception 'Esta loja ainda não tem chatbot.'; end if;
  return v;
end $$;
revoke all on function public.chatbot_menu_photos(uuid), public.chatbot_set_menu_photo(uuid, text, text) from public, anon;
grant execute on function public.chatbot_menu_photos(uuid), public.chatbot_set_menu_photo(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;

select 'ok' as foto_do_cardapio, count(*) as lojas_com_chatbot from public.whatsapp_bots;
