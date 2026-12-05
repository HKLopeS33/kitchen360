-- =====================================================================
-- OFERTA DE CUPOM PELO ADMIN — rode inteiro (pode rodar de novo).
-- Rode DEPOIS de supabase-coupons.sql e supabase-coupon-settings.sql.
--
-- 1) O admin escolhe loja, item, % de desconto, quantidade e quanto o Pá Pum paga.
-- 2) A loja recebe a notificação e ACEITA ou RECUSA.
-- 3) Aceito: o desconto entra no cardápio.
-- 4) Pedido entregue: só a parte do Pá Pum vira crédito na mensalidade.
--    A parte da loja é o desconto que ela deixou de receber.
--    Ex.: 20% de desconto, Pá Pum paga 10% → a loja recebe metade do desconto de volta.
-- =====================================================================

alter table public.store_coupons add column if not exists origin text not null default 'store';
alter table public.store_coupons add column if not exists platform_percent numeric(5,2);

alter table public.store_coupons drop constraint if exists store_coupons_origin_check;
alter table public.store_coupons add constraint store_coupons_origin_check check (origin in ('store', 'admin'));

alter table public.store_coupons drop constraint if exists store_coupons_status_check;
alter table public.store_coupons add constraint store_coupons_status_check
  check (status in ('pending', 'offered', 'approved', 'rejected', 'declined', 'finished'));

alter table public.store_coupons drop constraint if exists store_coupons_platform_percent_check;
alter table public.store_coupons add constraint store_coupons_platform_percent_check
  check (platform_percent is null or (platform_percent >= 0 and platform_percent <= percent));

-- O admin também pode criar (a oferta).
drop policy if exists "store_coupons_insert" on public.store_coupons;
create policy "store_coupons_insert" on public.store_coupons for insert with check (
  public.is_admin()
  or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
);

-- Cadastro: oferta do admin (valores dele) ou pedido da loja (regras do painel).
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

  -- ── Pedido da loja (como antes: o Pá Pum paga tudo) ──
  new.origin := 'store';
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
  new.platform_percent := new.percent;
  new.status := 'pending';
  new.requested_by := auth.uid(); new.requested_at := now(); new.decided_at := null; new.admin_note := null;
  return new;
end;
$$;

