-- =====================================================================
-- COMPLEMENTOS / MONTE SEU PRATO — rode inteiro no SQL Editor (pode rodar de novo)
--
-- Cada item do cardápio pode ter grupos de opções:
--   • "Escolha o ponto da carne" (obrigatório, escolhe 1)
--   • "Adicionais" (opcional, até 5, cada um com preço)
-- O banco confere as escolhas e recalcula o preço do pedido.
-- =====================================================================

create table if not exists public.menu_option_groups (
  id            uuid primary key default gen_random_uuid(),
  menu_item_id  uuid not null references public.menu_items(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name          text not null check (char_length(trim(name)) between 1 and 80),
  min_select    integer not null default 0 check (min_select between 0 and 20),
  max_select    integer not null default 1 check (max_select between 1 and 20),
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  check (max_select >= min_select)
);
create index if not exists menu_option_groups_item on public.menu_option_groups (menu_item_id, sort_order);

create table if not exists public.menu_options (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.menu_option_groups(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name          text not null check (char_length(trim(name)) between 1 and 80),
  price         numeric(10,2) not null default 0 check (price >= 0 and price <= 9999),
  available     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists menu_options_group on public.menu_options (group_id, sort_order);

alter table public.menu_option_groups enable row level security;
alter table public.menu_options enable row level security;

-- Todos veem (cardápio é público); só o dono da loja (ou admin) altera.
drop policy if exists "option_groups_select" on public.menu_option_groups;
create policy "option_groups_select" on public.menu_option_groups for select using (true);
drop policy if exists "option_groups_write" on public.menu_option_groups;
create policy "option_groups_write" on public.menu_option_groups for all
  using (public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));

drop policy if exists "options_select" on public.menu_options;
create policy "options_select" on public.menu_options for select using (true);
drop policy if exists "options_write" on public.menu_options;
create policy "options_write" on public.menu_options for all
  using (public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));

grant select on public.menu_option_groups, public.menu_options to anon, authenticated;
grant insert, update, delete on public.menu_option_groups, public.menu_options to authenticated;

-- A loja é sempre a do item / do grupo (ninguém cria opção na loja dos outros).
create or replace function public.option_groups_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select restaurant_id into new.restaurant_id from public.menu_items where id = new.menu_item_id;
  if new.restaurant_id is null then raise exception 'Item não encontrado'; end if;
  new.name := trim(new.name);
  return new;
end; $$;
drop trigger if exists trg_option_groups_fill on public.menu_option_groups;
create trigger trg_option_groups_fill before insert or update on public.menu_option_groups
  for each row execute function public.option_groups_fill();

create or replace function public.options_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select restaurant_id into new.restaurant_id from public.menu_option_groups where id = new.group_id;
  if new.restaurant_id is null then raise exception 'Grupo não encontrado'; end if;
  new.name := trim(new.name);
  return new;
end; $$;
drop trigger if exists trg_options_fill on public.menu_options;
create trigger trg_options_fill before insert or update on public.menu_options
  for each row execute function public.options_fill();


-- Pedido: confere complementos e recalcula o preço (substitui a versão anterior).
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

    -- Complementos escolhidos (ids únicos e válidos).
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

    -- Mínimo e máximo de cada grupo.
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

    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'id', v_item.id, 'name', v_item.name, 'category', v_item.category,
        'price', v_price + v_extra, 'quantity', v_qty
      )
      || case when v_promo is not null then jsonb_build_object('original_price', v_item.price + v_extra) else '{}'::jsonb end
      || case when v_found > 0 then jsonb_build_object('options', v_opts) else '{}'::jsonb end
      || case when v_note is not null then jsonb_build_object('note', v_note) else '{}'::jsonb end
    );
    v_total := v_total + (v_price + v_extra) * v_qty;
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
