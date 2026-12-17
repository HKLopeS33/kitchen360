-- =====================================================================
-- CUPONS PELO PAINEL ADMIN (PaPum) — rode inteiro no SQL Editor. Pode rodar de novo.
--
-- 1) Cupom com código (ex.: PAPUM10): o cliente digita no carrinho e o desconto vale
--    no pedido, sem a taxa de entrega. Todas as lojas ou uma só.
-- 2) Não soma com o desconto de primeiro pedido: vale o maior dos dois.
-- 3) Quem paga é o PaPum: pedido entregue = crédito na mensalidade da loja.
-- 4) O admin altera e encerra os cupons de item das lojas. Se a mudança aumentar
--    a conta da loja, ela precisa aceitar de novo.
-- 5) A loja não consegue mudar itens nem descontos de um pedido já feito.
-- Este arquivo não liga nenhum desconto: isso é feito no painel (Admin > Cupons).
-- =====================================================================

-- 1) Cupons com código --------------------------------------------------
create table if not exists public.discount_codes (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9]{3,20}$'),
  percent          numeric(5,2) not null check (percent between 1 and 50),
  max_discount     numeric(10,2) not null check (max_discount between 1 and 200),
  min_order        numeric(10,2) not null default 0 check (min_order between 0 and 9999),
  restaurant_id    uuid references public.restaurants(id) on delete cascade, -- vazio = todas as lojas
  first_order_only boolean not null default false,
  uses_total       integer check (uses_total between 1 and 100000),          -- vazio = sem limite
  per_client       integer not null default 1 check (per_client between 1 and 100),
  ends_at          timestamptz,                                              -- vazio = sem data para acabar
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);
alter table public.discount_codes enable row level security;
drop policy if exists "discount_codes_admin" on public.discount_codes;
create policy "discount_codes_admin" on public.discount_codes for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.discount_codes from anon;
grant select, insert, update, delete on public.discount_codes to authenticated;

alter table public.orders add column if not exists discount_code text;
alter table public.orders add column if not exists discount_code_id uuid references public.discount_codes(id);
alter table public.orders add column if not exists code_discount numeric(10,2) not null default 0;
create index if not exists orders_discount_code on public.orders (discount_code_id) where discount_code_id is not null;

-- Pedidos que usaram o cupom (pagamento aberto segura a vaga por 30 minutos).
create or replace function public.discount_code_used(p_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.orders o
   where o.discount_code_id = p_id and o.status <> 'cancelled'
     and (o.status <> 'awaiting_payment' or o.created_at > now() - interval '30 minutes');
$$;
revoke all on function public.discount_code_used(uuid) from public, anon, authenticated;

-- Confere o cupom. A mesma regra serve para o carrinho e para o pedido.
create or replace function public.discount_code_quote(p_code text, p_restaurant uuid, p_client uuid, p_subtotal numeric)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.discount_codes; v_err text;
begin
  select * into c from public.discount_codes where code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if not found or not c.active then v_err := 'Cupom não encontrado. Confira o código.';
  elsif c.ends_at is not null and c.ends_at <= now() then v_err := 'Este cupom já venceu.';
  elsif c.restaurant_id is not null and c.restaurant_id is distinct from p_restaurant then
    v_err := 'Este cupom vale só na loja ' || coalesce((select name from public.restaurants where id = c.restaurant_id), 'escolhida') || '.';
  elsif p_client is null then v_err := 'Entre na sua conta para usar o cupom.';
  elsif c.uses_total is not null and public.discount_code_used(c.id) >= c.uses_total then v_err := 'Este cupom já acabou.';
  elsif c.first_order_only and public.client_had_order(p_client) then v_err := 'Este cupom vale só no primeiro pedido.';
  elsif (select count(*) from public.orders o where o.discount_code_id = c.id and o.client_id = p_client
           and o.status not in ('awaiting_payment', 'cancelled')) >= c.per_client then
    v_err := 'Você já usou este cupom.';
  elsif coalesce(p_subtotal, 0) < c.min_order then
    v_err := 'Este cupom vale para pedidos a partir de R$ ' || replace(to_char(c.min_order, 'FM999990.00'), '.', ',') || '.';
  end if;
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  return jsonb_build_object('ok', true, 'id', c.id, 'code', c.code, 'percent', c.percent, 'max', c.max_discount, 'min', c.min_order);
end $$;
revoke all on function public.discount_code_quote(text, uuid, uuid, numeric) from public, anon, authenticated;

create or replace function public.check_discount_code(p_code text, p_restaurant uuid, p_subtotal numeric)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.discount_code_quote(p_code, p_restaurant, auth.uid(), p_subtotal);
$$;
revoke all on function public.check_discount_code(text, uuid, numeric) from public;
grant execute on function public.check_discount_code(text, uuid, numeric) to anon, authenticated;

-- Aplica no pedido: depois do primeiro pedido ("zzz_orders_f...") e antes da entrega ("zzzz...").
create or replace function public.orders_apply_code()
returns trigger language plpgsql security definer set search_path = public as $$
declare q jsonb; v_base numeric; v_disc numeric;
begin
  new.discount_code_id := null; new.code_discount := 0;
  new.discount_code := nullif(upper(regexp_replace(coalesce(new.discount_code, ''), '\s', '', 'g')), '');
  if new.discount_code is null or new.source = 'counter' then new.discount_code := null; return new; end if;
  -- Um pedido de cada vez por cupom, para não passar da quantidade.
  perform pg_advisory_xact_lock(hashtext('code:' || new.discount_code));
  v_base := new.total + coalesce(new.first_order_discount, 0);
  q := public.discount_code_quote(new.discount_code, new.restaurant_id, new.client_id, v_base);
  if not (q->>'ok')::boolean then raise exception '%', q->>'error'; end if;
  v_disc := least(round(v_base * (q->>'percent')::numeric / 100, 2), (q->>'max')::numeric, greatest(v_base - 1, 0));
  if v_disc <= coalesce(new.first_order_discount, 0) then new.discount_code := null; return new; end if;
  new.first_order_discount := 0;
  new.discount_code_id := (q->>'id')::uuid;
  new.code_discount := v_disc;
  new.total := v_base - v_disc;
  return new;
end $$;
drop trigger if exists zzz_orders_z_code on public.orders;
create trigger zzz_orders_z_code before insert on public.orders
  for each row execute function public.orders_apply_code();

-- 2) Pedido entregue: o PaPum devolve o desconto à loja, uma vez por pedido.
alter table public.store_charges add column if not exists discount_order_id uuid references public.orders(id) on delete set null;
create unique index if not exists store_charges_discount_order on public.store_charges (discount_order_id);

