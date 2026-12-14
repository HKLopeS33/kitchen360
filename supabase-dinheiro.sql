-- =====================================================================
-- PAGAMENTO EM DINHEIRO, COM TROCO (PaPum)
-- Rode inteiro no SQL Editor. Pode rodar de novo.
--
-- restaurants.cash_allowed = o ADMIN permite (Admin > Lojas). Começa desligado.
-- restaurants.cash_enabled = a LOJA liga ou desliga (Configurações).
-- O cliente só vê "Dinheiro" quando os dois estão ligados.
--
-- O pedido em dinheiro vai direto para a loja aceitar (não espera pagamento).
-- Comissão: 5% dos pedidos em dinheiro ENTREGUES, cobrada junto com a mensalidade
-- (muda em Admin > Ajustes; app_settings 'cash_commission_percent').
-- Não usa Entregador PaPum: o dinheiro fica com a loja ou com o entregador dela.
-- =====================================================================

alter table public.restaurants add column if not exists cash_allowed boolean not null default false;
alter table public.restaurants add column if not exists cash_enabled boolean not null default false;
alter table public.orders add column if not exists change_for numeric(10,2);  -- "troco para"; vazio = não precisa

insert into public.app_settings (key, value) values ('cash_commission_percent', '5') on conflict (key) do nothing;
drop policy if exists "app_settings_cash_public" on public.app_settings;
create policy "app_settings_cash_public" on public.app_settings for select using (key = 'cash_commission_percent');

-- Cobrança de cada pedido em dinheiro, separada das outras taxas.
alter table public.store_charges add column if not exists cash_order_id uuid references public.orders(id) on delete set null;
alter table public.store_charges add column if not exists cash_base numeric(10,2);
create unique index if not exists store_charges_cash_order on public.store_charges (cash_order_id);

-- 1) Só o admin dá a permissão. Sem permissão, a chave da loja fica desligada.
create or replace function public.restaurants_guard_cash()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not coalesce(public.is_admin(), false) then
    if tg_op = 'INSERT' then new.cash_allowed := false;
    else new.cash_allowed := old.cash_allowed;
    end if;
  end if;
  if not new.cash_allowed then new.cash_enabled := false; end if;
  return new;
end $$;
drop trigger if exists trg_restaurants_guard_cash on public.restaurants;
create trigger trg_restaurants_guard_cash before insert or update on public.restaurants
  for each row execute function public.restaurants_guard_cash();

create or replace function public.admin_set_cash(p_restaurant uuid, p_allowed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_old boolean;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Sem permissão'; end if;
  select owner_id, cash_allowed into v_owner, v_old from public.restaurants where id = p_restaurant for update;
  if not found then raise exception 'Loja não encontrada'; end if;
  if v_old = coalesce(p_allowed, false) then return; end if;
  update public.restaurants set cash_allowed = coalesce(p_allowed, false) where id = p_restaurant;
  if v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'system',
      case when p_allowed then 'Pagamento em dinheiro liberado' else 'Pagamento em dinheiro desativado' end,
      case when p_allowed then 'Para começar a receber em dinheiro, ligue a opção em Configurações.'
           else 'Os próximos pedidos da sua loja serão pagos só por Pix ou cartão.' end,
      jsonb_build_object('url', '/configuracoes#dinheiro'));
  end if;
end $$;
revoke all on function public.admin_set_cash(uuid, boolean) from public, anon;
grant execute on function public.admin_set_cash(uuid, boolean) to authenticated;

-- 2) Pedido em dinheiro. Roda por último (nome "zzzzz"), com o total já fechado.
create or replace function public.orders_apply_cash()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.payment_method is distinct from 'cash' then new.change_for := null; return new; end if;
  if not exists (select 1 from public.restaurants r where r.id = new.restaurant_id and r.cash_allowed and r.cash_enabled) then
    raise exception 'Esta loja não está recebendo em dinheiro agora. Escolha Pix ou cartão.';
  end if;
  if new.client_id is not null then
    perform pg_advisory_xact_lock(hashtext('cash:' || new.client_id::text));
    if (select count(*) from public.orders o where o.client_id = new.client_id and o.payment_method = 'cash'
          and o.status in ('pending', 'preparing', 'ready')) >= 2 then
      raise exception 'Você já tem 2 pedidos em dinheiro em andamento. Espere a entrega ou pague com Pix ou cartão.';
    end if;
  end if;
  if new.change_for = new.total then new.change_for := null; end if;
  if new.change_for < new.total then
    raise exception 'O valor para o troco precisa ser maior que o total do pedido (R$ %).', replace(to_char(new.total, 'FM999990.00'), '.', ',');
  end if;
  if new.change_for > new.total + 1000 then raise exception 'Confira o valor informado para o troco.'; end if;
  new.status := 'pending';
  new.payment_status := 'pending';
  new.payment_id := null;
  new.pending_since := now();
  -- A parte do cliente na entrega (delivery_fee) é da loja. Nada foi descontado pelo
  -- Mercado Pago, então não existe taxa do PaPum para devolver quando a loja entrega.
  new.courier_fee_total := 0;
  return new;
end $$;
drop trigger if exists zzzzz_orders_cash on public.orders;
create trigger zzzzz_orders_cash before insert on public.orders
  for each row execute function public.orders_apply_cash();

-- A loja muda o andamento do pedido, nunca o valor nem a forma de pagamento.
create or replace function public.orders_guard_money()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_privileged() then
    new.total := old.total; new.delivery_fee := old.delivery_fee;
    new.payment_method := old.payment_method; new.change_for := old.change_for;
  end if;
  return new;