-- A loja aceita ou recusa a oferta.
create or replace function public.respond_coupon_offer(p_coupon uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v_c public.store_coupons;
begin
  select c.* into v_c from public.store_coupons c
  join public.restaurants r on r.id = c.restaurant_id
  where c.id = p_coupon and r.owner_id = auth.uid();
  if not found then raise exception 'Cupom não encontrado.'; end if;
  if v_c.status <> 'offered' then raise exception 'Este cupom já foi respondido.'; end if;

  update public.store_coupons
     set status = case when p_accept then 'approved' else 'declined' end, decided_at = now()
   where id = p_coupon;
  return case when p_accept then 'approved' else 'declined' end;
end;
$$;
revoke all on function public.respond_coupon_offer(uuid, boolean) from public, anon;
grant execute on function public.respond_coupon_offer(uuid, boolean) to authenticated;

-- Avisos.
create or replace function public.store_coupons_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_store text; v_owner uuid; v_item text; v_pct text; v_split text;
  fmt constant text := 'FM990.##';
begin
  select name, owner_id into v_store, v_owner from public.restaurants where id = new.restaurant_id;
  select name into v_item from public.menu_items where id = new.menu_item_id;
  v_pct := regexp_replace(replace(trim(to_char(new.percent, fmt)), '.', ','), ',$', '') || '%';

  if tg_op = 'INSERT' and new.origin = 'admin' and v_owner is not null then
    v_split := case
      when coalesce(new.platform_percent, new.percent) >= new.percent then 'O Pá Pum paga todo o desconto (volta como crédito na sua mensalidade).'
      when coalesce(new.platform_percent, 0) = 0 then 'O desconto é por conta da loja.'
      else 'O Pá Pum paga ' || regexp_replace(replace(trim(to_char(new.platform_percent, fmt)), '.', ','), ',$', '') || '% e a loja '
           || regexp_replace(replace(trim(to_char(new.percent - new.platform_percent, fmt)), '.', ','), ',$', '') || '%.' end;
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'system', 'Oferta de cupom: ' || v_pct || ' em "' || coalesce(v_item, 'item') || '"',
      new.uses_total || ' cupons de ' || v_pct || ' de desconto. ' || v_split || ' Toque para aceitar ou recusar.',
      jsonb_build_object('kind', 'coupon_offer', 'coupon_id', new.id, 'url', '/meu-restaurante?aba=promocoes'));

  elsif tg_op = 'INSERT' then
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system', 'Pedido de cupom: ' || coalesce(v_store, 'loja'),
           new.uses_total || ' cupons de ' || v_pct || ' em "' || coalesce(v_item, 'item') || '". Toque para aprovar.',
           jsonb_build_object('kind', 'coupon_request', 'coupon_id', new.id, 'restaurant_id', new.restaurant_id, 'url', '/admin?aba=cupons')
    from public.profiles p where p.role = 'admin';

  elsif new.status is distinct from old.status and old.status = 'offered' and new.status in ('approved', 'declined') then
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system',
      case when new.status = 'approved' then 'Cupom aceito: ' else 'Cupom recusado: ' end || coalesce(v_store, 'loja'),
      v_pct || ' em "' || coalesce(v_item, 'item') || '"' || case when new.status = 'approved' then ' já está no cardápio.' else '.' end,
      jsonb_build_object('kind', 'coupon_offer_answer', 'coupon_id', new.id, 'url', '/admin?aba=cupons')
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

-- Crédito na mensalidade: só a parte do Pá Pum.
create or replace function public.orders_coupon_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_disc numeric;
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered' then
    select coalesce(sum(
             (e->>'coupon_discount')::numeric
             * case when c.id is null or c.percent <= 0 then 1
                    else least(coalesce(c.platform_percent, c.percent), c.percent) / c.percent end
           ), 0)
      into v_disc
    from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) e
    left join public.store_coupons c on c.id::text = e->>'coupon_id'
    where e ? 'coupon_discount';
    v_disc := round(v_disc, 2);
    if v_disc > 0 then
      insert into public.store_charges (restaurant_id, order_id, amount, reason)
      values (new.restaurant_id, new.id, -v_disc, 'Crédito do cupom · pedido #' || new.order_number)
      on conflict (order_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

-- Painel: inclui origem e parte do Pá Pum.
drop function if exists public.coupon_overview(uuid);
create function public.coupon_overview(p_restaurant uuid default null)
returns table (
  id uuid, restaurant_id uuid, restaurant_name text, menu_item_id uuid, item_name text, item_price numeric,
  percent numeric, uses_total integer, used integer, status text, requested_at timestamptz, decided_at timestamptz,
  admin_note text, origin text, platform_percent numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.restaurant_id, r.name, c.menu_item_id, m.name, m.price, c.percent, c.uses_total,
         public.coupon_used(c.id), c.status, c.requested_at, c.decided_at, c.admin_note,
         c.origin, coalesce(c.platform_percent, c.percent)
  from public.store_coupons c
  join public.restaurants r on r.id = c.restaurant_id
  left join public.menu_items m on m.id = c.menu_item_id
  where (public.is_admin() and (p_restaurant is null or c.restaurant_id = p_restaurant))
     or (r.owner_id = auth.uid() and (p_restaurant is null or c.restaurant_id = p_restaurant))
  order by (c.status in ('pending', 'offered')) desc, c.requested_at desc;
$$;
grant execute on function public.coupon_overview(uuid) to authenticated;

notify pgrst, 'reload schema';

-- Conferência: deve mostrar as 2 colunas novas
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'store_coupons' and column_name in ('origin', 'platform_percent');
