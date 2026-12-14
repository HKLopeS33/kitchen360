-- =====================================================================
-- ENTREGADORES DA PRÓPRIA LOJA — rode inteiro no SQL Editor (PaPum).
-- Pode rodar de novo.
--
-- A loja cadastra o nome dos entregadores dela, escolhe quem leva cada pedido
-- e vê quantas entregas cada um fez no dia. Não tem custo nem login para eles,
-- e não mistura com os Entregadores PaPum.
-- =====================================================================
create table if not exists public.store_couriers (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name          text not null,
  active        boolean not null default true,  -- removido = false (o histórico fica)
  created_at    timestamptz not null default now()
);
create unique index if not exists store_couriers_name on public.store_couriers (restaurant_id, lower(name));

create table if not exists public.store_deliveries (
  order_id         uuid primary key references public.orders(id) on delete cascade,
  restaurant_id    uuid not null references public.restaurants(id) on delete cascade,
  store_courier_id uuid not null references public.store_couriers(id) on delete cascade,
  assigned_at      timestamptz not null default now(),
  delivered_at     timestamptz
);
create index if not exists store_deliveries_day on public.store_deliveries (restaurant_id, assigned_at desc);

alter table public.store_couriers enable row level security;
alter table public.store_deliveries enable row level security;
revoke all on public.store_couriers, public.store_deliveries from anon, authenticated;
grant select on public.store_couriers, public.store_deliveries to authenticated;
grant all on public.store_couriers, public.store_deliveries to service_role;

-- Só o dono da loja (e o admin) mexe e vê.
create or replace function public.owns_restaurant(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.restaurants where id = p_restaurant and owner_id = auth.uid());
$$;
revoke all on function public.owns_restaurant(uuid) from public, anon;
grant execute on function public.owns_restaurant(uuid) to authenticated;

drop policy if exists store_couriers_select on public.store_couriers;
create policy store_couriers_select on public.store_couriers for select to authenticated using (public.owns_restaurant(restaurant_id));
drop policy if exists store_deliveries_select on public.store_deliveries;
create policy store_deliveries_select on public.store_deliveries for select to authenticated using (public.owns_restaurant(restaurant_id));

-- Cadastrar. Nome que já foi removido volta com o histórico dele.
create or replace function public.store_courier_add(p_restaurant uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); v_id uuid; v_active boolean;
begin
  if not public.owns_restaurant(p_restaurant) then raise exception 'Sem permissão'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then raise exception 'O nome precisa ter de 2 a 40 letras.'; end if;
  select id, active into v_id, v_active from public.store_couriers where restaurant_id = p_restaurant and lower(name) = lower(v_name);
  if v_active then raise exception 'Já existe um entregador com esse nome. Coloque o sobrenome para diferenciar.'; end if;
  if (select count(*) from public.store_couriers where restaurant_id = p_restaurant and active) >= 50 then raise exception 'Limite de 50 entregadores.'; end if;
  if v_id is not null then
    update public.store_couriers set active = true, name = v_name where id = v_id;
    return v_id;
  end if;
  insert into public.store_couriers (restaurant_id, name) values (p_restaurant, v_name) returning id into v_id;
  return v_id;
end $$;

