-- =====================================================================
-- CHAT DO PEDIDO (cliente ↔ loja) — rode inteiro; pode rodar de novo.
--
-- Cada pedido tem uma conversa. Só participam o cliente do pedido, o dono da
-- loja e o admin. Mensagens chegam na hora (realtime) e geram aviso no sino e
-- no celular (push). O chat fica aberto enquanto o pedido está em andamento e
-- até 24 h depois de feito.
-- =====================================================================

create table if not exists public.order_messages (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  client_id     uuid references public.profiles(id) on delete set null,
  sender_id     uuid not null references public.profiles(id) on delete cascade,
  sender_role   text not null check (sender_role in ('client', 'restaurant', 'admin')),
  body          text not null check (char_length(body) between 1 and 1000),
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists order_messages_order_created on public.order_messages (order_id, created_at);
create index if not exists order_messages_restaurant_unread on public.order_messages (restaurant_id) where read_at is null;
create index if not exists order_messages_client_unread on public.order_messages (client_id) where read_at is null;

alter table public.order_messages enable row level security;

drop policy if exists "order_messages_select" on public.order_messages;
create policy "order_messages_select" on public.order_messages for select using (
  client_id = auth.uid()
  or public.is_admin()
  or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
);
drop policy if exists "order_messages_insert" on public.order_messages;
create policy "order_messages_insert" on public.order_messages for insert with check (sender_id = auth.uid());

grant select, insert on public.order_messages to authenticated;

-- Confere quem está escrevendo e se o chat está aberto; preenche os campos.
create or replace function public.order_messages_validate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o record;
  v_owner uuid;
begin
  select id, client_id, restaurant_id, status, created_at into o from public.orders where id = new.order_id;
  if o.id is null then raise exception 'Pedido não encontrado'; end if;
  select owner_id into v_owner from public.restaurants where id = o.restaurant_id;

  if auth.uid() = o.client_id then new.sender_role := 'client';
  elsif auth.uid() = v_owner then new.sender_role := 'restaurant';
  elsif public.is_admin() then new.sender_role := 'admin';
  else raise exception 'Você não participa deste pedido';
  end if;

  if o.status = 'awaiting_payment' then
    raise exception 'O chat abre quando o pagamento for confirmado';
  end if;
  if o.status in ('delivered', 'cancelled') and o.created_at < now() - interval '24 hours' then
    raise exception 'Este chat já foi encerrado';
  end if;

  new.sender_id := auth.uid();
  new.restaurant_id := o.restaurant_id;
  new.client_id := o.client_id;
  new.body := left(trim(new.body), 1000);
  new.read_at := null;
  new.created_at := now();
  if new.body = '' then raise exception 'Mensagem vazia'; end if;
  return new;
end;
$$;
drop trigger if exists trg_order_messages_validate on public.order_messages;
create trigger trg_order_messages_validate before insert on public.order_messages
  for each row execute function public.order_messages_validate();

-- Marca como lidas as mensagens do outro lado.
create or replace function public.mark_order_messages_read(p_order uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  o record;
  v_owner uuid;
begin
  select id, client_id, restaurant_id into o from public.orders where id = p_order;
  if o.id is null then return 0; end if;
  select owner_id into v_owner from public.restaurants where id = o.restaurant_id;
  if auth.uid() is distinct from o.client_id and auth.uid() is distinct from v_owner and not public.is_admin() then
    return 0;
  end if;
  update public.order_messages
     set read_at = now()
   where order_id = p_order and read_at is null and sender_id <> auth.uid()
     -- o admin só "lê" sem marcar para a loja/cliente
     and (auth.uid() = o.client_id or auth.uid() = v_owner);
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function public.mark_order_messages_read(uuid) to authenticated;

-- Aviso para o outro lado (no máximo 1 aviso a cada 3 min por pedido).
create or replace function public.order_messages_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o record;
  v_owner uuid;
  v_store text;
  v_to uuid[];
  v_title text;
  v_url text;
  u uuid;
begin
  select id, order_number, client_id, restaurant_id into o from public.orders where id = new.order_id;
  select owner_id, name into v_owner, v_store from public.restaurants where id = o.restaurant_id;

  if new.sender_role = 'client' then
    v_to := array[v_owner];
    v_title := 'Mensagem do cliente · pedido #' || o.order_number;
    v_url := '/meu-restaurante?chat=' || o.id;
  elsif new.sender_role = 'restaurant' then
    v_to := array[o.client_id];
    v_title := coalesce(v_store, 'A loja') || ' respondeu · pedido #' || o.order_number;
    v_url := '/pedido/' || o.id || '?chat=1';
  else
    v_to := array[o.client_id, v_owner];
    v_title := 'Equipe Pá Pum · pedido #' || o.order_number;
    v_url := null;
  end if;

  foreach u in array v_to loop
    continue when u is null or u = new.sender_id;
    if exists (
      select 1 from public.notifications n
      where n.user_id = u and not n.read
        and n.data->>'kind' = 'chat' and n.data->>'order_id' = o.id::text
        and n.created_at > now() - interval '3 minutes'
    ) then
      continue;
    end if;
    insert into public.notifications (user_id, type, title, body, data)
    values (
      u, 'system', v_title, left(new.body, 140),
      jsonb_build_object('kind', 'chat', 'order_id', o.id, 'restaurant_id', o.restaurant_id,
        'url', coalesce(v_url, case when u = v_owner then '/meu-restaurante?chat=' || o.id else '/pedido/' || o.id || '?chat=1' end))
    );
  end loop;
  return new;
end;
$$;
drop trigger if exists trg_order_messages_notify on public.order_messages;
create trigger trg_order_messages_notify after insert on public.order_messages
  for each row execute function public.order_messages_notify();

-- Tempo real.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_messages'
  ) then
    alter publication supabase_realtime add table public.order_messages;
  end if;
end $$;

notify pgrst, 'reload schema';
