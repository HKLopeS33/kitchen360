-- =====================================================================
-- PEDIDO PELO WHATSAPP (PaPum): o robô fecha o pedido na conversa.
-- Rode inteiro no SQL Editor, DEPOIS de supabase-dinheiro.sql, supabase-balcao.sql,
-- supabase-chatbot-whatsapp.sql e supabase-conversas-painel.sql. Pode rodar de novo.
--
-- 1) O robô monta o pedido; o BANCO calcula o preço, com as regras do site.
-- 2) Só depois de o cliente confirmar em outra mensagem o pedido é criado.
-- 3) Pix: fica "aguardando pagamento" (a loja não vê) e é conferido a cada 10 segundos.
--    Pago = vai para a loja. Dinheiro: vai direto para a loja.
-- Comissões: as mesmas dos pedidos do site.
-- =====================================================================

alter table public.orders add column if not exists wa_conversation_id uuid references public.wa_conversations(id) on delete set null;
alter table public.orders add column if not exists client_phone text;   -- só no pedido do WhatsApp
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('app', 'counter', 'whatsapp'));
create index if not exists orders_wa_conversation on public.orders (wa_conversation_id) where wa_conversation_id is not null;
create index if not exists orders_wa_waiting on public.orders (created_at) where source = 'whatsapp' and status = 'awaiting_payment';

-- Formas de pagamento aceitas (a mesma correção de supabase-corrige-dinheiro.sql).
do $$
declare c record;
begin
  for c in select con.conname from pg_constraint con
            join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
           where con.conrelid = 'public.orders'::regclass and con.contype = 'c' and a.attname = 'payment_method'
  loop
    execute format('alter table public.orders drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('pix', 'credit_card', 'debit_card', 'cash', 'card', 'later'));


-- Pedido montado, esperando o "sim" do cliente.
create table if not exists public.wa_drafts (
  conversation_id uuid primary key references public.wa_conversations(id) on delete cascade,
  message_id      uuid not null,          -- mensagem que gerou o resumo
  payload         jsonb not null,
  total           numeric(10,2) not null,
  created_at      timestamptz not null default now()
);
-- Avisos do andamento do pedido para o cliente, no WhatsApp.
create table if not exists public.wa_order_notices (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  kind       text not null,
  tries      int not null default 0,
  claimed_at timestamptz,
  sent_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, kind)
);
alter table public.wa_drafts enable row level security;
alter table public.wa_order_notices enable row level security;
revoke all on public.wa_drafts, public.wa_order_notices from anon, authenticated;
grant all on public.wa_drafts, public.wa_order_notices to service_role;

-- Origem do pedido: só as funções do servidor criam pedido de balcão ou do WhatsApp.
create or replace function public.orders_guard_source()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.source := old.source;
    new.client_phone := old.client_phone;
    if new.wa_conversation_id is not null then new.wa_conversation_id := old.wa_conversation_id; end if;
    return new;
  end if;
  if coalesce(current_setting('app.whatsapp_order', true), '') = '1' then new.source := 'whatsapp'; return new; end if;
  new.wa_conversation_id := null; new.client_phone := null;
  new.source := case when coalesce(current_setting('app.counter_order', true), '') = '1' then 'counter' else 'app' end;
  return new;
end $$;
-- Quem pede pelo WhatsApp não tem conta nem cidade cadastrada.
drop trigger if exists orders_same_city on public.orders;
create trigger orders_same_city before insert on public.orders
  for each row when (new.source = 'app') execute function public.orders_same_city();

-- Cria o pedido com as mesmas regras do site: loja aberta, preço, complementos, frete, dinheiro.
create or replace function public.wa_insert_order(p_conversation uuid, p_order jsonb)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v public.orders; c public.wa_conversations; v_el jsonb; m record; t time := (now() at time zone 'America/Recife')::time;
        v_claims text := current_setting('request.jwt.claims', true); v_role text := current_setting('request.jwt.claim.role', true);
        v_pay text := p_order->>'payment';