end $$;
drop trigger if exists aab_orders_guard_money on public.orders;
create trigger aab_orders_guard_money before update on public.orders
  for each row execute function public.orders_guard_money();

-- Entregue = dinheiro recebido, e a comissão entra na próxima mensalidade.
create or replace function public.orders_cash_received()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pct numeric := least(greatest(coalesce(public.setting_num('cash_commission_percent', 5), 5), 0), 30);
        v_base numeric; v_fee numeric;
begin
  if new.status <> 'delivered' or old.status is not distinct from 'delivered' then return new; end if;
  if new.payment_method is distinct from 'cash' then return new; end if;
  new.payment_status := 'approved';
  v_base := greatest(new.total - coalesce(new.delivery_fee, 0), 0);  -- a entrega é da loja
  v_fee := round(v_base * v_pct / 100, 2);
  new.platform_fee := v_fee;
  if v_fee > 0 then
    insert into public.store_charges (restaurant_id, amount, reason, cash_order_id, cash_base)
    values (new.restaurant_id, v_fee, 'Pedido em dinheiro #' || new.order_number || ' · ' || replace(trim_scale(v_pct)::text, '.', ',') || '% de R$ ' ||
            replace(to_char(v_base, 'FM999990.00'), '.', ','), new.id, v_base)
    on conflict (cash_order_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_cash_received on public.orders;
create trigger trg_orders_cash_received before update of status on public.orders
  for each row execute function public.orders_cash_received();

-- 3) Entregador PaPum não leva pedido em dinheiro.
create or replace function public.deliveries_no_cash()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.orders o where o.id = new.order_id and o.payment_method = 'cash') then
    raise exception 'Pedido em dinheiro: a entrega é feita pela loja ou pelo entregador dela.';
  end if;
  return new;
end $$;
drop trigger if exists trg_deliveries_no_cash on public.deliveries;
create trigger trg_deliveries_no_cash before insert on public.deliveries
  for each row execute function public.deliveries_no_cash();

-- 4) Avisos da loja: mostram o dinheiro e o troco (o resto é igual ao que já existia).
create or replace function public.notify_restaurant_order_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_qty int; v_cash boolean := new.payment_method is not distinct from 'cash';
begin
  select owner_id into v_owner from public.restaurants where id = new.restaurant_id;
  if v_owner is null then return new; end if;
  select coalesce(sum((e->>'quantity')::int), 0) into v_qty
  from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) e;

  if new.status = 'pending' and (tg_op = 'INSERT' or old.status = 'awaiting_payment') then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'new_order', 'Novo pedido #' || new.order_number,
      coalesce(nullif(new.client_name, ''), 'Cliente') || ' · ' || v_qty ||
        case when v_qty = 1 then ' item · R$ ' else ' itens · R$ ' end ||
        replace(to_char(new.total, 'FM999990.00'), '.', ',') ||
        case when not v_cash then '' when new.change_for is null then ' · em dinheiro, sem troco'
             else ' · em dinheiro, troco para R$ ' || replace(to_char(new.change_for, 'FM999990.00'), '.', ',') end,
      jsonb_build_object('order_id', new.id, 'restaurant_id', new.restaurant_id));
  elsif tg_op = 'UPDATE' and new.status = 'cancelled'
        and old.status in ('pending', 'preparing', 'ready')
        and auth.uid() is distinct from v_owner then
    insert into public.notifications (user_id, type, title, body, data)
    values (v_owner, 'order_status', 'Pedido #' || new.order_number || ' cancelado',
      coalesce(nullif(new.client_name, ''), 'Cliente') || case when v_cash then ' · pedido em dinheiro' else ' · pagamento cancelado ou estornado' end,
      jsonb_build_object('order_id', new.id, 'restaurant_id', new.restaurant_id));
  end if;
  return new;
end $$;

-- 5) Pagamento da mensalidade: quita as cobranças, da mais antiga para a mais nova, até
-- onde o valor pago cobre. Assim, um pedido entregue entre gerar o Pix e pagar fica para
-- o mês seguinte (antes, nada era quitado e tudo era cobrado de novo).
create or replace function public.settle_store_charges(p_restaurant uuid, p_amount numeric, p_payment text)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_last bigint; v_sum numeric;
begin
  -- O mesmo pagamento pode ser avisado duas vezes: só conta uma.
  if exists (select 1 from public.store_charges where restaurant_id = p_restaurant and paid_payment_id = p_payment) then return 0; end if;
  create temp table if not exists _settle (id uuid, n bigint, acc numeric) on commit drop;
  truncate _settle;
  insert into _settle
  select id, row_number() over w, sum(amount) over w from public.store_charges
   where restaurant_id = p_restaurant and status = 'pending' and created_by_payment is distinct from p_payment
  window w as (order by created_at, id);
  select n, acc into v_last, v_sum from _settle where acc <= coalesce(p_amount, 0) + 0.01 order by n desc limit 1;
  if v_last is null then return 0; end if;
  update public.store_charges c set status = 'paid', paid_payment_id = p_payment, paid_at = now()
    from _settle s where s.id = c.id and s.n <= v_last;
  return v_sum;
end $$;
revoke all on function public.settle_store_charges(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.settle_store_charges(uuid, numeric, text) to service_role;

notify pgrst, 'reload schema';
select count(*) as lojas, count(*) filter (where cash_allowed) as liberadas_para_dinheiro from public.restaurants;
