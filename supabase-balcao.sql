-- =====================================================================
-- PEDIDO DE BALCÃO (PaPum): a loja lança no computador o pedido feito no local
-- e a comanda sai na impressora para a cozinha.
-- Rode inteiro no SQL Editor, DEPOIS de supabase-dinheiro.sql. Pode rodar de novo.
--
-- orders.source: 'app' (cliente pediu pelo PaPum) ou 'counter' (balcão).
-- O pedido de balcão já entra "em preparo", com os preços do cardápio.
-- Não tem comissão, taxa de entrega, cupom nem desconto de primeira compra,
-- funciona com a loja fechada no app e não entra nos números do app no admin.
-- =====================================================================

alter table public.orders add column if not exists source text not null default 'app';
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('app', 'counter'));

-- 1) Só a função store_counter_order cria pedido de balcão (roda primeiro: nome "aaa").
create or replace function public.orders_guard_source()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then new.source := old.source;
  elsif coalesce(current_setting('app.counter_order', true), '') <> '1' then new.source := 'app';
  end if;
  return new;
end $$;
drop trigger if exists aaa_orders_guard_source on public.orders;
create trigger aaa_orders_guard_source before insert or update on public.orders
  for each row execute function public.orders_guard_source();

-- 2) Regras que são só do app deixam de valer no balcão.
drop trigger if exists orders_same_city on public.orders;
create trigger orders_same_city before insert on public.orders
  for each row when (new.source <> 'counter') execute function public.orders_same_city();
drop trigger if exists orders_store_open on public.orders;
create trigger orders_store_open before insert on public.orders
  for each row when (new.source <> 'counter') execute function public.orders_store_open();
drop trigger if exists zz_orders_set_free_shipping on public.orders;
create trigger zz_orders_set_free_shipping before insert on public.orders
  for each row when (new.source <> 'counter') execute function public.orders_set_free_shipping();
drop trigger if exists zzzz_orders_delivery_fee on public.orders;
create trigger zzzz_orders_delivery_fee before insert on public.orders
  for each row when (new.source <> 'counter') execute function public.orders_apply_delivery_fee();
drop trigger if exists zzzzz_orders_cash on public.orders;
create trigger zzzzz_orders_cash before insert on public.orders
  for each row when (new.source <> 'counter') execute function public.orders_apply_cash();

-- 3) Fecha o pedido de balcão: preço do cardápio sem cupom, direto para a cozinha.
create or replace function public.orders_apply_counter()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- O cupom é só do app: volta o preço e não gasta as unidades dele.
  select jsonb_agg(case when e ? 'coupon_id'
           then jsonb_set(e, '{price}', to_jsonb((e->>'price')::numeric + (e->>'coupon_discount')::numeric / (e->>'coupon_units')::numeric))
                - 'coupon_id' - 'coupon_units' - 'coupon_discount' - 'original_price'
           else e end order by n)
    into new.items from jsonb_array_elements(new.items) with ordinality t(e, n);
  select sum((e->>'price')::numeric * (e->>'quantity')::int) into new.total from jsonb_array_elements(new.items) e;
  new.status := 'preparing';
  new.payment_id := null;
  new.payment_status := case when new.payment_method = 'later' then 'pending' else 'approved' end;
  new.change_for := case when new.payment_method = 'cash' and new.change_for > new.total then new.change_for end;
  return new;
end $$;
drop trigger if exists zzzzzz_orders_counter on public.orders;
create trigger zzzzzz_orders_counter before insert on public.orders
  for each row when (new.source = 'counter') execute function public.orders_apply_counter();

-- 4) A loja lança o pedido.
create or replace function public.store_counter_order(
  p_restaurant uuid, p_items jsonb, p_name text default '', p_place text default 'Balcão',
  p_payment text default 'later', p_change_for numeric default null, p_notes text default '')
returns public.orders language plpgsql security definer set search_path = public as $$
declare v public.orders;
begin
  if auth.uid() is null or not exists (select 1 from public.restaurants r where r.id = p_restaurant and r.owner_id = auth.uid()) then
    raise exception 'Sem permissão para esta loja';
  end if;
  if p_payment is null or p_payment not in ('cash', 'pix', 'card', 'later') then raise exception 'Escolha a forma de pagamento'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Escolha pelo menos um item'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'Pedido com itens demais'; end if;
  perform set_config('app.counter_order', '1', true);
  insert into public.orders (restaurant_id, client_id, client_name, client_email, items, total, delivery_address, notes, payment_method, change_for, source)
  values (p_restaurant, null, coalesce(nullif(left(trim(coalesce(p_name, '')), 60), ''), 'Cliente do balcão'), '', p_items, 0,
    coalesce(nullif(left(trim(coalesce(p_place, '')), 40), ''), 'Balcão'), left(trim(coalesce(p_notes, '')), 300), p_payment, p_change_for, 'counter')
  returning * into v;
  perform set_config('app.counter_order', '', true);
  return v;
