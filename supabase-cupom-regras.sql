-- =====================================================================
-- NOVAS REGRAS DO CUPOM PEDIDO PELA LOJA — rode inteiro (pode rodar de novo).
-- Rode DEPOIS de supabase-cupom-oferta.sql.
--
-- 1) Dividido 50/50: a loja pede 20% → Pá Pum paga 10%, a loja 10%.
-- 2) Teto por loja por mês: o Pá Pum devolve no máximo R$ 15 em cupons por mês.
-- 3) Máximo de R$ 5 por cupom (por unidade) pagos pelo Pá Pum.
--    O cliente continua com o desconto cheio; o que passar do teto é da loja.
-- 4) Só loja com mensalidade paga e em dia pode pedir (teste grátis não pode).
-- 5) Intervalo de 30 dias entre pedidos.
-- Ofertas feitas pelo admin seguem a divisão escolhida na oferta, mas também
-- respeitam os tetos 2 e 3.
-- Valores ajustáveis em app_settings (veja abaixo).
-- =====================================================================
insert into public.app_settings (key, value) values
  ('coupon_platform_share', '50'),      -- % do desconto pago pelo Pá Pum nos pedidos da loja
  ('coupon_platform_unit_max', '5'),    -- R$ máximo por cupom pago pelo Pá Pum
  ('coupon_platform_month_cap', '15')   -- R$ máximo por loja por mês
on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('coupon_cooldown_days', '30')
on conflict (key) do update set value = '30';

-- Pedido da loja: só em dia, a cada 30 dias, dividido.
create or replace function public.store_coupons_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rid  uuid;
  v_days int := greatest(public.setting_num('coupon_cooldown_days', 30)::int, 0);
  v_share numeric := least(greatest(public.setting_num('coupon_platform_share', 50), 0), 100);
  v_last timestamptz;
  v_r public.restaurants;
begin
  select restaurant_id into v_rid from public.menu_items where id = new.menu_item_id;
  if v_rid is null or v_rid <> new.restaurant_id then raise exception 'Escolha um item do cardápio da loja.'; end if;

  -- ── Oferta do admin ──
  if new.origin = 'admin' then
    if not public.is_admin() then raise exception 'Só o admin pode oferecer cupons.'; end if;
    if exists (
      select 1 from public.store_coupons c
      where c.menu_item_id = new.menu_item_id
        and (c.status in ('pending', 'offered') or (c.status = 'approved' and public.coupon_used(c.id) < c.uses_total))
    ) then
      raise exception 'Este item já tem um cupom ativo ou aguardando resposta.';
    end if;
    new.percent := least(greatest(coalesce(new.percent, 20), 1), 50);
    new.uses_total := least(greatest(coalesce(new.uses_total, 5), 1), 100);
    new.platform_percent := least(greatest(coalesce(new.platform_percent, new.percent), 0), new.percent);
    new.status := 'offered';
    new.requested_by := auth.uid(); new.requested_at := now(); new.decided_at := null;
    return new;
  end if;

  -- ── Pedido da loja ──
  new.origin := 'store';
  select * into v_r from public.restaurants where id = new.restaurant_id;
  if not public.is_admin() and not (v_r.subscription_status = 'active' and coalesce(v_r.subscription_active_until, now()) > now()) then
    raise exception 'Cupons ficam disponíveis para lojas com a mensalidade paga e em dia.';
  end if;
  if exists (
    select 1 from public.store_coupons c
    where c.restaurant_id = new.restaurant_id
      and (c.status in ('pending', 'offered') or (c.status = 'approved' and public.coupon_used(c.id) < c.uses_total))
  ) then
    raise exception 'Sua loja já tem um cupom pedido, oferecido ou em uso.';
  end if;

  select max(requested_at) into v_last from public.store_coupons
   where restaurant_id = new.restaurant_id and origin = 'store' and status <> 'rejected';
  if v_last is not null and v_last > now() - make_interval(days => v_days) then
    raise exception 'Você pode pedir um novo cupom a partir de %.',
      to_char((v_last + make_interval(days => v_days)) at time zone 'America/Recife', 'DD/MM/YYYY');
  end if;

  new.percent    := least(greatest(public.setting_num('coupon_percent', 20), 1), 50);
  new.uses_total := least(greatest(public.setting_num('coupon_uses', 5)::int, 1), 100);
  new.platform_percent := round(new.percent * v_share / 100, 2);
  new.status := 'pending';
  new.requested_by := auth.uid(); new.requested_at := now(); new.decided_at := null; new.admin_note := null;
  return new;
end;
$$;

-- Crédito na mensalidade: parte do Pá Pum, no máx. R$ 5 por cupom e R$ 15 por loja no mês.
create or replace function public.orders_coupon_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_disc numeric;
  v_unit_max numeric := greatest(public.setting_num('coupon_platform_unit_max', 5), 0);
  v_cap numeric := greatest(public.setting_num('coupon_platform_month_cap', 15), 0);
  v_used numeric;
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered' then
    select coalesce(sum(least(
             (e->>'coupon_discount')::numeric
               * case when c.id is null or c.percent <= 0 then 1
                      else least(coalesce(c.platform_percent, c.percent), c.percent) / c.percent end,
             v_unit_max * greatest(coalesce((e->>'coupon_units')::int, (e->>'quantity')::int, 1), 1)
           )), 0)
      into v_disc
    from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) e
    left join public.store_coupons c on c.id::text = e->>'coupon_id'
    where e ? 'coupon_discount';

    -- Já devolvido este mês em cupons para esta loja.
    select coalesce(-sum(amount), 0) into v_used from public.store_charges
    where restaurant_id = new.restaurant_id and amount < 0 and reason like 'Crédito do cupom%'
      and created_at >= date_trunc('month', now() at time zone 'America/Recife') at time zone 'America/Recife';

    v_disc := round(least(v_disc, greatest(v_cap - v_used, 0)), 2);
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
select key, value from public.app_settings
where key in ('coupon_platform_share', 'coupon_platform_unit_max', 'coupon_platform_month_cap', 'coupon_cooldown_days', 'coupon_percent', 'coupon_uses');