begin
  select * into c from public.wa_conversations where id = p_conversation for update;
  if not found then raise exception 'Conversa não encontrada.'; end if;
  if not public.chatbot_allowed(c.restaurant_id) then raise exception 'O pedido pelo WhatsApp não está disponível agora.'; end if;
  if jsonb_typeof(p_order->'items') is distinct from 'array' or jsonb_array_length(p_order->'items') not between 1 and 30 then raise exception 'Escolha de 1 a 30 itens.'; end if;
  if length(trim(coalesce(p_order->>'name', ''))) < 2 then raise exception 'Falta o nome do cliente.'; end if;
  if length(trim(coalesce(p_order->>'address', ''))) < 6 then raise exception 'Falta o endereço completo, com rua, número e bairro.'; end if;
  if v_pay is null or v_pay not in ('pix', 'cash') then raise exception 'Escolha Pix ou dinheiro.'; end if;
  if v_pay = 'pix' and not exists (select 1 from public.restaurant_secrets s where s.restaurant_id = c.restaurant_id and coalesce(trim(s.mp_access_token), '') <> '') then
    raise exception 'Esta loja não está recebendo Pix por aqui.';
  end if;
  if v_pay = 'cash' then
    perform pg_advisory_xact_lock(hashtext('cash:' || c.customer));
    if (select count(*) from public.orders o where o.client_phone = c.customer and o.payment_method = 'cash' and o.status in ('pending', 'preparing', 'ready')) >= 2 then
      raise exception 'Este cliente já tem 2 pedidos em dinheiro em andamento. Precisa esperar a entrega ou pagar com Pix.';
    end if;
  end if;
  for v_el in select * from jsonb_array_elements(p_order->'items') loop
    select name, time_from, time_until into m from public.menu_items where id = (v_el->>'id')::uuid and restaurant_id = c.restaurant_id;
    if found and not (case when m.time_from is not null and m.time_until is not null and m.time_from > m.time_until then t >= m.time_from or t < m.time_until
                           else t >= coalesce(m.time_from, t) and (m.time_until is null or t < m.time_until) end) then
      raise exception '"%" não é vendido neste horário.', m.name;
    end if;
  end loop;

  -- Entra como um cliente comum, para o banco conferir tudo (o servidor do robô pularia as regras).
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.role', 'anon', true), set_config('app.whatsapp_order', '1', true);
  insert into public.orders (restaurant_id, client_id, client_name, client_email, client_phone, wa_conversation_id, items, total, delivery_address, notes, payment_method, change_for, source)
  values (c.restaurant_id, null, left(trim(p_order->>'name'), 80), '', c.customer, c.id, p_order->'items', 0, left(trim(p_order->>'address'), 300),
    left(trim(coalesce(p_order->>'notes', '')), 300), v_pay, case when v_pay = 'cash' then nullif(p_order->>'change_for', '')::numeric end, 'whatsapp')
  returning * into v;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true), set_config('request.jwt.claim.role', coalesce(v_role, ''), true), set_config('app.whatsapp_order', '', true);
  return v;
end $$;

