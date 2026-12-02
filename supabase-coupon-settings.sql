-- =====================================================================
-- CUPOM: % DE DESCONTO, QUANTIDADE E INTERVALO AJUSTÁVEIS — rode inteiro
-- (pode rodar de novo). Rode DEPOIS de supabase-coupons.sql.
--
-- Valores no painel admin (aba Cupons):
--   coupon_percent       = 20   (% de desconto)
--   coupon_uses          = 5    (unidades com desconto por cupom)
--   coupon_cooldown_days = 15   (a loja só pode pedir 1 cupom a cada N dias)
-- Cupons já aprovados continuam com o % que tinham quando foram pedidos.
-- =====================================================================

insert into public.app_settings (key, value, updated_at) values ('coupon_percent', '20', now())
  on conflict (key) do update set value = '20', updated_at = now();
insert into public.app_settings (key, value, updated_at) values ('coupon_uses', '5', now())
  on conflict (key) do nothing;
insert into public.app_settings (key, value, updated_at) values ('coupon_cooldown_days', '15', now())
  on conflict (key) do nothing;

-- Valores públicos (a loja vê o % e o intervalo no painel dela).
drop policy if exists "app_settings_select_all" on public.app_settings;
create policy "app_settings_select_all" on public.app_settings
  for select using (
    key in ('monthly_fee', 'commission_percent', 'admin_mp_public_key', 'auto_cancel_minutes', 'auto_cancel_fee',
            'coupon_percent', 'coupon_uses', 'coupon_cooldown_days')
    or public.is_admin()
  );

create or replace function public.setting_num(p_key text, p_default numeric)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select nullif(trim(value), '')::numeric from public.app_settings where key = p_key), p_default);
$$;

-- Pedido da loja: % e quantidade das configurações; 1 pedido a cada N dias.
create or replace function public.store_coupons_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rid  uuid;
  v_days int := greatest(public.setting_num('coupon_cooldown_days', 15)::int, 0);
  v_last timestamptz;
begin
  select restaurant_id into v_rid from public.menu_items where id = new.menu_item_id;
  if v_rid is null or v_rid <> new.restaurant_id then raise exception 'Escolha um item do seu cardápio'; end if;

  if exists (
    select 1 from public.store_coupons c
    where c.restaurant_id = new.restaurant_id
      and (c.status = 'pending' or (c.status = 'approved' and public.coupon_used(c.id) < c.uses_total))
  ) then
    raise exception 'Sua loja já tem um cupom pedido ou em uso.';
  end if;

  -- Intervalo entre pedidos (pedidos recusados não contam).
  select max(requested_at) into v_last from public.store_coupons
   where restaurant_id = new.restaurant_id and status <> 'rejected';
  if v_last is not null and v_last > now() - make_interval(days => v_days) then
    raise exception 'Você pode pedir um novo cupom a partir de %.',
      to_char((v_last + make_interval(days => v_days)) at time zone 'America/Recife', 'DD/MM/YYYY');
  end if;

  new.percent    := least(greatest(public.setting_num('coupon_percent', 20), 1), 50);
  new.uses_total := least(greatest(public.setting_num('coupon_uses', 5)::int, 1), 100);
  new.status := 'pending';
  new.requested_by := auth.uid(); new.requested_at := now(); new.decided_at := null; new.admin_note := null;
  return new;
end;
$$;

-- Avisos com o % e a quantidade do cupom.
create or replace function public.store_coupons_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_store text; v_owner uuid; v_item text; v_pct text;
begin
  select name, owner_id into v_store, v_owner from public.restaurants where id = new.restaurant_id;
  select name into v_item from public.menu_items where id = new.menu_item_id;
  v_pct := replace(trim(to_char(new.percent, 'FM990.##')), '.', ',') || '%';
  v_pct := regexp_replace(v_pct, ',%$', '%');
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system', 'Pedido de cupom: ' || coalesce(v_store, 'loja'),
           new.uses_total || ' cupons de ' || v_pct || ' em "' || coalesce(v_item, 'item') || '". Toque para aprovar.',
           jsonb_build_object('kind', 'coupon_request', 'coupon_id', new.id, 'restaurant_id', new.restaurant_id, 'url', '/admin?aba=cupons')
    from public.profiles p where p.role = 'admin';
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected') and v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'system',
      case when new.status = 'approved' then 'Cupom aprovado! 🎉' else 'Cupom não aprovado' end,
      case when new.status = 'approved'
        then '"' || coalesce(v_item, 'Item') || '" está com ' || v_pct || ' de desconto nas ' || new.uses_total || ' primeiras vendas. O desconto volta como crédito na sua mensalidade.'
        else coalesce(nullif(new.admin_note, ''), 'Fale com a equipe Pá Pum para saber mais.') end,
      jsonb_build_object('kind', 'coupon_decision', 'coupon_id', new.id, 'url', '/meu-restaurante?aba=promocoes'));
  end if;
  return new;
end;
$$;

-- Crédito na mensalidade com texto genérico (o % pode variar).
create or replace function public.orders_coupon_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_disc numeric;
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered' then
    select coalesce(sum((e->>'coupon_discount')::numeric), 0) into v_disc
    from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) e
    where e ? 'coupon_discount';
    if v_disc > 0 then
      insert into public.store_charges (restaurant_id, order_id, amount, reason)
      values (new.restaurant_id, new.id, -v_disc, 'Crédito do cupom · pedido #' || new.order_number)
      on conflict (order_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
