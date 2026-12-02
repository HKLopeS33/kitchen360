-- =====================================================================
-- FRETE GRÁTIS A PARTIR DE UM VALOR — rode inteiro no SQL Editor (pode rodar de novo)
--
-- A loja liga "Frete grátis" e define um valor mínimo:
--   vazio ou 0 = frete grátis em todo pedido
--   20,00      = frete grátis para pedidos a partir de R$ 20,00
-- O banco grava em cada pedido se o frete saiu grátis (o celular não decide).
-- =====================================================================

alter table public.restaurants add column if not exists free_shipping_min numeric(10,2);
alter table public.restaurants drop constraint if exists restaurants_free_shipping_min_check;
alter table public.restaurants add constraint restaurants_free_shipping_min_check
  check (free_shipping_min is null or free_shipping_min between 0 and 9999);

alter table public.orders add column if not exists free_shipping boolean;

-- O nome começa com "zz" para rodar DEPOIS do gatilho que recalcula o total
-- (gatilhos do mesmo tipo rodam em ordem alfabética).
create or replace function public.orders_set_free_shipping()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select coalesce(r.free_shipping, false) and new.total >= coalesce(r.free_shipping_min, 0)
    into new.free_shipping
  from public.restaurants r
  where r.id = new.restaurant_id;
  return new;
end;
$$;

drop trigger if exists zz_orders_set_free_shipping on public.orders;
create trigger zz_orders_set_free_shipping
  before insert on public.orders
  for each row execute function public.orders_set_free_shipping();

notify pgrst, 'reload schema';