end $$;
revoke all on function public.store_counter_order(uuid, jsonb, text, text, text, numeric, text) from public, anon;
grant execute on function public.store_counter_order(uuid, jsonb, text, text, text, numeric, text) to authenticated;

-- Entregue ao cliente = recebido ("paga na saída"). Não gera comissão.
create or replace function public.orders_counter_received()
returns trigger language plpgsql as $$
begin
  if new.status = 'delivered' then new.payment_status := 'approved'; end if;
  return new;
end $$;
drop trigger if exists trg_orders_counter_received on public.orders;
create trigger trg_orders_counter_received before update of status on public.orders
  for each row when (new.source = 'counter') execute function public.orders_counter_received();
drop trigger if exists trg_orders_cash_received on public.orders;
create trigger trg_orders_cash_received before update of status on public.orders
  for each row when (new.source <> 'counter') execute function public.orders_cash_received();

-- Pedido de balcão não tem entrega do Entregador PaPum.
create or replace function public.deliveries_no_cash()
returns trigger language plpgsql security definer set search_path = public as $$
declare o record;
begin
  select payment_method, source into o from public.orders where id = new.order_id;
  if o.source = 'counter' then raise exception 'Pedido de balcão não tem entrega.'; end if;
  if o.payment_method = 'cash' then raise exception 'Pedido em dinheiro: a entrega é feita pela loja ou pelo entregador dela.'; end if;
  return new;
end $$;

-- 5) Admin: os números do app continuam contando só pedidos do app.
create or replace function public.admin_platform_overview(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v_prev timestamptz := v_from - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v jsonb;
begin
  if not public.is_admin() then raise exception 'Apenas administradores'; end if;
  with paid as (
    select * from public.orders where status in ('pending', 'preparing', 'ready', 'delivered') and source <> 'counter'
  )
  select jsonb_build_object(
    'orders',        (select count(*) from paid where created_at >= v_from),
    'orders_prev',   (select count(*) from paid where created_at >= v_prev and created_at < v_from),
    'gmv',           (select coalesce(sum(total), 0) from paid where created_at >= v_from),
    'gmv_prev',      (select coalesce(sum(total), 0) from paid where created_at >= v_prev and created_at < v_from),
    'commission',    (select coalesce(sum(platform_fee), 0) from paid where created_at >= v_from),
    'orders_today',  (select count(*) from paid where created_at >= date_trunc('day', now() at time zone 'America/Recife') at time zone 'America/Recife'),
    'active_stores', (select count(distinct restaurant_id) from paid where created_at >= v_from),
    'total_stores',  (select count(*) from public.restaurants where not coalesce(hidden_by_admin, false)),
    'new_clients',   (select count(*) from public.profiles where role = 'client' and created_at >= v_from),
    'total_clients', (select count(*) from public.profiles where role = 'client'),
    'cancelled',     (select count(*) from public.orders where status = 'cancelled' and source <> 'counter' and created_at >= v_from),
    'reviews',       (select count(*) from public.reviews where created_at >= v_from),
    'avg_rating',    (select round(avg(rating)::numeric, 2) from public.reviews where created_at >= v_from),
    'low_reviews_open', (select count(*) from public.reviews where rating <= 2 and admin_status = 'new'),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'orders', coalesce(x.n, 0), 'gmv', coalesce(x.v, 0)) order by d), '[]'::jsonb)
      from generate_series(date_trunc('day', v_from), date_trunc('day', now()), interval '1 day') d
      left join (
        select date_trunc('day', created_at) dd, count(*) n, sum(total) v from paid where created_at >= v_from group by 1
      ) x on x.dd = d
    )
  ) into v;
  return v;
end;
$$;

create or replace function public.admin_store_ranking(p_days integer default 30)
returns table (
  restaurant_id uuid, name text, image_url text, orders bigint, revenue numeric, cancelled bigint,
  rating_avg numeric, rating_count integer, low_reviews bigint, last_order_at timestamptz,
  featured_until timestamptz, hidden_by_admin boolean, is_open_today boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
begin
  if not public.is_admin() then raise exception 'Apenas administradores'; end if;
  return query
  select r.id, r.name, r.image_url,
         count(o.id) filter (where o.status in ('pending', 'preparing', 'ready', 'delivered')),
         coalesce(sum(o.total) filter (where o.status in ('pending', 'preparing', 'ready', 'delivered')), 0),
         count(o.id) filter (where o.status = 'cancelled'),
         r.rating_avg, r.rating_count,
         (select count(*) from public.reviews rv where rv.restaurant_id = r.id and rv.rating <= 2 and rv.created_at >= v_from),
         (select max(o2.created_at) from public.orders o2 where o2.restaurant_id = r.id and o2.status <> 'awaiting_payment'),
         r.featured_until, coalesce(r.hidden_by_admin, false), r.is_open_today
  from public.restaurants r
  left join public.orders o on o.restaurant_id = r.id and o.source <> 'counter' and o.created_at >= v_from
  group by r.id
  order by 5 desc, 4 desc;
end;
$$;

notify pgrst, 'reload schema';
select 'ok' as pedido_de_balcao;