-- Calcula o pedido sem criar (cria e desfaz) e guarda o rascunho.
create or replace function public.wa_quote_order(p_conversation uuid, p_message uuid, p_order jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.orders;
begin
  begin
    v := public.wa_insert_order(p_conversation, p_order);
    raise exception using errcode = 'PQ001', message = 'só cálculo';
  exception
    when sqlstate 'PQ001' then null;
    when raise_exception then return jsonb_build_object('error', sqlerrm);
  end;
  insert into public.wa_drafts (conversation_id, message_id, payload, total) values (p_conversation, p_message, p_order, v.total)
  on conflict (conversation_id) do update set message_id = excluded.message_id, payload = excluded.payload, total = excluded.total, created_at = now();
  return jsonb_build_object('items', v.items, 'total', v.total, 'delivery_fee', v.delivery_fee, 'free_shipping', coalesce(v.free_shipping, false),
    'name', v.client_name, 'address', v.delivery_address, 'notes', v.notes, 'payment', v.payment_method, 'change_for', v.change_for);
end $$;

-- Cria o pedido que o cliente confirmou.
create or replace function public.wa_place_order(p_conversation uuid, p_message uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.orders; d public.wa_drafts;
begin
  perform 1 from public.wa_conversations where id = p_conversation for update;
  select * into d from public.wa_drafts where conversation_id = p_conversation;
  if not found or d.created_at < now() - interval '2 hours' then return jsonb_build_object('error', 'Não há pedido montado. Monte o pedido de novo.'); end if;
  if d.message_id = p_message then return jsonb_build_object('error', 'O cliente ainda não viu o resumo. Espere a confirmação dele.'); end if;
  if exists (select 1 from public.orders where wa_conversation_id = p_conversation and status = 'awaiting_payment') then
    return jsonb_build_object('error', 'Ainda há um Pix em aberto nesta conversa. Tente de novo.');
  end if;
  begin
    v := public.wa_insert_order(p_conversation, d.payload);
    if v.total <> d.total then raise exception 'O preço mudou desde o resumo. Monte o pedido de novo para o cliente confirmar.'; end if;
  exception when raise_exception then return jsonb_build_object('error', sqlerrm);
  end;
  delete from public.wa_drafts where conversation_id = p_conversation;
  return to_jsonb(v);
end $$;

-- Avisos: pago, aceito, saiu, entregue, cancelado.
create or replace function public.orders_wa_notice()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_kind text;
begin
  if new.status = old.status then return new; end if;
  v_kind := case new.status
    when 'pending' then case when old.status = 'awaiting_payment' then 'pago' end
    when 'preparing' then 'aceito' when 'ready' then 'saiu' when 'delivered' then 'entregue'
    when 'cancelled' then case when old.status <> 'awaiting_payment' then 'cancelado'
                               when new.cancel_reason is distinct from 'cliente_trocou' then 'pix_venceu' end end;
  -- Pagou o pedido: um resumo que ainda esperava confirmação deixa de valer.
  if v_kind = 'pago' then delete from public.wa_drafts where conversation_id = new.wa_conversation_id; end if;
  if v_kind is not null then
    insert into public.wa_order_notices (order_id, kind) values (new.id, v_kind) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_wa_notice on public.orders;
create trigger trg_orders_wa_notice after update of status on public.orders
  for each row when (new.source = 'whatsapp') execute function public.orders_wa_notice();

create or replace function public.wa_claim_notices()
returns table (id bigint, kind text, order_id uuid) language sql security definer set search_path = public as $$
  with q as (
    select n.id from public.wa_order_notices n
     where n.sent_at is null and n.tries < 3 and n.created_at > now() - interval '1 hour'
       and (n.claimed_at is null or n.claimed_at < now() - interval '1 minute')
     order by n.id limit 20 for update skip locked
  ), u as (
    update public.wa_order_notices n set tries = n.tries + 1, claimed_at = now() from q where n.id = q.id returning n.id, n.kind, n.order_id
  ) select u.id, u.kind, u.order_id from u order by u.id;
$$;

-- A cada 10 segundos: só chama o servidor se houver Pix em aberto ou aviso para mandar.
create or replace function public.wa_orders_tick()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.orders where source = 'whatsapp' and status = 'awaiting_payment')
     and not exists (select 1 from public.wa_order_notices where sent_at is null and tries < 3 and created_at > now() - interval '1 hour') then
    return false;
  end if;
  perform net.http_post(
    url     := 'https://lafrpypxfioqvtvilqbp.supabase.co/functions/v1/clever-worker',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.platform_secrets where key = 'cron_secret')),
    body    := '{}'::jsonb);
  return true;
end $$;
revoke all on function public.wa_insert_order(uuid, jsonb), public.wa_quote_order(uuid, uuid, jsonb), public.wa_place_order(uuid, uuid),
                       public.wa_claim_notices(), public.wa_orders_tick() from public, anon, authenticated;
