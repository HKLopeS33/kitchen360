-- =====================================================================
-- CHATBOT DE WHATSAPP PELA META — rode inteiro no SQL Editor (pode rodar de novo).
-- Rode DEPOIS de supabase-entregador-por-loja.sql.
--
-- Para a loja poder conectar o WhatsApp, DUAS mensalidades precisam estar em dia:
--   1) a mensalidade do PaPum (o período de teste não conta);
--   2) a mensalidade do chatbot (app_settings 'chatbot_fee'), paga ANTES, vale 30 dias.
-- Se uma das duas vencer, o robô para de responder sozinho.
-- =====================================================================

-- 1) Tabelas ---------------------------------------------------------------
create table if not exists public.whatsapp_bots (
  restaurant_id   uuid primary key references public.restaurants(id) on delete cascade,
  paid_until      timestamptz,
  enabled         boolean not null default true,
  status          text not null default 'disconnected' check (status in ('disconnected', 'connected', 'error')),
  error           text,
  phone_number_id text unique,
  waba_id         text,
  display_phone   text,
  verified_name   text,
  uses_app        boolean not null default false,   -- continua no WhatsApp Business do celular
  connected_at    timestamptz,
  extra_info      text not null default '',
  warned          text,
  updated_at      timestamptz not null default now()
);
-- Chave de acesso da Meta de cada loja: só as funções do servidor leem.
create table if not exists public.whatsapp_bot_secrets (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  access_token  text not null,
  expires_at    timestamptz,
  pin           text,
  updated_at    timestamptz not null default now()
);
create table if not exists public.chatbot_payments (
  payment_id    text primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  amount        numeric(10,2) not null,
  status        text not null default 'pending' check (status in ('pending', 'paid')),
  created_at    timestamptz not null default now(),
  paid_at       timestamptz
);
create table if not exists public.wa_conversations (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null references public.restaurants(id) on delete cascade,
  customer         text not null,
  name             text,
  last_message_at  timestamptz not null default now(),
  last_customer_at timestamptz,
  last_preview     text not null default '',
  unread           int not null default 0,
  needs_human      boolean not null default false,
  bot_paused_until timestamptz,
  created_at       timestamptz not null default now(),
  unique (restaurant_id, customer)
);
create index if not exists wa_conversations_recent on public.wa_conversations (restaurant_id, last_message_at desc);
create table if not exists public.wa_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  restaurant_id   uuid not null references public.restaurants(id) on delete cascade,
  wa_id           text unique,
  author          text not null check (author in ('customer', 'bot', 'store', 'phone')),
  kind            text not null default 'text',
  body            text not null default '',
  status          text,
  error           text,
  created_at      timestamptz not null default clock_timestamp()
);
create index if not exists wa_messages_conversation on public.wa_messages (conversation_id, created_at);
create table if not exists public.wa_usage (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  month         date not null,
  replies       int not null default 0,
  limit_warned  boolean not null default false,
  primary key (restaurant_id, month)
);

-- 2) Acesso: a loja só LÊ o que é dela; toda mudança passa pelas funções ------
alter table public.whatsapp_bots        enable row level security;
alter table public.whatsapp_bot_secrets enable row level security;
alter table public.chatbot_payments     enable row level security;
alter table public.wa_conversations     enable row level security;
alter table public.wa_messages          enable row level security;
alter table public.wa_usage             enable row level security;
revoke all on public.whatsapp_bots, public.whatsapp_bot_secrets, public.chatbot_payments,
              public.wa_conversations, public.wa_messages, public.wa_usage from anon, authenticated;
grant select on public.wa_conversations, public.wa_messages to authenticated;
grant all on public.whatsapp_bots, public.whatsapp_bot_secrets, public.chatbot_payments,
             public.wa_conversations, public.wa_messages, public.wa_usage to service_role;
drop policy if exists "wa_conversations_owner" on public.wa_conversations;
create policy "wa_conversations_owner" on public.wa_conversations for select using (
  exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));
drop policy if exists "wa_messages_owner" on public.wa_messages;
create policy "wa_messages_owner" on public.wa_messages for select using (
  exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid()));

