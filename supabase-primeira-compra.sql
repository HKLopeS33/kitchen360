-- =====================================================================
-- CUPOM DE PRIMEIRA COMPRA (pago pelo Pá Pum) — pode rodar de novo.
-- Rode DEPOIS de supabase-auto-cancel.sql e supabase-free-shipping.sql.
--
-- Cliente sem nenhum pedido pago/aceito ganha X% no primeiro pedido (limite em R$).
-- O desconto sai do total na hora. Quando o pedido é ENTREGUE, a loja recebe
-- o valor do desconto como crédito na mensalidade (store_charges negativo).
-- Ajustes (app_settings): first_order_percent (0 = desligado), first_order_max.
-- =====================================================================
insert into public.app_settings (key, value) values ('first_order_percent', '10'), ('first_order_max', '15')
on conflict (key) do nothing;

alter table public.orders add column if not exists first_order_discount numeric(10,2) not null default 0;

-- Já tem algum pedido que valeu? (pendente de pagamento ou cancelado não conta)
create or replace function public.client_had_order(p_client uuid, p_except uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.orders o
    where o.client_id = p_client and o.status not in ('awaiting_payment', 'cancelled')
      and (p_except is null or o.id <> p_except));
$$;
revoke all on function public.client_had_order(uuid, uuid) from public, anon, authenticated;

-- Para o app mostrar a oferta: {percent, max} se o cliente (ou visitante) tem direito.
create or replace function public.first_order_offer()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_pct numeric := coalesce(public.setting_num('first_order_percent', 10), 0);
begin
  if v_pct <= 0 then return null; end if;
  if auth.uid() is not null and public.client_had_order(auth.uid()) then return null; end if;
  return jsonb_build_object('percent', v_pct, 'max', coalesce(public.setting_num('first_order_max', 15), 15));
end $$;
grant execute on function public.first_order_offer() to anon, authenticated;

-- Aplica o desconto (roda DEPOIS do recálculo do total e do frete grátis: nome "zzz").
create or replace function public.orders_apply_first_order()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pct numeric := coalesce(public.setting_num('first_order_percent', 10), 0);
        v_max numeric := coalesce(public.setting_num('first_order_max', 15), 15);
        v_disc numeric;
begin
  new.first_order_discount := 0;
  if v_pct <= 0 or new.client_id is null or public.client_had_order(new.client_id) then return new; end if;
  v_disc := least(round(new.total * v_pct / 100, 2), v_max, greatest(new.total - 1, 0));
  if v_disc > 0 then
    new.first_order_discount := v_disc;
    new.total := new.total - v_disc;
  end if;
  return new;
end $$;
drop trigger if exists zzz_orders_first_order on public.orders;
create trigger zzz_orders_first_order before insert on public.orders
  for each row execute function public.orders_apply_first_order();

-- Entregue: o Pá Pum devolve o desconto à loja (só para o primeiro pedido que vingou).
create or replace function public.orders_first_order_credit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered' and new.first_order_discount > 0
     and not exists (select 1 from public.orders o where o.client_id = new.client_id and o.id <> new.id
                       and o.status = 'delivered' and o.first_order_discount > 0) then
    insert into public.store_charges (restaurant_id, amount, reason)
    values (new.restaurant_id, -new.first_order_discount, 'Crédito 1ª compra · pedido #' || new.order_number);
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_first_order_credit on public.orders;
create trigger trg_orders_first_order_credit after update of status on public.orders
  for each row execute function public.orders_first_order_credit();

notify pgrst, 'reload schema';
select public.first_order_offer() as oferta_para_visitante;
