-- =====================================================================
-- ENTREGADORES PÁ PUM (drive.papumdelivery.com.br) — rode inteiro no SQL Editor.
-- Pode rodar de novo. Rode DEPOIS de supabase-primeira-compra.sql.
--
-- Como funciona:
--  • O entregador se cadastra (CNH, selfie, veículo, Pix) e o admin aprova.
--  • A loja toca "Pedir entregador" no pedido: os entregadores disponíveis num
--    raio da loja são avisados e o PRIMEIRO que aceitar leva a corrida.
--  • Foto na retirada e na entrega; localização em tempo real para o cliente.
--  • Taxa (ajustes em app_settings): courier_fee_total (8) dividida entre cliente
--    e loja (courier_client_share = 50%). O entregador ganha courier_fee_courier (7)
--    e o resto fica com o Pá Pum. O valor entra no split do Mercado Pago (vai para
--    a conta do Pá Pum) e o admin repassa o saldo do entregador por Pix.
-- =====================================================================

insert into public.app_settings (key, value) values
  ('courier_fee_total', '8'), ('courier_fee_courier', '7'), ('courier_client_share', '50'),
  ('courier_radius_km', '5')
on conflict (key) do nothing;

-- Distância em km entre dois pontos (fórmula de haversine).
create or replace function public.km_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
$$;

-- public.is_admin() já existe (supabase-addons.sql).

-- 1) Loja: localização e adesão -----------------------------------------
alter table public.restaurants add column if not exists lat double precision;
alter table public.restaurants add column if not exists lng double precision;
alter table public.restaurants add column if not exists courier_delivery boolean not null default false;

create or replace function public.store_set_courier_settings(p_lat double precision, p_lng double precision, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.restaurants where owner_id = auth.uid() limit 1;
  if v_id is null then raise exception 'Loja não encontrada'; end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then
    raise exception 'Localização inválida';
  end if;
  update public.restaurants set
    lat = coalesce(p_lat, lat), lng = coalesce(p_lng, lng),
    courier_delivery = coalesce(p_enabled, courier_delivery)
  where id = v_id;
end $$;
grant execute on function public.store_set_courier_settings(double precision, double precision, boolean) to authenticated;

-- 2) Taxa de entrega no pedido ------------------------------------------
alter table public.orders add column if not exists delivery_fee numeric(10,2) not null default 0;      -- parte do cliente (já no total)
alter table public.orders add column if not exists courier_fee_total numeric(10,2) not null default 0; -- taxa inteira (cliente + loja)

-- Quanto o cliente paga de entrega nesta loja (para o carrinho mostrar).
create or replace function public.courier_fee_quote(p_restaurant uuid, p_subtotal numeric default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record; v_total numeric; v_client numeric;
begin
  select courier_delivery, mp_oauth_connected, free_shipping, free_shipping_min into r
  from public.restaurants where id = p_restaurant;
  if not found or not coalesce(r.courier_delivery, false) or not coalesce(r.mp_oauth_connected, false) then
    return jsonb_build_object('enabled', false, 'client', 0, 'total', 0);
  end if;
  v_total := coalesce(public.setting_num('courier_fee_total', 8), 8);
  v_client := case when coalesce(r.free_shipping, false) and coalesce(p_subtotal, 0) >= coalesce(r.free_shipping_min, 0) then 0
                   else round(v_total * coalesce(public.setting_num('courier_client_share', 50), 50) / 100, 2) end;
  return jsonb_build_object('enabled', true, 'client', v_client, 'total', v_total);
end $$;
grant execute on function public.courier_fee_quote(uuid, numeric) to anon, authenticated;

-- Roda DEPOIS do recálculo, do frete grátis e da 1ª compra (nome "zzzz").
create or replace function public.orders_apply_delivery_fee()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_total numeric; v_client numeric;
begin
  new.delivery_fee := 0; new.courier_fee_total := 0;
  select courier_delivery, mp_oauth_connected into r from public.restaurants where id = new.restaurant_id;
  if not coalesce(r.courier_delivery, false) or not coalesce(r.mp_oauth_connected, false) then return new; end if;
  v_total := coalesce(public.setting_num('courier_fee_total', 8), 8);
  v_client := case when coalesce(new.free_shipping, false) then 0
                   else round(v_total * coalesce(public.setting_num('courier_client_share', 50), 50) / 100, 2) end;
  new.courier_fee_total := v_total;
  new.delivery_fee := v_client;
  new.total := new.total + v_client;
  return new;
end $$;
drop trigger if exists zzzz_orders_delivery_fee on public.orders;
create trigger zzzz_orders_delivery_fee before insert on public.orders
  for each row execute function public.orders_apply_delivery_fee();

-- 3) Entregadores --------------------------------------------------------
create table if not exists public.couriers (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  name         text not null check (char_length(name) between 3 and 80),
  phone        text not null check (char_length(phone) between 8 and 20),
  cpf          text not null check (char_length(cpf) between 11 and 14),
  city         text not null,
  state        text not null,
  vehicle      text not null check (vehicle in ('moto', 'bike', 'carro')),
  plate        text,
  pix_key      text not null check (char_length(pix_key) between 3 and 100),
  cnh_photo    text,
  selfie_photo text,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'blocked')),
  reject_reason text,
  online       boolean not null default false,
  lat          double precision,
  lng          double precision,
  location_at  timestamptz,
  created_at   timestamptz not null default now(),
  approved_at  timestamptz
);
alter table public.couriers enable row level security;