-- 3) Regra dos dois pagamentos ------------------------------------------------
insert into public.app_settings (key, value) values ('chatbot_fee', '50') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chatbot_monthly_limit', '3000') on conflict (key) do nothing;
-- Vendas fechadas até a Meta aprovar o aplicativo. O admin abre em Solicitações > Chatbot.
insert into public.app_settings (key, value) values ('chatbot_open', 'false') on conflict (key) do nothing;

-- Pode comprar? Vendas abertas, ou loja que já usa (piloto, cortesia, renovação).
create or replace function public.chatbot_open(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true' from public.app_settings where key = 'chatbot_open'), false)
      or exists (select 1 from public.whatsapp_bots b where b.restaurant_id = p_restaurant and b.paid_until is not null);
$$;
revoke all on function public.chatbot_open(uuid) from public, anon, authenticated;
grant execute on function public.chatbot_open(uuid) to service_role;

create or replace function public.chatbot_platform_paid(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select r.subscription_status = 'active' and r.subscription_active_until > now()
                          and not coalesce(r.hidden_by_admin, false)
                     from public.restaurants r where r.id = p_restaurant), false);
$$;
create or replace function public.chatbot_allowed(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.chatbot_platform_paid(p_restaurant)
     and coalesce((select b.paid_until > now() from public.whatsapp_bots b where b.restaurant_id = p_restaurant), false);
$$;
revoke all on function public.chatbot_platform_paid(uuid), public.chatbot_allowed(uuid) from public, anon, authenticated;
grant execute on function public.chatbot_platform_paid(uuid), public.chatbot_allowed(uuid) to service_role;

-- Situação para o painel da loja.
create or replace function public.chatbot_state(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_b public.whatsapp_bots; v_used int;
begin
  if not (public.is_admin() or exists (select 1 from public.restaurants where id = p_restaurant and owner_id = auth.uid())) then
    raise exception 'Loja não encontrada.';
  end if;
  select * into v_b from public.whatsapp_bots where restaurant_id = p_restaurant;
  select replies into v_used from public.wa_usage
   where restaurant_id = p_restaurant and month = date_trunc('month', now() at time zone 'America/Recife')::date;
  return jsonb_build_object(
    'fee', coalesce(public.setting_num('chatbot_fee', 50), 50),
    'open', public.chatbot_open(p_restaurant),
    'platform_paid', public.chatbot_platform_paid(p_restaurant),
    'paid', coalesce(v_b.paid_until > now(), false), 'paid_until', v_b.paid_until,
    'allowed', public.chatbot_allowed(p_restaurant),
    'enabled', coalesce(v_b.enabled, true), 'status', coalesce(v_b.status, 'disconnected'), 'error', v_b.error,
    'phone', v_b.display_phone, 'name', v_b.verified_name, 'uses_app', coalesce(v_b.uses_app, false),
    'extra_info', coalesce(v_b.extra_info, ''),
    'replies', coalesce(v_used, 0), 'limit', coalesce(public.setting_num('chatbot_monthly_limit', 3000), 3000),
    'unread', (select count(*) from public.wa_conversations c where c.restaurant_id = p_restaurant and (c.unread > 0 or c.needs_human)));
end $$;
revoke all on function public.chatbot_state(uuid) from public, anon;
grant execute on function public.chatbot_state(uuid) to authenticated;

-- Pagamento aprovado: soma 30 dias. Repetir o mesmo pagamento não soma de novo.
create or replace function public.chatbot_apply_payment(p_restaurant uuid, p_amount numeric, p_payment text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_p public.chatbot_payments; v_until timestamptz; v_owner uuid;
begin
  select owner_id into v_owner from public.restaurants where id = p_restaurant for update;
  if not found or coalesce(trim(p_payment), '') = '' then return false; end if;
  select * into v_p from public.chatbot_payments where payment_id = p_payment for update;
  if found and (v_p.status = 'paid' or v_p.restaurant_id <> p_restaurant) then return false; end if;
  -- Vale o preço combinado quando o Pix foi gerado; sem registro, o preço atual.
  if coalesce(p_amount, 0) + 0.01 < coalesce(v_p.amount, public.setting_num('chatbot_fee', 50), 50) then return false; end if;

  insert into public.chatbot_payments (payment_id, restaurant_id, amount, status, paid_at)
  values (p_payment, p_restaurant, p_amount, 'paid', now())
  on conflict (payment_id) do update set status = 'paid', paid_at = now();

  insert into public.whatsapp_bots (restaurant_id, paid_until) values (p_restaurant, now() + interval '30 days')
  on conflict (restaurant_id) do update
    set paid_until = greatest(coalesce(whatsapp_bots.paid_until, now()), now()) + interval '30 days', updated_at = now()
  returning paid_until into v_until;

  -- Entra na receita do admin (linha "Chatbot") já quitado.
  insert into public.store_charges (restaurant_id, amount, reason, status, paid_payment_id, paid_at)
  values (p_restaurant, p_amount, 'Chatbot · mensal', 'paid', p_payment, now());
  perform set_config('app.chatbot', '1', true);
  update public.restaurants set chatbot_status = 'active' where id = p_restaurant and chatbot_status <> 'active';

  if v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data) values (v_owner, 'system', 'Chatbot liberado! 🤖',
      'Pagamento confirmado. Vale até ' || to_char(v_until at time zone 'America/Recife', 'DD/MM/YYYY') || '.',
      jsonb_build_object('kind', 'chatbot', 'url', '/configuracoes#chatbot'));
  end if;
  return true;
end $$;
revoke all on function public.chatbot_apply_payment(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.chatbot_apply_payment(uuid, numeric, text) to service_role;

-- O admin pode liberar dias sem cobrar (teste, cortesia).
create or replace function public.admin_grant_chatbot(p_restaurant uuid, p_days int)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_until timestamptz;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Só o admin.'; end if;
  if p_days is null or p_days < 0 or p_days > 365 then raise exception 'Informe de 0 a 365 dias.'; end if;
  v_until := now() + make_interval(days => p_days);
  insert into public.whatsapp_bots (restaurant_id, paid_until) values (p_restaurant, v_until)
  on conflict (restaurant_id) do update set paid_until = excluded.paid_until, updated_at = now();
  return v_until;
end $$;
revoke all on function public.admin_grant_chatbot(uuid, int) from public, anon;
grant execute on function public.admin_grant_chatbot(uuid, int) to authenticated;

create or replace function public.admin_chatbots()
returns table (restaurant_id uuid, name text, platform_paid boolean, paid_until timestamptz, status text, phone text, error text, replies int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Só o admin.'; end if;
  return query
  select r.id, r.name, public.chatbot_platform_paid(r.id), b.paid_until, coalesce(b.status, 'disconnected'), b.display_phone, b.error,
         coalesce((select u.replies from public.wa_usage u where u.restaurant_id = r.id
                    and u.month = date_trunc('month', now() at time zone 'America/Recife')::date), 0)
  from public.restaurants r left join public.whatsapp_bots b on b.restaurant_id = r.id
  order by b.paid_until desc nulls last, r.name;
end $$;
revoke all on function public.admin_chatbots() from public, anon;
grant execute on function public.admin_chatbots() to authenticated;

-- 4) Ações da loja ------------------------------------------------------------
create or replace function public.chatbot_save(p_restaurant uuid, p_enabled boolean, p_extra text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.restaurants where id = p_restaurant and owner_id = auth.uid()) then
    raise exception 'Loja não encontrada.';
  end if;
  update public.whatsapp_bots set enabled = coalesce(p_enabled, enabled),
         extra_info = coalesce(left(p_extra, 2000), extra_info), updated_at = now()
   where restaurant_id = p_restaurant;
end $$;

create or replace function public.wa_mark_read(p_conversation uuid)
returns void language sql security definer set search_path = public as $$
  update public.wa_conversations c set unread = 0
   where c.id = p_conversation and c.unread > 0
     and exists (select 1 from public.restaurants r where r.id = c.restaurant_id and r.owner_id = auth.uid());
$$;

-- Pausar (a loja assume) ou devolver a conversa para o robô.
create or replace function public.wa_set_bot(p_conversation uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.wa_conversations c
     set bot_paused_until = case when p_on then null else now() + interval '12 hours' end, needs_human = false
   where c.id = p_conversation
     and exists (select 1 from public.restaurants r where r.id = c.restaurant_id and r.owner_id = auth.uid());
  if not found then raise exception 'Conversa não encontrada.'; end if;
end $$;
revoke all on function public.chatbot_save(uuid, boolean, text), public.wa_mark_read(uuid), public.wa_set_bot(uuid, boolean) from public, anon;
grant execute on function public.chatbot_save(uuid, boolean, text), public.wa_mark_read(uuid), public.wa_set_bot(uuid, boolean) to authenticated;

-- 5) Funções usadas só pelo servidor do robô ------------------------------------
-- Guarda uma mensagem (a Meta pode repetir o aviso: a mesma mensagem entra uma vez).
create or replace function public.wa_log_message(p_restaurant uuid, p_customer text, p_name text, p_wa_id text,
                                                 p_author text, p_kind text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid; v_m uuid; v_preview text := left(coalesce(p_body, ''), 120);
begin
  insert into public.wa_conversations (restaurant_id, customer, name) values (p_restaurant, p_customer, nullif(trim(p_name), ''))
  on conflict (restaurant_id, customer) do update set name = coalesce(nullif(trim(p_name), ''), wa_conversations.name)
  returning id into v_c;
  insert into public.wa_messages (conversation_id, restaurant_id, wa_id, author, kind, body)
  values (v_c, p_restaurant, p_wa_id, p_author, coalesce(p_kind, 'text'), left(coalesce(p_body, ''), 5000))
  on conflict (wa_id) do nothing returning id into v_m;
  if v_m is null then return jsonb_build_object('conversation', v_c, 'message', null); end if;

  update public.wa_conversations set last_message_at = now(), last_preview = v_preview,
         last_customer_at = case when p_author = 'customer' then now() else last_customer_at end,
         unread = case when p_author = 'customer' then unread + 1 when p_author in ('store', 'phone') then 0 else unread end,
         -- Uma pessoa da loja respondeu: o robô sai da conversa por 2 horas.
         bot_paused_until = case when p_author in ('store', 'phone')
                                 then greatest(coalesce(bot_paused_until, now()), now() + interval '2 hours') else bot_paused_until end,
         needs_human = case when p_author in ('store', 'phone') then false else needs_human end
   where id = v_c;
  return jsonb_build_object('conversation', v_c, 'message', v_m);
end $$;

-- O robô pode responder agora? 'ok' já desconta uma resposta do mês.
create or replace function public.wa_claim_reply(p_conversation uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_c public.wa_conversations; v_b public.whatsapp_bots; v_u public.wa_usage;
        v_month date := date_trunc('month', now() at time zone 'America/Recife')::date;
begin
  select * into v_c from public.wa_conversations where id = p_conversation for update;
  if not found then return 'sem_conversa'; end if;
  select * into v_b from public.whatsapp_bots where restaurant_id = v_c.restaurant_id;
  if not found or v_b.status <> 'connected' or not v_b.enabled then return 'desligado'; end if;
  if not public.chatbot_allowed(v_c.restaurant_id) then return 'vencido'; end if;
  if v_c.bot_paused_until > now() then return 'pausado'; end if;
  -- Trava contra dois robôs conversando entre si.
  if (select count(*) from public.wa_messages where conversation_id = p_conversation and author = 'bot' and created_at > now() - interval '1 hour') >= 60 then
    return 'excesso';
  end if;
  insert into public.wa_usage (restaurant_id, month) values (v_c.restaurant_id, v_month) on conflict do nothing;
  select * into v_u from public.wa_usage where restaurant_id = v_c.restaurant_id and month = v_month for update;
  if v_u.replies >= coalesce(public.setting_num('chatbot_monthly_limit', 3000), 3000) then return 'limite'; end if;
  update public.wa_usage set replies = replies + 1 where restaurant_id = v_c.restaurant_id and month = v_month;
  return 'ok';
end $$;

-- Passa a conversa para uma pessoa e avisa a loja.
create or replace function public.wa_handoff(p_conversation uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_c public.wa_conversations; v_owner uuid;
begin
  select * into v_c from public.wa_conversations where id = p_conversation for update;
  if not found then return; end if;
  update public.wa_conversations set needs_human = true, bot_paused_until = now() + interval '12 hours' where id = p_conversation;
  if v_c.needs_human then return; end if;
  select owner_id into v_owner from public.restaurants where id = v_c.restaurant_id;
  if v_owner is not null then
    insert into public.notifications (user_id, type, title, body, data) values (v_owner, 'system',
      'Cliente esperando no WhatsApp: ' || coalesce(v_c.name, '+' || v_c.customer), left(coalesce(nullif(trim(p_reason), ''), 'Pediu para falar com uma pessoa.'), 200),
      jsonb_build_object('kind', 'wa_handoff', 'url', '/conversas?c=' || p_conversation));
  end if;
end $$;

-- Tudo o que o robô pode saber da loja, mais os pedidos recentes DESTE cliente.
create or replace function public.wa_bot_context(p_conversation uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'loja', jsonb_build_object('id', r.id, 'nome', r.name, 'descricao', r.description, 'categoria', r.category,
      'endereco', r.address, 'bairro', r.neighborhood, 'cidade', r.city, 'uf', r.state, 'telefone', r.phone,
      'abre', to_char(r.open_time, 'HH24:MI'), 'fecha', to_char(r.close_time, 'HH24:MI'), 'aberta_hoje', r.is_open_today,
      'entrega_min', r.delivery_time_min, 'entrega_max', r.delivery_time_max, 'frete_gratis', r.free_shipping,
      'frete_gratis_minimo', r.free_shipping_min, 'aviso', r.promo_text),
    'extra', b.extra_info,
    'cardapio', coalesce((select jsonb_agg(jsonb_build_object('nome', m.name, 'descricao', m.description, 'preco', m.price,
        'categoria', m.category, 'de', to_char(m.time_from, 'HH24:MI'), 'ate', to_char(m.time_until, 'HH24:MI'),
        'opcoes', (select jsonb_agg(jsonb_build_object('grupo', g.name, 'min', g.min_select, 'max', g.max_select,
                     'itens', (select jsonb_agg(jsonb_build_object('nome', o.name, 'preco', o.price) order by o.sort_order, o.name)
                                 from public.menu_options o where o.group_id = g.id and o.available)) order by g.sort_order, g.name)
                     from public.menu_option_groups g where g.menu_item_id = m.id)) order by m.category, m.sort_order, m.name)
      from public.menu_items m where m.restaurant_id = r.id and m.available), '[]'::jsonb),
    'promocoes', coalesce((select jsonb_agg(jsonb_build_object('titulo', pr.title, 'descricao', pr.description, 'preco', pr.promo_price, 'preco_antes', pr.original_price) order by pr.created_at)
      from public.promotions pr where pr.restaurant_id = r.id and pr.is_active and pr.starts_at <= now() and (pr.ends_at is null or pr.ends_at > now())), '[]'::jsonb),
    'pedidos', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select o.order_number as numero, o.status, o.total, to_char(o.created_at at time zone 'America/Recife', 'DD/MM HH24:MI') as feito_em
          from public.orders o join public.profiles p on p.id = o.client_id
         where o.restaurant_id = r.id and o.created_at > now() - interval '3 days'
           and length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 10 and length(c.customer) >= 12
           and right(regexp_replace(p.phone, '\D', '', 'g'), 8) = right(c.customer, 8)
           and left(regexp_replace(regexp_replace(p.phone, '\D', '', 'g'), '^55(?=\d{10,11}$)', ''), 2) = substr(c.customer, 3, 2)
         order by o.created_at desc limit 3) x), '[]'::jsonb),
    'cliente', c.name)
  from public.wa_conversations c
  join public.restaurants r on r.id = c.restaurant_id
  join public.whatsapp_bots b on b.restaurant_id = r.id
  where c.id = p_conversation;
$$;
revoke all on function public.wa_log_message(uuid, text, text, text, text, text, text), public.wa_claim_reply(uuid),
                       public.wa_handoff(uuid, text), public.wa_bot_context(uuid) from public, anon, authenticated;
grant execute on function public.wa_log_message(uuid, text, text, text, text, text, text), public.wa_claim_reply(uuid),
                          public.wa_handoff(uuid, text), public.wa_bot_context(uuid) to service_role;

-- 6) O jeito antigo (pedir, o admin aprovar e somar na mensalidade) sai ----------
drop trigger if exists trg_restaurants_chatbot_charge on public.restaurants;
delete from public.store_charges where status = 'pending' and reason = 'Chatbot · mensal';
do $$
begin
  perform set_config('app.chatbot', '1', true);
  with q as (
    update public.store_requests set status = 'done', decided_at = now() where kind = 'chatbot' and status = 'open' returning restaurant_id
  )
  insert into public.notifications (user_id, type, title, body, data)
  select r.owner_id, 'system', 'O chatbot do WhatsApp mudou 🤖', 'Quando o novo chatbot for liberado, você mesmo ativa em Configurações: paga a mensalidade dele e conecta o seu WhatsApp. Nada foi cobrado.',
         jsonb_build_object('kind', 'chatbot', 'url', '/configuracoes#chatbot')
  from q join public.restaurants r on r.id = q.restaurant_id where r.owner_id is not null;
  update public.restaurants r set chatbot_status = 'none' where chatbot_status <> 'none'
    and not exists (select 1 from public.whatsapp_bots b where b.restaurant_id = r.id and b.paid_until > now());
end $$;
create or replace function public.store_requests_no_chatbot()
returns trigger language plpgsql as $$
begin
  if new.kind = 'chatbot' then raise exception 'Agora o chatbot é ativado em Configurações › Chatbot no WhatsApp.'; end if;
  return new;
end $$;
drop trigger if exists trg_store_requests_no_chatbot on public.store_requests;
create trigger trg_store_requests_no_chatbot before insert on public.store_requests
  for each row execute function public.store_requests_no_chatbot();

-- 7) Todo dia às 9h (Recife): avisos de vencimento e limpeza (LGPD: 90 dias) -----
create or replace function public.chatbot_daily()
returns void language plpgsql security definer set search_path = public as $$
begin
  with due as (
    update public.whatsapp_bots set warned = paid_until::text || case when paid_until > now() then ' antes' else ' venceu' end
     where paid_until is not null and paid_until < now() + interval '3 days'
       and warned is distinct from paid_until::text || case when paid_until > now() then ' antes' else ' venceu' end
    returning restaurant_id, paid_until
  )
  insert into public.notifications (user_id, type, title, body, data)
  select r.owner_id, 'system', case when d.paid_until > now() then 'Seu chatbot vence em breve' else 'Seu chatbot venceu' end,
         case when d.paid_until > now() then 'Vale até ' || to_char(d.paid_until at time zone 'America/Recife', 'DD/MM') || '. Renove para o robô não parar.'
              else 'O robô parou de responder no WhatsApp. Renove para ele voltar.' end,
         jsonb_build_object('kind', 'chatbot', 'url', '/configuracoes#chatbot')
  from due d join public.restaurants r on r.id = d.restaurant_id where r.owner_id is not null;

  perform set_config('app.chatbot', '1', true);
  update public.restaurants r set chatbot_status = 'none' where chatbot_status = 'active'
    and not exists (select 1 from public.whatsapp_bots b where b.restaurant_id = r.id and b.paid_until > now());
  delete from public.wa_messages where created_at < now() - interval '90 days';
  delete from public.wa_conversations where last_message_at < now() - interval '90 days';
end $$;
revoke all on function public.chatbot_daily() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'chatbot-daily') then perform cron.unschedule('chatbot-daily'); end if;
end $$;
select cron.schedule('chatbot-daily', '0 12 * * *', $cron$ select public.chatbot_daily(); $cron$);

notify pgrst, 'reload schema';
select 'ok' as chatbot_whatsapp, public.setting_num('chatbot_fee', 50) as valor_mensal,
       public.setting_num('chatbot_monthly_limit', 3000) as limite_de_respostas;
