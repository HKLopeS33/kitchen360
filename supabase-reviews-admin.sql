-- =====================================================================
-- AVALIAÇÕES, DESTAQUES E PAINEL DO ADMIN (rode inteiro; pode rodar de novo)
--
-- 1) Avaliações: o cliente avalia (1 a 5 estrelas + comentário) cada pedido
--    entregue. A loja ganha nota média e número de avaliações.
-- 2) Nota baixa (1 ou 2 estrelas) vira notificação para os ADMINS.
-- 3) Destaque: o admin impulsiona uma loja por X dias (aparece no topo).
-- 4) Números da plataforma e ranking das lojas para o painel do admin.
-- =====================================================================

-- 1) Avaliações -------------------------------------------------------------
create table if not exists public.reviews (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null unique references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  client_id     uuid not null references public.profiles(id) on delete cascade,
  rating        smallint not null check (rating between 1 and 5),
  comment       text check (comment is null or char_length(comment) <= 500),
  tags          text[] not null default '{}',
  admin_status  text not null default 'new' check (admin_status in ('new', 'checked')),
  admin_note    text,
  created_at    timestamptz not null default now()
);
create index if not exists reviews_restaurant_created on public.reviews (restaurant_id, created_at desc);

alter table public.reviews enable row level security;

drop policy if exists "reviews_select" on public.reviews;
create policy "reviews_select" on public.reviews for select using (
  client_id = auth.uid()
  or public.is_admin()
  or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
);
drop policy if exists "reviews_insert_own" on public.reviews;
create policy "reviews_insert_own" on public.reviews for insert with check (client_id = auth.uid());
drop policy if exists "reviews_admin_update" on public.reviews;
create policy "reviews_admin_update" on public.reviews for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "reviews_admin_delete" on public.reviews;
create policy "reviews_admin_delete" on public.reviews for delete using (public.is_admin());

grant select, insert on public.reviews to authenticated;
grant update, delete on public.reviews to authenticated;

-- Só avalia quem fez o pedido, e só depois de entregue.
create or replace function public.reviews_validate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
begin
  select id, client_id, restaurant_id, status into v_order from public.orders where id = new.order_id;
  if v_order.id is null then raise exception 'Pedido não encontrado'; end if;
  if v_order.client_id is distinct from auth.uid() then raise exception 'Você só pode avaliar os seus pedidos'; end if;
  if v_order.status <> 'delivered' then raise exception 'Você pode avaliar depois que o pedido for entregue'; end if;
  new.client_id := v_order.client_id;
  new.restaurant_id := v_order.restaurant_id;
  new.comment := nullif(trim(new.comment), '');
  new.admin_status := 'new';
  new.admin_note := null;
  return new;
end;
$$;
drop trigger if exists trg_reviews_validate on public.reviews;
create trigger trg_reviews_validate before insert on public.reviews
  for each row execute function public.reviews_validate();

-- Nota média da loja (atualizada sozinha).
alter table public.restaurants add column if not exists rating_avg   numeric(3,2);
alter table public.restaurants add column if not exists rating_count integer not null default 0;

create or replace function public.reviews_refresh_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rid uuid := coalesce(new.restaurant_id, old.restaurant_id);
begin
  perform set_config('app.system_update', '1', true);
  update public.restaurants r set
    rating_avg   = (select round(avg(rating)::numeric, 2) from public.reviews where restaurant_id = v_rid),
    rating_count = (select count(*) from public.reviews where restaurant_id = v_rid)
  where r.id = v_rid;
  perform set_config('app.system_update', '', true);
  return null;
end;
$$;
drop trigger if exists trg_reviews_refresh_rating on public.reviews;
create trigger trg_reviews_refresh_rating after insert or delete on public.reviews
  for each row execute function public.reviews_refresh_rating();