drop policy if exists couriers_select on public.couriers;
create policy couriers_select on public.couriers for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists couriers_insert on public.couriers;
create policy couriers_insert on public.couriers for insert with check (user_id = auth.uid());
drop policy if exists couriers_update on public.couriers;
create policy couriers_update on public.couriers for update using (user_id = auth.uid() or public.is_admin());

-- Só o admin muda a situação. Ao reenviar depois de recusado, volta para análise.
create or replace function public.couriers_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.reject_reason := null; new.online := false; new.approved_at := null;
    return new;
  end if;
  if old.status = 'rejected' and (new.cnh_photo is distinct from old.cnh_photo or new.selfie_photo is distinct from old.selfie_photo
      or new.name is distinct from old.name or new.cpf is distinct from old.cpf) then
    new.status := 'pending'; new.reject_reason := null;
  else
    new.status := old.status; new.reject_reason := old.reject_reason;
  end if;
  new.approved_at := old.approved_at;
  if new.status <> 'approved' then new.online := false; end if;
  return new;
end $$;
drop trigger if exists trg_couriers_guard on public.couriers;
create trigger trg_couriers_guard before insert or update on public.couriers
  for each row execute function public.couriers_guard();

-- Admin avisado de novo cadastro.
create or replace function public.couriers_notify_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system', 'Novo entregador para aprovar 🛵', new.name || ' · ' || new.city || '/' || new.state,
      jsonb_build_object('kind', 'courier_signup', 'url', '/admin')
    from public.profiles p where p.role = 'admin';
  end if;
  return new;
end $$;
drop trigger if exists trg_couriers_notify_admin on public.couriers;
create trigger trg_couriers_notify_admin after insert or update of status on public.couriers
  for each row execute function public.couriers_notify_admin();