grant execute on function public.wa_quote_order(uuid, uuid, jsonb), public.wa_place_order(uuid, uuid), public.wa_claim_notices() to service_role;

-- Limite de respostas por conversa: de 30 para 60 por hora (um pedido completo usa umas 8).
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

-- O que o robô sabe: agora com o código dos itens, as formas de pagamento e o pedido montado.
create or replace function public.wa_bot_context(p_conversation uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'loja', jsonb_build_object('id', r.id, 'nome', r.name, 'descricao', r.description, 'categoria', r.category,
      'endereco', r.address, 'bairro', r.neighborhood, 'cidade', r.city, 'uf', r.state, 'telefone', r.phone,
      'abre', to_char(r.open_time, 'HH24:MI'), 'fecha', to_char(r.close_time, 'HH24:MI'), 'aberta_hoje', r.is_open_today,
      'entrega_min', r.delivery_time_min, 'entrega_max', r.delivery_time_max, 'frete_gratis', r.free_shipping,
      'frete_gratis_minimo', r.free_shipping_min, 'aviso', r.promo_text,
      'pix', exists (select 1 from public.restaurant_secrets s where s.restaurant_id = r.id and coalesce(trim(s.mp_access_token), '') <> ''),
      'dinheiro', r.cash_allowed and r.cash_enabled),
    'extra', b.extra_info,
    'cardapio', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.name, 'descricao', m.description, 'preco', coalesce(public.item_promo_price(m.id), m.price),
        'categoria', m.category, 'de', to_char(m.time_from, 'HH24:MI'), 'ate', to_char(m.time_until, 'HH24:MI'),
        'opcoes', (select jsonb_agg(jsonb_build_object('grupo', g.name, 'min', g.min_select, 'max', g.max_select,
                     'itens', (select jsonb_agg(jsonb_build_object('id', o.id, 'nome', o.name, 'preco', o.price) order by o.sort_order, o.name)
                                 from public.menu_options o where o.group_id = g.id and o.available)) order by g.sort_order, g.name)
                     from public.menu_option_groups g where g.menu_item_id = m.id)) order by m.category, m.sort_order, m.name)
      from public.menu_items m where m.restaurant_id = r.id and m.available), '[]'::jsonb),
    'promocoes', coalesce((select jsonb_agg(jsonb_build_object('titulo', pr.title, 'descricao', pr.description, 'preco', pr.promo_price, 'preco_antes', pr.original_price) order by pr.created_at)
      from public.promotions pr where pr.restaurant_id = r.id and pr.is_active and pr.starts_at <= now() and (pr.ends_at is null or pr.ends_at > now())), '[]'::jsonb),
    'pedidos', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select o.order_number as numero, o.status, o.total, to_char(o.created_at at time zone 'America/Recife', 'DD/MM HH24:MI') as feito_em
          from public.orders o left join public.profiles p on p.id = o.client_id
         where o.restaurant_id = r.id and o.created_at > now() - interval '3 days'
           and (o.wa_conversation_id = c.id or length(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g')) >= 10 and length(c.customer) >= 12
           and right(regexp_replace(p.phone, '\D', '', 'g'), 8) = right(c.customer, 8)
           and left(regexp_replace(regexp_replace(p.phone, '\D', '', 'g'), '^55(?=\d{10,11}$)', ''), 2) = substr(c.customer, 3, 2))
         order by o.created_at desc limit 3) x), '[]'::jsonb),
    'cliente', c.name,
    'endereco_anterior', (select o.delivery_address from public.orders o where o.wa_conversation_id = c.id and o.status <> 'cancelled' order by o.created_at desc limit 1),
    'rascunho', (select jsonb_build_object('total', d.total) from public.wa_drafts d where d.conversation_id = c.id and d.created_at > now() - interval '2 hours'))
  from public.wa_conversations c
  join public.restaurants r on r.id = c.restaurant_id
  join public.whatsapp_bots b on b.restaurant_id = r.id
  where c.id = p_conversation;
