-- =====================================================================
-- CHATBOT (+R$ 50/mês) E AJUDA PARA MONTAR O CARDÁPIO — rode inteiro (pode rodar de novo).
-- Rode DEPOIS de supabase-auto-cancel.sql (store_charges).
--
-- Chatbot: a loja pede (precisa ter WhatsApp) → você aprova no Admin › Solicitações
--   → entra +R$ 50 na próxima mensalidade, e de novo a cada mensalidade paga.
--   Valor em app_settings 'chatbot_fee'. Cancelar remove a cobrança pendente.
-- Cardápio: a loja descreve/manda o link das fotos → você recebe a notificação.
-- =====================================================================

alter table public.restaurants add column if not exists whatsapp text;
alter table public.restaurants add column if not exists chatbot_status text not null default 'none';
alter table public.restaurants drop constraint if exists restaurants_chatbot_status_check;
alter table public.restaurants add constraint restaurants_chatbot_status_check check (chatbot_status in ('none', 'requested', 'active'));

insert into public.app_settings (key, value) values ('chatbot_fee', '50') on conflict (key) do nothing;

-- Só o banco (pelas funções abaixo) ou o admin mudam o status do chatbot.
create or replace function public.restaurants_guard_chatbot()
returns trigger language plpgsql as $$
begin
  if new.chatbot_status is distinct from old.chatbot_status
     and coalesce(current_setting('app.chatbot', true), '') <> '1' and not public.is_admin() then
    new.chatbot_status := old.chatbot_status;
  end if;
  return new;
end $$;
drop trigger if exists trg_restaurants_guard_chatbot on public.restaurants;
create trigger trg_restaurants_guard_chatbot before update on public.restaurants
  for each row execute function public.restaurants_guard_chatbot();

create table if not exists public.store_requests (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind          text not null check (kind in ('chatbot', 'menu_help')),
  message       text not null default '',
  status        text not null default 'open' check (status in ('open', 'done', 'declined')),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create index if not exists store_requests_open on public.store_requests (status, created_at desc);

alter table public.store_requests enable row level security;
drop policy if exists "store_requests_select" on public.store_requests;
create policy "store_requests_select" on public.store_requests for select using (
  public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));
grant select on public.store_requests to authenticated;