create or replace function public.orders_first_order_credit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from 'delivered' or old.status is not distinct from 'delivered' then return new; end if;
  if new.code_discount > 0 then
    insert into public.store_charges (restaurant_id, amount, reason, discount_order_id)
    values (new.restaurant_id, -new.code_discount, 'Crédito cupom ' || coalesce(new.discount_code, '') || ' · pedido #' || new.order_number, new.id)
    on conflict (discount_order_id) do nothing;
  elsif new.first_order_discount > 0
     and not exists (select 1 from public.orders o where o.client_id = new.client_id and o.id <> new.id
                       and o.status = 'delivered' and o.first_order_discount > 0) then
    insert into public.store_charges (restaurant_id, amount, reason, discount_order_id)
    values (new.restaurant_id, -new.first_order_discount, 'Crédito 1ª compra · pedido #' || new.order_number, new.id)
    on conflict (discount_order_id) do nothing;
  end if;
  return new;
end $$;

-- 3) A loja muda o andamento do pedido, nunca itens, valores ou descontos.
create or replace function public.orders_guard_money()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_privileged() then
    new.total := old.total; new.delivery_fee := old.delivery_fee;
    new.payment_method := old.payment_method; new.change_for := old.change_for;
    new.items := old.items; new.client_id := old.client_id; new.restaurant_id := old.restaurant_id;
    new.first_order_discount := old.first_order_discount;
    new.discount_code := old.discount_code; new.discount_code_id := old.discount_code_id; new.code_discount := old.code_discount;
  end if;
  return new;
end $$;

-- 4) Lista do painel: usos e quanto o PaPum já pagou.
create or replace function public.admin_discount_codes()
returns table (id uuid, code text, percent numeric, max_discount numeric, min_order numeric, restaurant_id uuid, restaurant_name text,
  first_order_only boolean, uses_total integer, per_client integer, ends_at timestamptz, active boolean, created_at timestamptz, used integer, cost numeric)
language sql stable security definer set search_path = public as $$
  select c.id, c.code, c.percent, c.max_discount, c.min_order, c.restaurant_id, r.name, c.first_order_only, c.uses_total, c.per_client,
         c.ends_at, c.active, c.created_at, public.discount_code_used(c.id),
         (select coalesce(sum(o.code_discount), 0) from public.orders o where o.discount_code_id = c.id and o.status = 'delivered')
    from public.discount_codes c left join public.restaurants r on r.id = c.restaurant_id
   where public.is_admin() order by c.active desc, c.created_at desc;
$$;
revoke all on function public.admin_discount_codes() from public, anon;
grant execute on function public.admin_discount_codes() to authenticated;

