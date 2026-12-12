-- =====================================================================
-- FUNÇÃO "ENTREGADORES" LIGADA POR LOJA, COM COBRANÇA MENSAL
-- Rode inteiro no SQL Editor (pode rodar de novo).
-- Rode DEPOIS de supabase-entregadores.sql, supabase-chatbot-suporte.sql e supabase-coupons.sql.
--
-- restaurants.courier_access:
--   'off'  = desativado (a loja não consegue pedir entregador)
--   'free' = liberado sem cobrar
--   'paid' = liberado com valor mensal (entra na mensalidade da loja)
--
-- Lojas que JÁ existem ficam 'free' (nada muda para elas até você decidir).
-- Lojas NOVAS começam 'off' e podem pedir a ativação pelo painel.
-- O valor mensal é definido em Admin › Entregadores (app_settings 'courier_monthly_fee').
-- =====================================================================

-- 1) Coluna (as lojas atuais só são liberadas na primeira vez que roda) ----
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'restaurants' and column_name = 'courier_access') then
    alter table public.restaurants add column courier_access text not null default 'free';
    alter table public.restaurants alter column courier_access set default 'off';
  end if;
end $$;
alter table public.restaurants drop constraint if exists restaurants_courier_access_check;
alter table public.restaurants add constraint restaurants_courier_access_check check (courier_access in ('off', 'free', 'paid'));

-- Só o admin muda a liberação. Desativada, a taxa de entrega sai dos novos pedidos.
create or replace function public.restaurants_guard_courier_access()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not coalesce(public.is_admin(), false) then
    if tg_op = 'INSERT' then new.courier_access := 'off';
    else new.courier_access := old.courier_access;
    end if;
  end if;
  if new.courier_access = 'off' then new.courier_delivery := false; end if;
  return new;
end $$;
drop trigger if exists trg_restaurants_guard_courier_access on public.restaurants;
create trigger trg_restaurants_guard_courier_access before insert or update on public.restaurants
  for each row execute function public.restaurants_guard_courier_access();

-- 2) Bloqueio de verdade: loja desativada não abre corrida ----------------
-- (corridas que já estavam em andamento terminam normalmente)
create or replace function public.deliveries_check_courier_access()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.restaurants r where r.id = new.restaurant_id and r.courier_access = 'off') then
    raise exception 'A função Entregadores PaPum não está ativa nesta loja. Fale com a equipe PaPum para ativar.';
  end if;
  return new;
end $$;
drop trigger if exists trg_deliveries_courier_access on public.deliveries;
create trigger trg_deliveries_courier_access before insert on public.deliveries
  for each row execute function public.deliveries_check_courier_access();

-- 3) Cobrança mensal ------------------------------------------------------
-- A cobrança do PRÓXIMO mês nasce no mesmo instante em que a mensalidade é paga.
-- Ela guarda o pagamento que a criou, para não entrar na conta do mês que acabou
-- de ser pago. Sem isso o valor do mês pago continuava pendente e somava de novo
-- (o chatbot tinha esse problema; fica corrigido aqui também).
alter table public.store_charges add column if not exists created_by_payment text;

create or replace function public.settle_store_charges(p_restaurant uuid, p_amount numeric, p_payment text)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_sum numeric;
begin
  select coalesce(sum(amount), 0) into v_sum from public.store_charges
   where restaurant_id = p_restaurant and status = 'pending' and created_by_payment is distinct from p_payment;
  if coalesce(p_amount, 0) + 0.01 >= v_sum then
    update public.store_charges set status = 'paid', paid_payment_id = p_payment, paid_at = now()
     where restaurant_id = p_restaurant and status = 'pending' and created_by_payment is distinct from p_payment;
    return v_sum;
  end if;
  return 0;
end $$;
revoke all on function public.settle_store_charges(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.settle_store_charges(uuid, numeric, text) to service_role;

create or replace function public.restaurants_chatbot_next_charge()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.chatbot_status = 'active' and new.last_subscription_payment_id is distinct from old.last_subscription_payment_id
     and new.last_subscription_payment_id is not null then
    insert into public.store_charges (restaurant_id, amount, reason, created_by_payment)
    values (new.id, coalesce(public.setting_num('chatbot_fee', 50), 50), 'Chatbot · mensal', new.last_subscription_payment_id::text);
  end if;
  return new;
end $$;

create or replace function public.restaurants_courier_next_charge()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_fee numeric := coalesce(public.setting_num('courier_monthly_fee', 0), 0);
begin
  if new.courier_access = 'paid' and v_fee > 0
     and new.last_subscription_payment_id is distinct from old.last_subscription_payment_id
     and new.last_subscription_payment_id is not null then
    insert into public.store_charges (restaurant_id, amount, reason, created_by_payment)
    values (new.id, v_fee, 'Entregadores · mensal', new.last_subscription_payment_id::text);
  end if;
  return new;
end $$;
drop trigger if exists trg_restaurants_courier_charge on public.restaurants;
create trigger trg_restaurants_courier_charge after update of last_subscription_payment_id on public.restaurants
  for each row execute function public.restaurants_courier_next_charge();

-- 4) Pedido da loja -------------------------------------------------------
alter table public.store_requests drop constraint if exists store_requests_kind_check;
alter table public.store_requests add constraint store_requests_kind_check check (kind in ('chatbot', 'menu_help', 'courier'));

