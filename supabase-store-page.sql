-- =====================================================================
-- PÁGINA DA LOJA — FASE 1 (rode inteiro no SQL Editor; pode rodar de novo)
--
-- 1) Ordem dos itens definida pela loja (em vez de ordem alfabética)
-- 2) "Mais pedidos": itens mais vendidos de cada loja (só contagens)
-- 3) "Me avise quando abrir": quando a loja liga "Aberto", quem pediu o
--    aviso recebe uma notificação (no sino e no celular, via push).
-- =====================================================================

-- 1) Ordem dos itens --------------------------------------------------------
alter table public.menu_items add column if not exists sort_order integer not null default 0;
create index if not exists menu_items_restaurant_sort on public.menu_items (restaurant_id, sort_order, created_at);


-- 2) Mais vendidos -----------------------------------------------------------
-- Devolve só o id do item e quantas unidades saíram (sem dados de clientes).
create or replace function public.restaurant_best_sellers(p_restaurant uuid, p_days integer default 60)
returns table (menu_item_id uuid, qty bigint)
language sql
stable
security definer
set search_path = public
as $$
  select (e->>'id')::uuid as menu_item_id,
         sum(greatest(coalesce((e->>'quantity')::int, 1), 1))::bigint as qty
  from public.orders o
  cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) e
  where o.restaurant_id = p_restaurant
    and o.status in ('pending', 'preparing', 'ready', 'delivered')
    and o.created_at >= now() - make_interval(days => least(greatest(coalesce(p_days, 60), 1), 365))
    and (e->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  group by 1
  order by 2 desc
  limit 10;
$$;

grant execute on function public.restaurant_best_sellers(uuid, integer) to anon, authenticated;


-- 3) Me avise quando abrir ---------------------------------------------------
create table if not exists public.store_open_alerts (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (user_id, restaurant_id)
);

alter table public.store_open_alerts enable row level security;

drop policy if exists "store_open_alerts_own" on public.store_open_alerts;
create policy "store_open_alerts_own" on public.store_open_alerts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, delete on public.store_open_alerts to authenticated;

-- Quando a loja passa de "Fechado" para "Aberto": avisa e limpa os pedidos de aviso.
create or replace function public.notify_store_opened()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_open_today and not coalesce(old.is_open_today, false) then
    insert into public.notifications (user_id, type, title, body, data)
    select a.user_id, 'promotion',
           new.name || ' abriu!',
           'Já pode fazer seu pedido.',
           jsonb_build_object('restaurant_id', new.id, 'kind', 'store_open')
    from public.store_open_alerts a
    where a.restaurant_id = new.id
      and a.created_at > now() - interval '14 days';

    delete from public.store_open_alerts where restaurant_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_store_opened on public.restaurants;
create trigger trg_notify_store_opened
  after update of is_open_today on public.restaurants
  for each row execute function public.notify_store_opened();

notify pgrst, 'reload schema';
