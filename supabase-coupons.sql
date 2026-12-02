-- =====================================================================
-- CUPOM DE LANÇAMENTO (5 cupons de 10% por loja) — rode inteiro no SQL Editor
-- (pode rodar de novo). Rode DEPOIS de supabase-addons.sql e supabase-auto-cancel.sql.
--
-- 1) A loja pede o cupom e escolhe um item.
-- 2) O admin aprova (ou recusa).
-- 3) As 5 primeiras unidades vendidas desse item saem com 10% de desconto.
-- 4) Quando o pedido é ENTREGUE, o valor do desconto vira crédito na próxima
--    mensalidade da loja (quem paga o desconto é o Pá Pum).
-- =====================================================================

create table if not exists public.store_coupons (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id  uuid not null references public.menu_items(id) on delete cascade,
  percent       numeric(5,2) not null default 10 check (percent > 0 and percent <= 50),
  uses_total    integer not null default 5 check (uses_total between 1 and 100),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'finished')),
  requested_by  uuid references public.profiles(id) on delete set null,
  requested_at  timestamptz not null default now(),
  decided_at    timestamptz,
  admin_note    text
);
create index if not exists store_coupons_restaurant on public.store_coupons (restaurant_id, status);
create index if not exists store_coupons_item_active on public.store_coupons (menu_item_id) where status = 'approved';

alter table public.store_coupons enable row level security;
drop policy if exists "store_coupons_select" on public.store_coupons;
create policy "store_coupons_select" on public.store_coupons for select using (
  public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
);
drop policy if exists "store_coupons_insert" on public.store_coupons;
create policy "store_coupons_insert" on public.store_coupons for insert with check (
  exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
);
drop policy if exists "store_coupons_admin_update" on public.store_coupons;
create policy "store_coupons_admin_update" on public.store_coupons for update using (public.is_admin()) with check (public.is_admin());
grant select, insert, update on public.store_coupons to authenticated;

-- Unidades já usadas de um cupom (pedidos pagos; reservas de pagamento por 30 min).
create or replace function public.coupon_used(p_coupon uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum((e->>'coupon_units')::int), 0)::int
  from public.orders o
  cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) e
  where e->>'coupon_id' = p_coupon::text
    and o.status <> 'cancelled'
    and (o.status <> 'awaiting_payment' or o.created_at > now() - interval '30 minutes');
$$;

-- Pedido da loja: sempre 10% · 5 unidades, pendente; um pedido por vez.
create or replace function public.store_coupons_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_rid uuid;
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
  new.percent := 10; new.uses_total := 5; new.status := 'pending';
  new.requested_by := auth.uid(); new.requested_at := now(); new.decided_at := null; new.admin_note := null;
  return new;
end;
$$;
drop trigger if exists trg_store_coupons_insert on public.store_coupons;
create trigger trg_store_coupons_insert before insert on public.store_coupons
  for each row execute function public.store_coupons_on_insert();

-- Avisos: pedido → admins; decisão → loja.
create or replace function public.store_coupons_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_store text; v_owner uuid; v_item text;
begin
  select name, owner_id into v_store, v_owner from public.restaurants where id = new.restaurant_id;
  select name into v_item from public.menu_items where id = new.menu_item_id;
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system', 'Pedido de cupom: ' || coalesce(v_store, 'loja'),
           '5 cupons de 10% em "' || coalesce(v_item, 'item') || '". Toque para aprovar.',
           jsonb_build_object('kind', 'coupon_request', 'coupon_id', new.id, 'restaurant_id', new.restaurant_id, 'url', '/admin?aba=cupons')
    from public.profiles p where p.role = 'admin';
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected') and v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'system',
      case when new.status = 'approved' then 'Cupom aprovado! 🎉' else 'Cupom não aprovado' end,
      case when new.status = 'approved'
        then '"' || coalesce(v_item, 'Item') || '" está com 10% de desconto nas 5 primeiras vendas. O desconto volta como crédito na sua mensalidade.'
        else coalesce(nullif(new.admin_note, ''), 'Fale com a equipe Pá Pum para saber mais.') end,
      jsonb_build_object('kind', 'coupon_decision', 'coupon_id', new.id, 'url', '/meu-restaurante?aba=promocoes'));
  end if;
  return new;
end;
$$;
drop trigger if exists trg_store_coupons_notify on public.store_coupons;
create trigger trg_store_coupons_notify after insert or update of status on public.store_coupons
  for each row execute function public.store_coupons_notify();