-- Situação para o painel da loja: liberação, valor mensal e se já pediu.
create or replace function public.store_courier_access(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_access text;
begin
  select courier_access into v_access from public.restaurants
   where id = p_restaurant and (owner_id = auth.uid() or public.is_admin());
  if not found then raise exception 'Loja não encontrada.'; end if;
  return jsonb_build_object('access', v_access,
    'fee', coalesce(public.setting_num('courier_monthly_fee', 0), 0),
    'requested', exists (select 1 from public.store_requests where restaurant_id = p_restaurant and kind = 'courier' and status = 'open'));
end $$;
revoke all on function public.store_courier_access(uuid) from public, anon;
grant execute on function public.store_courier_access(uuid) to authenticated;

create or replace function public.request_courier_access(p_restaurant uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_r record; v_id uuid; v_fee numeric := coalesce(public.setting_num('courier_monthly_fee', 0), 0); v_msg text;
begin
  select id, name, courier_access into v_r from public.restaurants where id = p_restaurant and owner_id = auth.uid() for update;
  if not found then raise exception 'Loja não encontrada.'; end if;
  if v_r.courier_access <> 'off' then raise exception 'A função Entregadores já está ativa.'; end if;
  if exists (select 1 from public.store_requests where restaurant_id = p_restaurant and kind = 'courier' and status = 'open') then
    raise exception 'Você já tem um pedido aguardando resposta.';
  end if;
  v_msg := case when v_fee > 0 then 'Quer ativar os entregadores por R$ ' || replace(to_char(v_fee, 'FM999990.00'), '.', ',') || ' por mês.'
                else 'Quer ativar os entregadores (valor mensal ainda não definido).' end;
  insert into public.store_requests (restaurant_id, kind, message) values (p_restaurant, 'courier', v_msg) returning id into v_id;
  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system', 'Pedido de entregadores: ' || v_r.name, v_msg || ' Toque para responder.',
         jsonb_build_object('kind', 'store_request', 'request_id', v_id, 'url', '/admin?aba=solicitacoes')
  from public.profiles p where p.role = 'admin';
end $$;
revoke all on function public.request_courier_access(uuid) from public, anon;
grant execute on function public.request_courier_access(uuid) to authenticated;

-- 5) Admin ativa, libera grátis ou desativa -------------------------------
-- Também responde o pedido em aberto da loja ('off' = recusado).
create or replace function public.admin_set_courier_access(p_restaurant uuid, p_access text)
returns void language plpgsql security definer set search_path = public as $$
declare v_r record; v_fee numeric := coalesce(public.setting_num('courier_monthly_fee', 0), 0); v_asked int;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Só o admin.'; end if;
  if p_access is null or p_access not in ('off', 'free', 'paid') then raise exception 'Opção inválida.'; end if;
  select id, owner_id, courier_access into v_r from public.restaurants where id = p_restaurant for update;
  if not found then raise exception 'Loja não encontrada.'; end if;
  if p_access = 'paid' and v_fee <= 0 then raise exception 'Defina o valor mensal dos entregadores antes de cobrar.'; end if;

  update public.store_requests set status = case when p_access = 'off' then 'declined' else 'done' end, decided_at = now()
   where restaurant_id = p_restaurant and kind = 'courier' and status = 'open';
  get diagnostics v_asked = row_count;
  if v_r.courier_access = p_access and v_asked = 0 then return; end if;

  update public.restaurants set courier_access = p_access where id = p_restaurant;

  if p_access = 'paid' and v_r.courier_access <> 'paid' then
    insert into public.store_charges (restaurant_id, amount, reason) values (p_restaurant, v_fee, 'Entregadores · mensal');
  elsif p_access <> 'paid' then
    delete from public.store_charges where restaurant_id = p_restaurant and status = 'pending' and reason = 'Entregadores · mensal';
  end if;

  if v_r.owner_id is not null then
    insert into public.notifications (user_id, type, title, body, data) values (v_r.owner_id, 'system',
      case when p_access <> 'off' then 'Entregadores PaPum ativados 🛵'
           when v_r.courier_access = 'off' then 'Pedido de entregadores não aprovado'
           else 'Entregadores PaPum desativados' end,
      case p_access
        when 'paid' then 'Você já pode pedir entregador nos pedidos. O valor de R$ ' || replace(to_char(v_fee, 'FM999990.00'), '.', ',') || ' por mês entra na sua mensalidade.'
        when 'free' then 'Você já pode pedir entregador nos pedidos, sem valor mensal.'
        else 'Fale com a equipe PaPum para saber mais.' end,
      jsonb_build_object('kind', 'store_request_answer', 'url', '/meu-restaurante?aba=pedidos'));
  end if;
end $$;
revoke all on function public.admin_set_courier_access(uuid, text) from public, anon;
grant execute on function public.admin_set_courier_access(uuid, text) to authenticated;

notify pgrst, 'reload schema';
select courier_access as entregadores, count(*) as lojas from public.restaurants group by 1;