-- 5) Cupom de item: alterar. Devolve 'offered' quando a loja precisa aceitar de novo.
create or replace function public.admin_edit_item_coupon(p_coupon uuid, p_percent numeric, p_uses integer, p_platform numeric)
returns text language plpgsql security definer set search_path = public as $$
declare c public.store_coupons; v_owner uuid; v_item text; v_used int; v_old numeric; v_new numeric; v_status text;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Sem permissão'; end if;
  select * into c from public.store_coupons where id = p_coupon for update;
  if not found then raise exception 'Cupom não encontrado.'; end if;
  if c.status not in ('offered', 'approved') then raise exception 'Este cupom já foi encerrado.'; end if;
  if p_percent is null or p_percent < 1 or p_percent > 50 then raise exception 'O desconto precisa ser de 1%% a 50%%.'; end if;
  if p_platform is null or p_platform < 0 or p_platform > p_percent then raise exception 'Confira a parte do PaPum.'; end if;
  v_used := public.coupon_used(c.id);
  if p_uses is null or p_uses > 100 or p_uses <= v_used then
    raise exception 'A quantidade precisa ser de % a 100.', v_used + 1;
  end if;
  c.platform_percent := coalesce(c.platform_percent, c.percent);
  if c.percent = p_percent and c.platform_percent = p_platform and c.uses_total = p_uses then return c.status; end if;
  -- O crédito da loja é calculado na entrega: não muda a divisão com pedido no meio do caminho.
  if (c.percent <> p_percent or c.platform_percent <> p_platform) and exists (
    select 1 from public.orders o cross join lateral jsonb_array_elements(o.items) e
     where o.restaurant_id = c.restaurant_id and e->>'coupon_id' = c.id::text
       and (o.status in ('pending', 'preparing', 'ready') or (o.status = 'awaiting_payment' and o.created_at > now() - interval '30 minutes'))) then
    raise exception 'Há um pedido em andamento com este cupom. Altere depois da entrega.';
  end if;
  v_old := c.percent - c.platform_percent; v_new := p_percent - p_platform;
  v_status := case when c.status = 'approved' and (v_new > v_old or (p_uses > c.uses_total and v_new > 0)) then 'offered' else c.status end;
  update public.store_coupons set percent = p_percent, uses_total = p_uses, platform_percent = p_platform, status = v_status,
         decided_at = case when v_status = 'offered' then null else decided_at end
   where id = c.id;
  select owner_id into v_owner from public.restaurants where id = c.restaurant_id;
  select name into v_item from public.menu_items where id = c.menu_item_id;
  if v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'system', 'Cupom alterado: "' || coalesce(v_item, 'item') || '"',
      p_uses || ' cupons de ' || replace(trim_scale(p_percent)::text, '.', ',') || '%. O PaPum paga ' || replace(trim_scale(p_platform)::text, '.', ',') ||
      '% e a loja ' || replace(trim_scale(v_new)::text, '.', ',') || '%.' || case when v_status = 'offered' then ' Toque para aceitar ou recusar.' else '' end,
      jsonb_build_object('kind', 'coupon_offer', 'coupon_id', c.id, 'url', '/meu-restaurante?aba=promocoes'));
  end if;
  return v_status;
end $$;
revoke all on function public.admin_edit_item_coupon(uuid, numeric, integer, numeric) from public, anon;
grant execute on function public.admin_edit_item_coupon(uuid, numeric, integer, numeric) to authenticated;

-- Cupom de item: encerrar (sai do cardápio na hora; pedidos já feitos continuam valendo).
create or replace function public.admin_end_item_coupon(p_coupon uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.store_coupons; v_owner uuid; v_item text;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Sem permissão'; end if;
  select * into c from public.store_coupons where id = p_coupon for update;
  if not found then raise exception 'Cupom não encontrado.'; end if;
  if c.status not in ('offered', 'approved') then raise exception 'Este cupom já foi encerrado.'; end if;
  update public.store_coupons set status = 'finished', decided_at = coalesce(decided_at, now()), admin_note = 'Encerrado pelo PaPum.' where id = c.id;
  select owner_id into v_owner from public.restaurants where id = c.restaurant_id;
  select name into v_item from public.menu_items where id = c.menu_item_id;
  if v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'system', 'Cupom encerrado pelo PaPum', '"' || coalesce(v_item, 'Item') || '" voltou ao preço normal.',
      jsonb_build_object('kind', 'coupon_decision', 'coupon_id', c.id, 'url', '/meu-restaurante?aba=promocoes'));
  end if;
end $$;
revoke all on function public.admin_end_item_coupon(uuid) from public, anon;
grant execute on function public.admin_end_item_coupon(uuid) to authenticated;

-- 6) Correção: os avisos de cupom mostravam "20##%" em vez de "20%".
do $$
declare v text := pg_get_functiondef('public.store_coupons_notify()'::regprocedure);
begin
  if position('FM990.##' in v) > 0 then execute replace(v, 'FM990.##', 'FM990.99'); end if;
end $$;

notify pgrst, 'reload schema';
select 'ok' as cupons_no_painel, (select count(*) from public.discount_codes) as cupons_criados,
       coalesce((select value from public.app_settings where key = 'first_order_percent'), '10') || '%' as primeiro_pedido_hoje;