-- Cupons ativos de uma loja (para o cardápio mostrar o preço com desconto).
create or replace function public.active_coupons(p_restaurant uuid)
returns table (coupon_id uuid, menu_item_id uuid, percent numeric, remaining integer)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.menu_item_id, c.percent, greatest(c.uses_total - public.coupon_used(c.id), 0)
  from public.store_coupons c
  where c.restaurant_id = p_restaurant and c.status = 'approved'
    and public.coupon_used(c.id) < c.uses_total;
$$;
grant execute on function public.active_coupons(uuid) to anon, authenticated;

-- Para o painel: cupons com unidades usadas e desconto já creditado.
create or replace function public.coupon_overview(p_restaurant uuid default null)
returns table (
  id uuid, restaurant_id uuid, restaurant_name text, menu_item_id uuid, item_name text, item_price numeric,
  percent numeric, uses_total integer, used integer, status text, requested_at timestamptz, decided_at timestamptz, admin_note text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.restaurant_id, r.name, c.menu_item_id, m.name, m.price, c.percent, c.uses_total,
         public.coupon_used(c.id), c.status, c.requested_at, c.decided_at, c.admin_note
  from public.store_coupons c
  join public.restaurants r on r.id = c.restaurant_id
  left join public.menu_items m on m.id = c.menu_item_id
  where (public.is_admin() and (p_restaurant is null or c.restaurant_id = p_restaurant))
     or (r.owner_id = auth.uid() and (p_restaurant is null or c.restaurant_id = p_restaurant))
  order by (c.status = 'pending') desc, c.requested_at desc;
$$;
grant execute on function public.coupon_overview(uuid) to authenticated;


-- Créditos na mensalidade: store_charges passa a aceitar valores negativos.
alter table public.store_charges drop constraint if exists store_charges_amount_check;
alter table public.store_charges add constraint store_charges_amount_check check (amount between -10000 and 10000);

-- Quita taxas E créditos pendentes quando o valor pago (acima da mensalidade) cobre o saldo.
create or replace function public.settle_store_charges(p_restaurant uuid, p_amount numeric, p_payment text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare v_sum numeric;
begin
  select coalesce(sum(amount), 0) into v_sum from public.store_charges where restaurant_id = p_restaurant and status = 'pending';
  if coalesce(p_amount, 0) + 0.01 >= v_sum then
    update public.store_charges set status = 'paid', paid_payment_id = p_payment, paid_at = now()
     where restaurant_id = p_restaurant and status = 'pending';
    return v_sum;
  end if;
  return 0;
end;
$$;
revoke all on function public.settle_store_charges(uuid, numeric, text) from public, anon, authenticated;

-- Pedido entregue com cupom → crédito na mensalidade.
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
      values (new.restaurant_id, new.id, -v_disc, 'Crédito do cupom 10% · pedido #' || new.order_number)
      on conflict (order_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_coupon_credit on public.orders;
create trigger trg_orders_coupon_credit after update of status on public.orders
  for each row execute function public.orders_coupon_credit();

-- Cupom chega a 5 unidades entregues/pagas → "encerrado".
create or replace function public.coupons_mark_finished()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('pending', 'preparing', 'ready', 'delivered') then
    update public.store_coupons c set status = 'finished'
     where c.restaurant_id = new.restaurant_id and c.status = 'approved'
       and public.coupon_used(c.id) >= c.uses_total;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_coupons_mark_finished on public.orders;
create trigger trg_coupons_mark_finished after update of status on public.orders
  for each row execute function public.coupons_mark_finished();


-- Pedido: complementos + cupom (substitui a versão de supabase-addons.sql).
create or replace function public.orders_enforce_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb := '[]'::jsonb;
  v_total numeric(10,2) := 0;
  v_el    jsonb;
  v_qty   int;
  v_item  record;
  v_price numeric(10,2);
  v_promo numeric;
  v_ids   uuid[];
  v_opts  jsonb;
  v_extra numeric(10,2);
  v_found int;
  v_g     record;
  v_n     int;
  v_note  text;
  v_base  jsonb;
  v_c     record;
  v_left  int;
  v_cu    jsonb := '{}'::jsonb;  -- unidades de cupom já usadas neste pedido
  v_disc  numeric(10,2);
begin
  if public.is_privileged() then
    return new;
  end if;

  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'Pedido sem itens';
  end if;

  for v_el in select * from jsonb_array_elements(new.items) loop
    v_qty := coalesce((v_el->>'quantity')::int, 0);
    if v_qty < 1 or v_qty > 99 then
      raise exception 'Quantidade inválida';
    end if;

    select id, name, category, price into v_item
    from public.menu_items
    where id = (v_el->>'id')::uuid
      and restaurant_id = new.restaurant_id
      and available;

    if not found then
      raise exception 'Item indisponível no cardápio: %', coalesce(v_el->>'name', v_el->>'id');
    end if;

    v_promo := public.item_promo_price(v_item.id);
    v_price := coalesce(v_promo, v_item.price);

    -- Complementos
    select coalesce(array_agg(distinct (x->>'id')::uuid), '{}') into v_ids
    from jsonb_array_elements(case when jsonb_typeof(v_el->'options') = 'array' then v_el->'options' else '[]'::jsonb end) x
    where (x->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'group', g.name, 'name', o.name, 'price', o.price) order by g.sort_order, g.created_at, o.sort_order, o.created_at), '[]'::jsonb),
           coalesce(sum(o.price), 0), count(*)
      into v_opts, v_extra, v_found
    from public.menu_options o
    join public.menu_option_groups g on g.id = o.group_id
    where o.id = any(v_ids) and g.menu_item_id = v_item.id and o.available;

    if v_found <> coalesce(array_length(v_ids, 1), 0) then
      raise exception 'Um complemento de "%" não está mais disponível. Escolha de novo.', v_item.name;
    end if;

    for v_g in select id, name, min_select, max_select from public.menu_option_groups where menu_item_id = v_item.id loop
      select count(*) into v_n from public.menu_options where group_id = v_g.id and id = any(v_ids);
      if v_n < v_g.min_select then
        raise exception 'Em "%": escolha % em "%".', v_item.name,
          case when v_g.min_select = 1 then '1 opção' else v_g.min_select || ' opções' end, v_g.name;
      end if;
      if v_n > v_g.max_select then
        raise exception 'Em "%": no máximo % em "%".', v_item.name,
          case when v_g.max_select = 1 then '1 opção' else v_g.max_select || ' opções' end, v_g.name;
      end if;
    end loop;

    v_note := nullif(left(trim(coalesce(v_el->>'note', '')), 200), '');

    v_base := jsonb_build_object('id', v_item.id, 'name', v_item.name, 'category', v_item.category)
      || case when v_found > 0 then jsonb_build_object('options', v_opts) else '{}'::jsonb end
      || case when v_note is not null then jsonb_build_object('note', v_note) else '{}'::jsonb end;

    -- Cupom de lançamento: 10% no preço do item (sem os complementos), nas unidades que restarem.
    v_n := 0;
    select c.id, c.percent, c.uses_total into v_c
    from public.store_coupons c
    where c.menu_item_id = v_item.id and c.restaurant_id = new.restaurant_id and c.status = 'approved'
    order by c.decided_at nulls last
    limit 1;
    if found then
      v_left := v_c.uses_total - public.coupon_used(v_c.id) - coalesce((v_cu->>v_c.id::text)::int, 0);
      v_n := least(v_qty, greatest(v_left, 0));
    end if;

    if v_n > 0 then
      v_disc := round(v_price * v_c.percent / 100, 2);
      v_cu := v_cu || jsonb_build_object(v_c.id::text, coalesce((v_cu->>v_c.id::text)::int, 0) + v_n);
      v_items := v_items || jsonb_build_array(v_base || jsonb_build_object(
        'price', v_price + v_extra - v_disc, 'quantity', v_n,
        'original_price', (case when v_promo is not null then v_item.price else v_price end) + v_extra,
        'coupon_id', v_c.id, 'coupon_units', v_n, 'coupon_discount', v_disc * v_n));
      v_total := v_total + (v_price + v_extra - v_disc) * v_n;
    end if;

    if v_qty - v_n > 0 then
      v_items := v_items || jsonb_build_array(v_base || jsonb_build_object('price', v_price + v_extra, 'quantity', v_qty - v_n)
        || case when v_promo is not null then jsonb_build_object('original_price', v_item.price + v_extra) else '{}'::jsonb end);
      v_total := v_total + (v_price + v_extra) * (v_qty - v_n);
    end if;
  end loop;

  new.items          := v_items;
  new.total          := v_total;
  new.status         := 'awaiting_payment';
  new.payment_status := 'pending';
  new.payment_id     := null;
  return new;
end;
$$;

notify pgrst, 'reload schema';