$$;

-- Telefone na comanda e histórico ao lado da conversa: incluem os pedidos do WhatsApp.
create or replace function public.store_order_phone(p_order uuid)
returns text language sql stable security definer set search_path = public as $$
  select nullif(trim(coalesce(regexp_replace(o.client_phone, '^55(?=\d{10,11}$)', ''), p.phone)), '')
    from public.orders o
    join public.restaurants r on r.id = o.restaurant_id
    left join public.profiles p on p.id = o.client_id
   where o.id = p_order and o.status <> 'awaiting_payment'
     and (r.owner_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.store_order_phone(uuid) from public, anon;
grant execute on function public.store_order_phone(uuid) to authenticated;

create or replace function public.wa_customer(p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c public.wa_conversations; v jsonb;
begin
  select c.* into v_c from public.wa_conversations c
    join public.restaurants r on r.id = c.restaurant_id
   where c.id = p_conversation and r.owner_id = auth.uid();
  if not found then raise exception 'Conversa não encontrada.'; end if;

  with mine as (
    select o.id, o.order_number, o.status, o.total, o.created_at, o.client_name, o.delivery_address
      from public.orders o left join public.profiles p on p.id = o.client_id
      cross join lateral (select regexp_replace(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') as d) t
     where o.restaurant_id = v_c.restaurant_id and o.status <> 'awaiting_payment'
       and (o.client_phone = v_c.customer or length(t.d) in (10, 11) and length(v_c.customer) in (12, 13) and left(v_c.customer, 2) = '55'
       and right(t.d, 8) = right(v_c.customer, 8) and left(t.d, 2) = substr(v_c.customer, 3, 2))
  )
  select jsonb_build_object(
    'orders', (select count(*) from mine where status <> 'cancelled'),
    'spent', (select coalesce(sum(total), 0) from mine where status <> 'cancelled'),
    'name', (select client_name from mine order by created_at desc limit 1),
    'address', (select delivery_address from mine order by created_at desc limit 1),
    'recent', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select id, order_number, status, total, created_at from mine order by created_at desc limit 5) x), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- O entregador do PaPum também vê o telefone de quem pediu pelo WhatsApp.
create or replace function public.courier_current()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', d.id, 'status', d.status, 'fee', d.fee_courier, 'accepted_at', d.accepted_at, 'picked_at', d.picked_at,
    'order_number', o.order_number, 'items', o.items, 'notes', o.notes,
    'client_name', o.client_name, 'client_phone', coalesce(regexp_replace(o.client_phone, '^55(?=\d{10,11}$)', ''), p.phone), 'delivery_address', o.delivery_address,
    'store_name', r.name, 'store_address', coalesce(r.address, '') || coalesce(' · ' || r.neighborhood, ''),
    'store_phone', r.phone, 'store_lat', r.lat, 'store_lng', r.lng, 'city', r.city, 'state', r.state)
  from public.deliveries d
  join public.orders o on o.id = d.order_id
  join public.restaurants r on r.id = d.restaurant_id
  left join public.profiles p on p.id = o.client_id
  where d.courier_id = auth.uid() and d.status in ('accepted', 'picked_up')
  order by d.accepted_at desc limit 1;
$$;

-- Agendador: confere o Pix a cada 10 segundos e limpa o registro dele todo dia.
select cron.schedule('whatsapp-orders', '10 seconds', $cron$ select public.wa_orders_tick(); $cron$);
select cron.schedule('whatsapp-orders-clean', '20 6 * * *', $cron$
  delete from cron.job_run_details d using cron.job j where j.jobid = d.jobid and j.jobname = 'whatsapp-orders' and d.start_time < now() - interval '1 day' $cron$);

notify pgrst, 'reload schema';
select jobname, schedule from cron.job where jobname like 'whatsapp-orders%' order by 1;
