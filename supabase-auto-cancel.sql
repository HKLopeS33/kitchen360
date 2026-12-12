-- =====================================================================
-- CANCELAMENTO AUTOMÁTICO — rode inteiro no SQL Editor (pode rodar de novo)
--
-- Pedido pago que a loja não aceitar em 5 minutos:
--   • é cancelado e o pagamento é estornado ao cliente (função auto-cancel);
--   • a loja passa para "Fechada";
--   • a loja recebe uma taxa de R$ 1,00 (somada à próxima mensalidade);
--   • o admin recebe um alerta.
-- Tempo e taxa ficam em app_settings (auto_cancel_minutes, auto_cancel_fee).
--
-- ANTES: crie a Edge Function "auto-cancel" (código em
-- supabase/functions/auto-cancel/index.ts) com "Verify JWT" DESLIGADO.
-- =====================================================================

-- 1) Quando o pedido ficou "aguardando aceite" -------------------------------
alter table public.orders add column if not exists pending_since      timestamptz;
alter table public.orders add column if not exists auto_cancelled_at  timestamptz;
alter table public.orders add column if not exists cancel_reason      text;
alter table public.orders add column if not exists refund_status      text;

create or replace function public.orders_set_pending_since()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    new.pending_since := now();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_pending_since on public.orders;
create trigger trg_orders_pending_since before insert or update of status on public.orders
  for each row execute function public.orders_set_pending_since();

update public.orders set pending_since = created_at where status = 'pending' and pending_since is null;
create index if not exists orders_pending_since on public.orders (pending_since) where status = 'pending';


-- 2) Configurações ------------------------------------------------------------
insert into public.app_settings (key, value, updated_at) values ('auto_cancel_minutes', '5', now())
  on conflict (key) do nothing;
insert into public.app_settings (key, value, updated_at) values ('auto_cancel_fee', '1.00', now())
  on conflict (key) do nothing;

-- Valores públicos (o painel da loja mostra o tempo e a taxa).
-- Corrige também a Public Key do cartão, que precisa ser pública.
drop policy if exists "app_settings_select_all" on public.app_settings;
create policy "app_settings_select_all" on public.app_settings
  for select using (
    key in ('monthly_fee', 'commission_percent', 'admin_mp_public_key', 'auto_cancel_minutes', 'auto_cancel_fee')
    or public.is_admin()
  );


-- 3) Taxas da loja (cobradas junto com a próxima mensalidade) -----------------
create table if not exists public.store_charges (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants(id) on delete cascade,
  order_id        uuid unique references public.orders(id) on delete set null,
  amount          numeric(10,2) not null check (amount >= 0),
  reason          text not null,
  status          text not null default 'pending' check (status in ('pending', 'paid', 'waived')),
  paid_payment_id text,
  created_at      timestamptz not null default now(),
  paid_at         timestamptz
);
create index if not exists store_charges_restaurant_pending on public.store_charges (restaurant_id) where status = 'pending';

alter table public.store_charges enable row level security;
drop policy if exists "store_charges_select" on public.store_charges;
create policy "store_charges_select" on public.store_charges for select using (
  public.is_admin() or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = auth.uid())
);
drop policy if exists "store_charges_admin_update" on public.store_charges;
create policy "store_charges_admin_update" on public.store_charges for update using (public.is_admin()) with check (public.is_admin());
grant select, update on public.store_charges to authenticated;

-- Marca como pagas as taxas mais antigas que couberem no valor pago a mais
-- na mensalidade. Chamada pelas funções de pagamento (service role).
create or replace function public.settle_store_charges(p_restaurant uuid, p_amount numeric, p_payment text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_left numeric := coalesce(p_amount, 0);
  v_settled numeric := 0;
begin
  for c in select id, amount from public.store_charges
           where restaurant_id = p_restaurant and status = 'pending' order by created_at loop
    exit when c.amount > v_left + 0.001;
    update public.store_charges set status = 'paid', paid_payment_id = p_payment, paid_at = now() where id = c.id;
    v_left := v_left - c.amount;
    v_settled := v_settled + c.amount;
  end loop;
  return v_settled;
end;
$$;
revoke all on function public.settle_store_charges(uuid, numeric, text) from public, anon, authenticated;


-- 4) Verificação a cada minuto (pg_cron + pg_net) ------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Senha interna para a função auto-cancel aceitar só chamadas do agendador.
insert into public.platform_secrets (key, value)
values ('cron_secret', md5(random()::text || clock_timestamp()::text) || md5(random()::text || clock_timestamp()::text))
on conflict (key) do nothing;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'auto-cancel-orders') then
    perform cron.unschedule('auto-cancel-orders');
  end if;
end $$;

-- Só chama a função quando existe pedido parado há tempo suficiente.
select cron.schedule(
  'auto-cancel-orders',
  '* * * * *',
  $cron$
  select net.http_post(
    url     := 'https://lafrpypxfioqvtvilqbp.supabase.co/functions/v1/auto-cancel',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.platform_secrets where key = 'cron_secret')
    ),
    body    := '{}'::jsonb
  )
  where exists (
    select 1 from public.orders
    where (status = 'cancelled' and refund_status = 'queued')
       or (status = 'pending'
      and coalesce(pending_since, created_at) < now() - make_interval(mins => coalesce(
        (select nullif(value, '')::int from public.app_settings where key = 'auto_cancel_minutes'), 5)))
  );
  $cron$
);

notify pgrst, 'reload schema';