-- 2) Nota baixa → notificação para os admins ---------------------------------
create or replace function public.reviews_notify_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text; v_avg numeric; v_count int;
begin
  if new.rating > 2 then return new; end if;
  select name, rating_avg, rating_count into v_name, v_avg, v_count from public.restaurants where id = new.restaurant_id;
  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system',
         'Avaliação baixa: ' || coalesce(v_name, 'loja') || ' (' || new.rating || '★)',
         coalesce(left(new.comment, 140), 'Sem comentário.') ||
           case when v_count >= 3 then ' · Média da loja: ' || replace(to_char(v_avg, 'FM0.0'), '.', ',') || '★ (' || v_count || ')' else '' end,
         jsonb_build_object('kind', 'low_rating', 'restaurant_id', new.restaurant_id, 'review_id', new.id, 'order_id', new.order_id)
  from public.profiles p where p.role = 'admin';
  return new;
end;
$$;
drop trigger if exists trg_reviews_notify_admin on public.reviews;
create trigger trg_reviews_notify_admin after insert on public.reviews
  for each row execute function public.reviews_notify_admin();

-- Avaliações públicas da loja (só o primeiro nome do cliente).
create or replace function public.restaurant_reviews(p_restaurant uuid, p_limit integer default 20)
returns table (id uuid, rating smallint, comment text, tags text[], client_first_name text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select rv.id, rv.rating, rv.comment, rv.tags,
         coalesce(nullif(split_part(trim(p.name), ' ', 1), ''), 'Cliente'),
         rv.created_at
  from public.reviews rv
  left join public.profiles p on p.id = rv.client_id
  where rv.restaurant_id = p_restaurant
  order by rv.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;
grant execute on function public.restaurant_reviews(uuid, integer) to anon, authenticated;


-- 3) Destaque (impulsionar loja) ----------------------------------------------
alter table public.restaurants add column if not exists featured_until timestamptz;
alter table public.restaurants add column if not exists featured_label text;

-- Nota, contagem e destaque só mudam pelo sistema ou pelo admin.
create or replace function public.protect_restaurant_ratings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_privileged() or current_setting('app.system_update', true) = '1' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.rating_avg := null; new.rating_count := 0; new.featured_until := null; new.featured_label := null;
  else
    new.rating_avg := old.rating_avg; new.rating_count := old.rating_count;
    new.featured_until := old.featured_until; new.featured_label := old.featured_label;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_restaurant_ratings on public.restaurants;
create trigger protect_restaurant_ratings before insert or update on public.restaurants
  for each row execute function public.protect_restaurant_ratings();


-- 4) Números da plataforma (só admin) ----------------------------------------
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
    select * from public.orders where status in ('pending', 'preparing', 'ready', 'delivered')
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
    'cancelled',     (select count(*) from public.orders where status = 'cancelled' and created_at >= v_from),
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
grant execute on function public.admin_platform_overview(integer) to authenticated;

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
  left join public.orders o on o.restaurant_id = r.id and o.created_at >= v_from
  group by r.id
  order by 5 desc, 4 desc;
end;
$$;
grant execute on function public.admin_store_ranking(integer) to authenticated;

-- Avaliações para o admin (com nome do cliente e da loja).
create or replace function public.admin_reviews(p_only_low boolean default false, p_limit integer default 100)
returns table (
  id uuid, rating smallint, comment text, tags text[], admin_status text, admin_note text, created_at timestamptz,
  restaurant_id uuid, restaurant_name text, client_name text, order_id uuid, order_number integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Apenas administradores'; end if;
  return query
  select rv.id, rv.rating, rv.comment, rv.tags, rv.admin_status, rv.admin_note, rv.created_at,
         rv.restaurant_id, r.name, coalesce(p.name, 'Cliente'), rv.order_id, o.order_number
  from public.reviews rv
  join public.restaurants r on r.id = rv.restaurant_id
  left join public.profiles p on p.id = rv.client_id
  left join public.orders o on o.id = rv.order_id
  where not coalesce(p_only_low, false) or rv.rating <= 2
  order by (rv.rating <= 2 and rv.admin_status = 'new') desc, rv.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;
grant execute on function public.admin_reviews(boolean, integer) to authenticated;

notify pgrst, 'reload schema';