create or replace function public.store_courier_remove(p_courier uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.store_couriers set active = false where id = p_courier and public.owns_restaurant(restaurant_id);
  if not found then raise exception 'Entregador não encontrado.'; end if;
end $$;

-- Escolher quem leva o pedido (nulo = tirar).
create or replace function public.store_assign_courier(p_order uuid, p_courier uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o record;
begin
  select id, restaurant_id, status, created_at into o from public.orders where id = p_order for update;
  if not found or not public.owns_restaurant(o.restaurant_id) then raise exception 'Pedido não encontrado'; end if;
  if p_courier is null then
    delete from public.store_deliveries where order_id = p_order;
    return;
  end if;
  if o.status not in ('pending', 'preparing', 'ready', 'delivered') then raise exception 'Este pedido não pode receber entregador.'; end if;
  if not exists (select 1 from public.store_couriers where id = p_courier and restaurant_id = o.restaurant_id and active) then
    raise exception 'Entregador não encontrado.';
  end if;
  if exists (select 1 from public.deliveries where order_id = p_order and status <> 'cancelled') then
    raise exception 'Este pedido já está com um Entregador PaPum.';
  end if;
  -- Pedido já entregue (correção depois): vale o dia do pedido.
  insert into public.store_deliveries (order_id, restaurant_id, store_courier_id, delivered_at)
  values (p_order, o.restaurant_id, p_courier, case when o.status = 'delivered' then o.created_at end)
  on conflict (order_id) do update set store_courier_id = excluded.store_courier_id;
end $$;

-- Pedido entregue: guarda a hora.
create or replace function public.store_deliveries_done()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.store_deliveries set delivered_at = case when new.status = 'delivered' then now() end where order_id = new.id;
  return null;
end $$;
drop trigger if exists trg_store_deliveries_done on public.orders;
create trigger trg_store_deliveries_done after update of status on public.orders
  for each row when (old.status is distinct from new.status) execute function public.store_deliveries_done();

-- Loja chamou um Entregador PaPum: sai o entregador próprio.
create or replace function public.store_deliveries_platform()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.store_deliveries where order_id = new.order_id;
  return null;
end $$;
drop trigger if exists trg_store_deliveries_platform on public.deliveries;
create trigger trg_store_deliveries_platform after insert or update of status on public.deliveries
  for each row when (new.status = 'searching') execute function public.store_deliveries_platform();

-- Entregas de um dia, por entregador. Cancelado não conta.
create or replace function public.store_courier_day(p_restaurant uuid, p_day date default null)
returns table (courier_id uuid, name text, active boolean, delivered int, on_route int, orders jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_day date := coalesce(p_day, (now() at time zone 'America/Recife')::date);
begin
  if not public.owns_restaurant(p_restaurant) then raise exception 'Sem permissão'; end if;
  return query
  select c.id, c.name, c.active,
         count(d.order_id) filter (where d.status = 'delivered')::int,
         count(d.order_id) filter (where d.status <> 'delivered')::int,
         coalesce(jsonb_agg(jsonb_build_object('number', d.order_number, 'client', d.client_name, 'done', d.status = 'delivered', 'at', d.at) order by d.at)
                  filter (where d.order_id is not null), '[]'::jsonb)
  from public.store_couriers c
  left join (
    select s.order_id, s.store_courier_id, o.status, o.order_number, o.client_name, coalesce(s.delivered_at, s.assigned_at) as at
      from public.store_deliveries s join public.orders o on o.id = s.order_id
     where s.restaurant_id = p_restaurant and o.status <> 'cancelled'
       and (coalesce(s.delivered_at, s.assigned_at) at time zone 'America/Recife')::date = v_day
  ) d on d.store_courier_id = c.id
  where c.restaurant_id = p_restaurant
  group by c.id, c.name, c.active
  having c.active or count(d.order_id) > 0
  order by 4 desc, 5 desc, lower(c.name);
end $$;

revoke all on function public.store_courier_add(uuid, text), public.store_courier_remove(uuid), public.store_assign_courier(uuid, uuid),
  public.store_courier_day(uuid, date), public.store_deliveries_done(), public.store_deliveries_platform() from public, anon;
grant execute on function public.store_courier_add(uuid, text), public.store_courier_remove(uuid), public.store_assign_courier(uuid, uuid),
  public.store_courier_day(uuid, date) to authenticated;

-- Conferência: deve aparecer "pronto".
select case when to_regclass('public.store_couriers') is not null and to_regclass('public.store_deliveries') is not null then 'pronto' end as entregadores_da_loja;
