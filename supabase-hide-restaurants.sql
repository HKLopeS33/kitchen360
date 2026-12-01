-- =====================================================================
-- OCULTAR ESTABELECIMENTOS (admin) — rode inteiro no SQL Editor.
-- Pode rodar mais de uma vez.
--
-- O admin pode ocultar lojas inativas: somem da lista e das promoções do
-- app e não recebem pedidos novos. Os pedidos antigos continuam aparecendo
-- (com o nome da loja) no histórico dos clientes.
-- =====================================================================

alter table public.restaurants add column if not exists hidden_by_admin boolean not null default false;
alter table public.restaurants add column if not exists hidden_at       timestamptz;

-- Só o admin muda esses campos (o dono não consegue se "reexibir").
create or replace function public.protect_restaurant_hidden()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() or public.is_privileged() then
    if new.hidden_by_admin is distinct from coalesce(old.hidden_by_admin, false) then
      new.hidden_at := case when new.hidden_by_admin then now() else null end;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.hidden_by_admin := false;
    new.hidden_at := null;
  else
    new.hidden_by_admin := old.hidden_by_admin;
    new.hidden_at := old.hidden_at;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_restaurant_hidden on public.restaurants;
create trigger protect_restaurant_hidden
  before insert or update on public.restaurants
  for each row execute function public.protect_restaurant_hidden();

-- Loja oculta não recebe pedido novo (mesmo que alguém tenha o link).
create or replace function public.orders_block_hidden_restaurant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.restaurants where id = new.restaurant_id and hidden_by_admin) then
    raise exception 'Este estabelecimento não está recebendo pedidos no momento';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_block_hidden_restaurant on public.orders;
create trigger orders_block_hidden_restaurant
  before insert on public.orders
  for each row execute function public.orders_block_hidden_restaurant();

notify pgrst, 'reload schema';
