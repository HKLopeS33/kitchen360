-- =====================================================================
-- TELEFONE DO CLIENTE NA COMANDA — rode inteiro no SQL Editor (PaPum).
-- Pode rodar de novo.
-- A loja vê o telefone só de quem fez pedido pago nela, para a entrega.
-- =====================================================================
create or replace function public.store_order_phone(p_order uuid)
returns text language sql stable security definer set search_path = public as $$
  select nullif(trim(p.phone), '')
    from public.orders o
    join public.restaurants r on r.id = o.restaurant_id
    join public.profiles p on p.id = o.client_id
   where o.id = p_order and o.status <> 'awaiting_payment'
     and (r.owner_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.store_order_phone(uuid) from public, anon;
grant execute on function public.store_order_phone(uuid) to authenticated;

select 'pronto' as telefone_na_comanda;
