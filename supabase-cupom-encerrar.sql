-- A LOJA PODE ENCERRAR UM CUPOM ANTES DE ACABAR — pode rodar de novo.
-- O cupom sai do cardápio na hora (status 'finished'). Cupons já usados continuam valendo
-- para os pedidos feitos. O admin recebe um aviso.
create or replace function public.end_store_coupon(p_coupon uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_c public.store_coupons; v_store text; v_item text;
begin
  select c.* into v_c from public.store_coupons c
  join public.restaurants r on r.id = c.restaurant_id
  where c.id = p_coupon and (r.owner_id = auth.uid() or public.is_admin());
  if not found then raise exception 'Cupom não encontrado.'; end if;
  if v_c.status not in ('pending', 'approved') then raise exception 'Este cupom já foi encerrado.'; end if;

  update public.store_coupons
     set status = case when v_c.status = 'pending' then 'rejected' else 'finished' end,
         decided_at = coalesce(decided_at, now()),
         admin_note = case when v_c.status = 'pending' then 'Cancelado pela loja.' else coalesce(admin_note, 'Encerrado pela loja.') end
   where id = p_coupon;

  select name into v_store from public.restaurants where id = v_c.restaurant_id;
  select name into v_item from public.menu_items where id = v_c.menu_item_id;
  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system', 'Cupom encerrado pela loja: ' || coalesce(v_store, 'loja'),
         '"' || coalesce(v_item, 'item') || '" · ' || public.coupon_used(v_c.id) || ' de ' || v_c.uses_total || ' cupons usados.',
         jsonb_build_object('kind', 'coupon_request', 'coupon_id', v_c.id, 'url', '/admin?aba=cupons')
  from public.profiles p where p.role = 'admin';
end;
$$;
revoke all on function public.end_store_coupon(uuid) from public, anon;
grant execute on function public.end_store_coupon(uuid) to authenticated;
notify pgrst, 'reload schema';
select 'ok' as encerrar_cupom;