-- A loja faz um pedido.
create or replace function public.create_store_request(p_restaurant uuid, p_kind text, p_message text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_r public.restaurants; v_id uuid;
begin
  select * into v_r from public.restaurants where id = p_restaurant and owner_id = auth.uid();
  if not found then raise exception 'Loja não encontrada.'; end if;
  if exists (select 1 from public.store_requests where restaurant_id = p_restaurant and kind = p_kind and status = 'open') then
    raise exception 'Você já tem um pedido aguardando resposta.';
  end if;
  if p_kind = 'chatbot' then
    if coalesce(trim(v_r.whatsapp), '') = '' then raise exception 'Cadastre o WhatsApp da loja antes de pedir o chatbot.'; end if;
    if v_r.chatbot_status = 'active' then raise exception 'O chatbot já está ativo.'; end if;
    perform set_config('app.chatbot', '1', true);
    update public.restaurants set chatbot_status = 'requested' where id = p_restaurant;
  end if;
  insert into public.store_requests (restaurant_id, kind, message)
  values (p_restaurant, p_kind, left(coalesce(p_message, ''), 2000)) returning id into v_id;

  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system',
    case when p_kind = 'chatbot' then 'Pedido de chatbot: ' else 'Ajuda com o cardápio: ' end || v_r.name,
    case when p_kind = 'chatbot' then 'WhatsApp ' || v_r.whatsapp || '. Toque para aprovar.'
         else coalesce(nullif(left(p_message, 140), ''), 'A loja pediu ajuda para montar o cardápio.') end,
    jsonb_build_object('kind', 'store_request', 'request_id', v_id, 'url', '/admin?aba=solicitacoes')
  from public.profiles p where p.role = 'admin';
  return v_id;
end $$;
revoke all on function public.create_store_request(uuid, text, text) from public, anon;
grant execute on function public.create_store_request(uuid, text, text) to authenticated;

-- Admin responde.
create or replace function public.decide_store_request(p_request uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = public as $$
declare v_q public.store_requests; v_owner uuid; v_fee numeric := coalesce(public.setting_num('chatbot_fee', 50), 50);
begin
  if not public.is_admin() then raise exception 'Só o admin.'; end if;
  select * into v_q from public.store_requests where id = p_request;
  if not found or v_q.status <> 'open' then raise exception 'Pedido não encontrado ou já respondido.'; end if;
  update public.store_requests set status = case when p_accept then 'done' else 'declined' end, decided_at = now() where id = p_request;
  select owner_id into v_owner from public.restaurants where id = v_q.restaurant_id;

  if v_q.kind = 'chatbot' then
    perform set_config('app.chatbot', '1', true);
    update public.restaurants set chatbot_status = case when p_accept then 'active' else 'none' end where id = v_q.restaurant_id;
    if p_accept then
      insert into public.store_charges (restaurant_id, amount, reason) values (v_q.restaurant_id, v_fee, 'Chatbot · mensal');
    end if;
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data) values (v_owner, 'system',
      case when v_q.kind = 'chatbot' then case when p_accept then 'Chatbot aprovado! 🤖' else 'Chatbot não aprovado' end
           else case when p_accept then 'Pedido de ajuda com o cardápio concluído ✅' else 'Pedido de ajuda com o cardápio' end end,
      case when v_q.kind = 'chatbot' then case when p_accept
             then 'A equipe Pá Pum vai falar com você no WhatsApp para configurar. O valor entra na próxima mensalidade.'
             else 'Fale com a equipe Pá Pum para saber mais.' end
           else case when p_accept then 'Confira seu cardápio no painel.' else 'Fale com a equipe Pá Pum para saber mais.' end end,
      jsonb_build_object('kind', 'store_request_answer', 'url', case when v_q.kind = 'chatbot' then '/configuracoes#chatbot' else '/meu-restaurante?aba=cardapio' end));
  end if;
  return case when p_accept then 'done' else 'declined' end;
end $$;
revoke all on function public.decide_store_request(uuid, boolean) from public, anon;
grant execute on function public.decide_store_request(uuid, boolean) to authenticated;

-- Loja ou admin cancela o chatbot.
create or replace function public.cancel_chatbot(p_restaurant uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or exists (select 1 from public.restaurants where id = p_restaurant and owner_id = auth.uid())) then
    raise exception 'Loja não encontrada.';
  end if;
  perform set_config('app.chatbot', '1', true);
  update public.restaurants set chatbot_status = 'none' where id = p_restaurant;
  update public.store_requests set status = 'declined', decided_at = now()
   where restaurant_id = p_restaurant and kind = 'chatbot' and status = 'open';
  delete from public.store_charges where restaurant_id = p_restaurant and status = 'pending' and reason = 'Chatbot · mensal';
  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system', 'Chatbot cancelado: ' || r.name, 'A cobrança de chatbot pendente foi removida.',
         jsonb_build_object('kind', 'store_request', 'url', '/admin?aba=solicitacoes')
  from public.profiles p, public.restaurants r where p.role = 'admin' and r.id = p_restaurant;
end $$;
revoke all on function public.cancel_chatbot(uuid) from public, anon;
grant execute on function public.cancel_chatbot(uuid) to authenticated;

-- Mensalidade paga com chatbot ativo → já lança o chatbot do próximo mês.
create or replace function public.restaurants_chatbot_next_charge()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.chatbot_status = 'active' and new.last_subscription_payment_id is distinct from old.last_subscription_payment_id
     and new.last_subscription_payment_id is not null then
    insert into public.store_charges (restaurant_id, amount, reason)
    values (new.id, coalesce(public.setting_num('chatbot_fee', 50), 50), 'Chatbot · mensal');
  end if;
  return new;
end $$;
drop trigger if exists trg_restaurants_chatbot_charge on public.restaurants;
create trigger trg_restaurants_chatbot_charge after update of last_subscription_payment_id on public.restaurants
  for each row execute function public.restaurants_chatbot_next_charge();

notify pgrst, 'reload schema';

select 'ok' as chatbot_e_suporte, (select count(*) from public.store_requests) as pedidos;