create or replace function public.admin_decide_courier(p_user uuid, p_approve boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só o admin'; end if;
  update public.couriers set
    status = case when p_approve then 'approved' else 'rejected' end,
    reject_reason = case when p_approve then null else nullif(trim(p_reason), '') end,
    approved_at = case when p_approve then now() else approved_at end,
    online = case when p_approve then online else false end
  where user_id = p_user;
  insert into public.notifications (user_id, type, title, body, data) values (p_user, 'system',
    case when p_approve then 'Cadastro aprovado! 🎉' else 'Cadastro de entregador não aprovado' end,
    case when p_approve then 'Fique disponível no app para receber corridas.' else coalesce(nullif(trim(p_reason), ''), 'Confira seus dados e envie de novo.') end,
    jsonb_build_object('url', '/entregador'));
end $$;
grant execute on function public.admin_decide_courier(uuid, boolean, text) to authenticated;

create or replace function public.admin_block_courier(p_user uuid, p_block boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só o admin'; end if;
  update public.couriers set status = case when p_block then 'blocked' else 'approved' end, online = false where user_id = p_user;
end $$;
grant execute on function public.admin_block_courier(uuid, boolean) to authenticated;

-- Fotos de documentos: pasta privada (só o próprio entregador e o admin veem).
insert into storage.buckets (id, name, public) values ('entregadores', 'entregadores', false)
on conflict (id) do nothing;
drop policy if exists entregadores_insert on storage.objects;
create policy entregadores_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'entregadores' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists entregadores_select on storage.objects;
create policy entregadores_select on storage.objects for select to authenticated
  using (bucket_id = 'entregadores' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- (a leitura das fotos de retirada/entrega pela loja e pelo cliente fica no fim, depois da tabela de corridas)

-- 4) Corridas ------------------------------------------------------------
create table if not exists public.deliveries (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null unique references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  courier_id    uuid references public.couriers(user_id),
  status        text not null default 'searching' check (status in ('searching', 'accepted', 'picked_up', 'delivered', 'cancelled')),
  fee_courier   numeric(10,2) not null default 0,
  pickup_photo  text,
  dropoff_photo text,
  courier_lat   double precision,
  courier_lng   double precision,
  courier_at    timestamptz,
  notified      int not null default 0,
  requested_at  timestamptz not null default now(),
  accepted_at   timestamptz,
  picked_at     timestamptz,
  delivered_at  timestamptz,
  cancelled_at  timestamptz
);
create index if not exists deliveries_status_idx on public.deliveries(status);
create index if not exists deliveries_courier_idx on public.deliveries(courier_id);
alter table public.deliveries enable row level security;
-- Leitura: loja, cliente do pedido, entregador da corrida e admin. Escrita só pelas funções abaixo.
drop policy if exists deliveries_select on public.deliveries;
create policy deliveries_select on public.deliveries for select using (
  courier_id = auth.uid() or public.is_admin()
  or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
  or exists (select 1 from public.orders o where o.id = order_id and o.client_id = auth.uid()));
revoke insert, update, delete on public.deliveries from anon, authenticated;

-- Saldo do entregador (o admin paga por Pix e marca como pago).
create table if not exists public.courier_earnings (
  id          uuid primary key default gen_random_uuid(),
  courier_id  uuid not null references public.couriers(user_id) on delete cascade,
  delivery_id uuid not null unique references public.deliveries(id) on delete cascade,
  amount      numeric(10,2) not null,
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
alter table public.courier_earnings enable row level security;
drop policy if exists courier_earnings_select on public.courier_earnings;
create policy courier_earnings_select on public.courier_earnings for select using (courier_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.courier_earnings from anon, authenticated;

-- Entregador disponível = aprovado, ligado, localização recente e sem corrida em andamento.
create or replace function public.courier_is_free(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.deliveries d where d.courier_id = p_user and d.status in ('accepted', 'picked_up'));
$$;

-- Loja pede entregador.
create or replace function public.store_request_courier(p_order uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o record; r record; d_id uuid; v_n int := 0; v_radius numeric := coalesce(public.setting_num('courier_radius_km', 5), 5);
begin
  select * into o from public.orders where id = p_order;
  if not found then raise exception 'Pedido não encontrado'; end if;
  select * into r from public.restaurants where id = o.restaurant_id;
  if r.owner_id is distinct from auth.uid() then raise exception 'Sem permissão'; end if;
  if o.status not in ('preparing', 'ready') then raise exception 'Aceite o pedido antes de pedir entregador'; end if;
  if r.lat is null or r.lng is null then raise exception 'Marque a localização da loja (Entregadores Pá Pum) antes de pedir entregador'; end if;
  if exists (select 1 from public.deliveries where order_id = p_order and status <> 'cancelled') then
    raise exception 'Este pedido já tem entregador ou está procurando um';
  end if;

  insert into public.deliveries (order_id, restaurant_id, fee_courier)
  values (p_order, o.restaurant_id, coalesce(public.setting_num('courier_fee_courier', 7), 7))
  on conflict (order_id) do update set status = 'searching', courier_id = null, requested_at = now(),
    accepted_at = null, picked_at = null, cancelled_at = null, pickup_photo = null, dropoff_photo = null,
    courier_lat = null, courier_lng = null, courier_at = null,
    fee_courier = excluded.fee_courier
  returning id into d_id;

  insert into public.notifications (user_id, type, title, body, data)
  select c.user_id, 'system', 'Nova corrida 🛵 R$ ' || replace(to_char(coalesce(public.setting_num('courier_fee_courier', 7), 7), 'FM999990.00'), '.', ','),
    r.name || ' · ' || replace(to_char(public.km_between(c.lat, c.lng, r.lat, r.lng), 'FM990.0'), '.', ',') || ' km de você. Toque para aceitar.',
    jsonb_build_object('kind', 'courier_offer', 'delivery_id', d_id, 'url', '/entregador')
  from public.couriers c
  where c.status = 'approved' and c.online and c.lat is not null and c.location_at > now() - interval '20 minutes'
    and public.km_between(c.lat, c.lng, r.lat, r.lng) <= v_radius
    and public.courier_is_free(c.user_id);
  get diagnostics v_n = row_count;
  update public.deliveries set notified = v_n where id = d_id;
  return jsonb_build_object('delivery_id', d_id, 'notified', v_n);
end $$;
grant execute on function public.store_request_courier(uuid) to authenticated;

-- Loja cancela (antes da retirada).
create or replace function public.store_cancel_courier(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select d.* into d from public.deliveries d join public.restaurants r on r.id = d.restaurant_id
  where d.order_id = p_order and r.owner_id = auth.uid();
  if not found then raise exception 'Corrida não encontrada'; end if;
  if d.status not in ('searching', 'accepted') then raise exception 'O entregador já retirou o pedido'; end if;
  update public.deliveries set status = 'cancelled', cancelled_at = now() where id = d.id;
  if d.courier_id is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (d.courier_id, 'system', 'Corrida cancelada pela loja', 'Você já pode aceitar outras corridas.', jsonb_build_object('url', '/entregador'));
  end if;
end $$;
grant execute on function public.store_cancel_courier(uuid) to authenticated;

-- Entregador: envia a localização (a cada ~15 s com o app aberto).
create or replace function public.courier_ping(p_lat double precision, p_lng double precision, p_online boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.couriers set lat = p_lat, lng = p_lng, location_at = now(),
    online = case when p_online is null then online else (p_online and status = 'approved') end
  where user_id = auth.uid();
  update public.deliveries set courier_lat = p_lat, courier_lng = p_lng, courier_at = now()
  where courier_id = auth.uid() and status in ('accepted', 'picked_up');
end $$;
grant execute on function public.courier_ping(double precision, double precision, boolean) to authenticated;

-- Entregador: corridas abertas perto dele (sem dados do cliente até aceitar).
create or replace function public.courier_offers()
returns table (delivery_id uuid, store_name text, store_address text, distance_km double precision, fee numeric, items int, requested_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare c record; v_radius numeric := coalesce(public.setting_num('courier_radius_km', 5), 5);
begin
  select * into c from public.couriers where user_id = auth.uid();
  if not found or c.status <> 'approved' or not c.online or c.lat is null then return; end if;
  return query
    select d.id, r.name, coalesce(r.address, '') || coalesce(' · ' || r.neighborhood, ''),
      public.km_between(c.lat, c.lng, r.lat, r.lng), d.fee_courier,
      (select coalesce(sum((e->>'quantity')::int), 0)::int from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) e),
      d.requested_at
    from public.deliveries d
    join public.restaurants r on r.id = d.restaurant_id
    join public.orders o on o.id = d.order_id
    where d.status = 'searching' and o.status in ('preparing', 'ready')
      and public.km_between(c.lat, c.lng, r.lat, r.lng) <= v_radius
    order by d.requested_at;
end $$;
grant execute on function public.courier_offers() to authenticated;

-- Entregador aceita: o primeiro leva (a linha só muda se ainda estiver "procurando").
create or replace function public.courier_accept(p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c record; d record;
begin
  select * into c from public.couriers where user_id = auth.uid();
  if not found or c.status <> 'approved' then raise exception 'Cadastro ainda não aprovado'; end if;
  if not public.courier_is_free(auth.uid()) then raise exception 'Termine a corrida atual antes de aceitar outra'; end if;
  update public.deliveries set courier_id = auth.uid(), status = 'accepted', accepted_at = now(),
    courier_lat = c.lat, courier_lng = c.lng, courier_at = c.location_at
  where id = p_delivery and status = 'searching' and courier_id is null
  returning * into d;
  if not found then raise exception 'Outro entregador já aceitou esta corrida'; end if;
  insert into public.notifications (user_id, type, title, body, data)
  select r.owner_id, 'system', 'Entregador a caminho 🛵', c.name || ' aceitou a corrida do pedido #' || o.order_number || '.',
    jsonb_build_object('order_id', o.id, 'url', '/meu-restaurante')
  from public.restaurants r join public.orders o on o.id = d.order_id where r.id = d.restaurant_id;
end $$;
grant execute on function public.courier_accept(uuid) to authenticated;

-- Entregador: corrida em andamento com tudo que ele precisa.
create or replace function public.courier_current()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', d.id, 'status', d.status, 'fee', d.fee_courier, 'accepted_at', d.accepted_at, 'picked_at', d.picked_at,
    'order_number', o.order_number, 'items', o.items, 'notes', o.notes,
    'client_name', o.client_name, 'client_phone', p.phone, 'delivery_address', o.delivery_address,
    'store_name', r.name, 'store_address', coalesce(r.address, '') || coalesce(' · ' || r.neighborhood, ''),
    'store_phone', r.phone, 'store_lat', r.lat, 'store_lng', r.lng, 'city', r.city, 'state', r.state)
  from public.deliveries d
  join public.orders o on o.id = d.order_id
  join public.restaurants r on r.id = d.restaurant_id
  left join public.profiles p on p.id = o.client_id
  where d.courier_id = auth.uid() and d.status in ('accepted', 'picked_up')
  order by d.accepted_at desc limit 1;
$$;
grant execute on function public.courier_current() to authenticated;

-- Nome (primeiro nome), veículo e placa do entregador, para a loja e o cliente do pedido.
create or replace function public.delivery_courier_info(p_delivery uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', split_part(c.name, ' ', 1), 'vehicle', c.vehicle, 'plate', c.plate)
  from public.deliveries d join public.couriers c on c.user_id = d.courier_id
  join public.orders o on o.id = d.order_id join public.restaurants r on r.id = d.restaurant_id
  where d.id = p_delivery and (o.client_id = auth.uid() or r.owner_id = auth.uid() or public.is_admin());
$$;
grant execute on function public.delivery_courier_info(uuid) to authenticated;

-- Retirada (com foto): o pedido passa para "Saiu para entrega".
create or replace function public.courier_pickup(p_delivery uuid, p_photo text)
returns void language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if coalesce(trim(p_photo), '') = '' then raise exception 'Tire a foto do pedido na retirada'; end if;
  if p_photo not like auth.uid()::text || '/entregas/%' then raise exception 'Foto inválida'; end if;
  update public.deliveries set status = 'picked_up', picked_at = now(), pickup_photo = p_photo
  where id = p_delivery and courier_id = auth.uid() and status = 'accepted' returning * into d;
  if not found then raise exception 'Corrida não encontrada'; end if;
  update public.orders set status = 'ready' where id = d.order_id and status in ('preparing', 'ready');
end $$;
grant execute on function public.courier_pickup(uuid, text) to authenticated;

-- Entrega (com foto): pedido entregue e valor vai para o saldo do entregador.
create or replace function public.courier_deliver(p_delivery uuid, p_photo text)
returns void language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if coalesce(trim(p_photo), '') = '' then raise exception 'Tire a foto na entrega'; end if;
  if p_photo not like auth.uid()::text || '/entregas/%' then raise exception 'Foto inválida'; end if;
  update public.deliveries set status = 'delivered', delivered_at = now(), dropoff_photo = p_photo
  where id = p_delivery and courier_id = auth.uid() and status = 'picked_up' returning * into d;
  if not found then raise exception 'Corrida não encontrada'; end if;
  insert into public.courier_earnings (courier_id, delivery_id, amount) values (auth.uid(), d.id, d.fee_courier)
  on conflict (delivery_id) do nothing;
  update public.orders set status = 'delivered' where id = d.order_id and status <> 'delivered';
end $$;
grant execute on function public.courier_deliver(uuid, text) to authenticated;

-- Acertos com a loja quando o pedido é entregue:
--  • a loja aderiu (taxa no pedido) mas ela mesma entregou → recebe a taxa como crédito;
--  • não aderiu mas usou entregador → a taxa inteira entra como cobrança na mensalidade.
create or replace function public.orders_courier_settlement()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_used boolean; v_fee numeric;
begin
  if new.status <> 'delivered' or old.status = 'delivered' then return new; end if;
  v_used := exists (select 1 from public.deliveries d where d.order_id = new.id and d.status = 'delivered');
  if new.courier_fee_total > 0 and not v_used then
    insert into public.store_charges (restaurant_id, amount, reason)
    values (new.restaurant_id, -new.courier_fee_total, 'Crédito entrega própria · pedido #' || new.order_number);
  elsif new.courier_fee_total = 0 and v_used then
    v_fee := coalesce(public.setting_num('courier_fee_total', 8), 8);
    insert into public.store_charges (restaurant_id, amount, reason)
    values (new.restaurant_id, v_fee, 'Entregador Pá Pum · pedido #' || new.order_number);
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_courier_settlement on public.orders;
create trigger trg_orders_courier_settlement after update of status on public.orders
  for each row execute function public.orders_courier_settlement();

-- Pedido cancelado: a corrida em aberto é cancelada e o entregador avisado.
create or replace function public.orders_cancel_delivery()
returns trigger language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    for d in update public.deliveries set status = 'cancelled', cancelled_at = now()
             where order_id = new.id and status in ('searching', 'accepted', 'picked_up') returning * loop
      if d.courier_id is not null then
        insert into public.notifications (user_id, type, title, body, data)
        values (d.courier_id, 'system', 'Pedido cancelado', 'A corrida do pedido #' || new.order_number || ' foi cancelada.', jsonb_build_object('url', '/entregador'));
      end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_cancel_delivery on public.orders;
create trigger trg_orders_cancel_delivery after update of status on public.orders
  for each row execute function public.orders_cancel_delivery();

-- 5) Admin: saldos e repasses -------------------------------------------
create or replace function public.admin_courier_balances()
returns table (courier_id uuid, name text, phone text, pix_key text, city text, deliveries bigint, to_pay numeric, paid_total numeric)
language sql stable security definer set search_path = public as $$
  select c.user_id, c.name, c.phone, c.pix_key, c.city || '/' || c.state,
    count(e.id), coalesce(sum(e.amount) filter (where e.paid_at is null), 0), coalesce(sum(e.amount) filter (where e.paid_at is not null), 0)
  from public.couriers c left join public.courier_earnings e on e.courier_id = c.user_id
  where public.is_admin() and c.status in ('approved', 'blocked')
  group by c.user_id order by 7 desc, c.name;
$$;
grant execute on function public.admin_courier_balances() to authenticated;

create or replace function public.admin_pay_courier(p_courier uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if not public.is_admin() then raise exception 'Só o admin'; end if;
  with u as (update public.courier_earnings set paid_at = now() where courier_id = p_courier and paid_at is null returning amount)
  select coalesce(sum(amount), 0) into v from u;
  if v > 0 then
    insert into public.notifications (user_id, type, title, body, data)
    values (p_courier, 'system', 'Repasse enviado 💸', 'R$ ' || replace(to_char(v, 'FM999990.00'), '.', ',') || ' pagos na sua chave Pix.', jsonb_build_object('url', '/entregador'));
  end if;
  return v;
end $$;
grant execute on function public.admin_pay_courier(uuid) to authenticated;

-- Fotos de retirada/entrega: quem vê a corrida (loja, cliente, entregador, admin) vê as fotos.
drop policy if exists entregadores_select on storage.objects;
create policy entregadores_select on storage.objects for select to authenticated
  using (bucket_id = 'entregadores' and (
    (storage.foldername(name))[1] = auth.uid()::text or public.is_admin()
    or exists (select 1 from public.deliveries d where d.pickup_photo = name or d.dropoff_photo = name)));

-- 6) Tempo real (cliente e loja acompanham a corrida) ----------------------
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'deliveries') then
    alter publication supabase_realtime add table public.deliveries;
  end if;
end $$;

notify pgrst, 'reload schema';
select (select count(*) from public.couriers) as entregadores, public.setting_num('courier_fee_total', 8) as taxa_total;
