-- =====================================================================
-- PAINEL DE CONVERSAS DO WHATSAPP — rode inteiro no SQL Editor (PaPum).
-- Rode DEPOIS de supabase-chatbot-whatsapp.sql. Pode rodar de novo.
-- Mostra, ao lado da conversa, os pedidos que esse cliente já fez NESTA loja
-- (acha o cliente pelo telefone). A loja não vê pedidos feitos em outras.
-- =====================================================================
create or replace function public.wa_customer(p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c public.wa_conversations; v jsonb;
begin
  select c.* into v_c from public.wa_conversations c
    join public.restaurants r on r.id = c.restaurant_id
   where c.id = p_conversation and r.owner_id = auth.uid();
  if not found then raise exception 'Conversa não encontrada.'; end if;

  with mine as (
    select o.id, o.order_number, o.status, o.total, o.created_at, o.client_name, o.delivery_address
      from public.orders o join public.profiles p on p.id = o.client_id
      cross join lateral (select regexp_replace(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') as d) t
     where o.restaurant_id = v_c.restaurant_id and o.status <> 'awaiting_payment'
       and length(t.d) in (10, 11) and length(v_c.customer) in (12, 13) and left(v_c.customer, 2) = '55'
       and right(t.d, 8) = right(v_c.customer, 8) and left(t.d, 2) = substr(v_c.customer, 3, 2)
  )
  select jsonb_build_object(
    'orders', (select count(*) from mine where status <> 'cancelled'),
    'spent', (select coalesce(sum(total), 0) from mine where status <> 'cancelled'),
    'name', (select client_name from mine order by created_at desc limit 1),
    'address', (select delivery_address from mine order by created_at desc limit 1),
    'recent', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select id, order_number, status, total, created_at from mine order by created_at desc limit 5) x), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.wa_customer(uuid) from public, anon;
grant execute on function public.wa_customer(uuid) to authenticated;

notify pgrst, 'reload schema';
select 'pronto' as painel_de_conversas;
