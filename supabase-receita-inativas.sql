-- =====================================================================
-- PAINEL DE RECEITA + LOJAS VENCENDO + LOJAS INATIVAS (admin) — pode rodar de novo.
-- Rode DEPOIS de supabase-auto-cancel.sql e supabase-chatbot-suporte.sql.
--
-- 1) subscription_payments: histórico de mensalidades pagas (antes não existia).
--    Cada renovação vira uma linha. As já pagas entram uma vez (estimativa pelo vencimento).
-- 2) admin_revenue(): por mês — mensalidades, chatbot, taxas, créditos dados (cupons/1ª compra).
-- 3) admin_due_stores(): lojas vencendo em até 7 dias ou vencidas.
-- 4) admin_inactive_stores(): lojas sem pedido há 7+ dias.
--    Todo dia às 10h (Recife) você recebe um aviso das que acabaram de ficar inativas.
-- =====================================================================

create table if not exists public.subscription_payments (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  payment_id    text unique,
  amount        numeric(10,2) not null,
  paid_at       timestamptz not null default now(),
  estimated     boolean not null default false
);
alter table public.subscription_payments enable row level security;
drop policy if exists "subscription_payments_admin" on public.subscription_payments;
create policy "subscription_payments_admin" on public.subscription_payments for select using (public.is_admin());
grant select on public.subscription_payments to authenticated;

create or replace function public.record_subscription_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.last_subscription_payment_id is not null
     and new.last_subscription_payment_id is distinct from old.last_subscription_payment_id then
    insert into public.subscription_payments (restaurant_id, payment_id, amount)
    values (new.id, new.last_subscription_payment_id::text, coalesce(public.setting_num('monthly_fee', 49.9), 49.9))
    on conflict (payment_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_record_subscription_payment on public.restaurants;
create trigger trg_record_subscription_payment after update of last_subscription_payment_id on public.restaurants
  for each row execute function public.record_subscription_payment();

-- Mensalidades já pagas antes deste arquivo (uma por loja, data estimada).
insert into public.subscription_payments (restaurant_id, payment_id, amount, paid_at, estimated)
select r.id, r.last_subscription_payment_id::text, coalesce(public.setting_num('monthly_fee', 49.9), 49.9),
       coalesce(r.subscription_active_until - interval '30 days', now()), true
from public.restaurants r
where r.last_subscription_payment_id is not null
on conflict (payment_id) do nothing;

-- Receita por mês (últimos N meses).
create or replace function public.admin_revenue(p_months int default 6)
returns table (month date, mensalidades numeric, qtd_mensalidades int, chatbot numeric, taxas numeric, creditos numeric, total numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só o admin.'; end if;
  return query
  with months as (
    select (date_trunc('month', now() at time zone 'America/Recife') - make_interval(months => g))::date as m
    from generate_series(0, greatest(p_months, 1) - 1) g
  ),
  subs as (
    select date_trunc('month', paid_at at time zone 'America/Recife')::date m, sum(amount) v, count(*)::int n
    from public.subscription_payments group by 1
  ),
  ch as (
    select date_trunc('month', coalesce(paid_at, created_at) at time zone 'America/Recife')::date m,
           sum(amount) filter (where amount > 0 and reason like 'Chatbot%') chat,
           sum(amount) filter (where amount > 0 and reason not like 'Chatbot%') tax,
           sum(amount) filter (where amount < 0) cred
    from public.store_charges where status = 'paid' group by 1
  )
  select mo.m, coalesce(s.v, 0), coalesce(s.n, 0), coalesce(c.chat, 0), coalesce(c.tax, 0), coalesce(c.cred, 0),
         coalesce(s.v, 0) + coalesce(c.chat, 0) + coalesce(c.tax, 0) + coalesce(c.cred, 0)
  from months mo left join subs s on s.m = mo.m left join ch c on c.m = mo.m
  order by mo.m desc;
end $$;
grant execute on function public.admin_revenue(int) to authenticated;

-- Lojas vencendo (até 7 dias) ou vencidas.
create or replace function public.admin_due_stores()
returns table (id uuid, name text, city text, phone text, whatsapp text, status text, due_at timestamptz, days_left int, chatbot boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só o admin.'; end if;
  return query
  select r.id, r.name, r.city, r.phone, r.whatsapp, r.subscription_status,
         d.due, (d.due::date - (now() at time zone 'America/Recife')::date)::int, r.chatbot_status = 'active'
  from public.restaurants r
  cross join lateral (select case when r.subscription_status = 'trial' then r.trial_ends_at else r.subscription_active_until end as due) d
  where coalesce(r.hidden_by_admin, false) = false and r.subscription_status <> 'suspended'
    and d.due is not null and d.due < now() + interval '7 days'
  order by d.due;
end $$;
grant execute on function public.admin_due_stores() to authenticated;

-- Lojas sem pedido há N+ dias.
create or replace function public.admin_inactive_stores(p_days int default 7)
returns table (id uuid, name text, city text, phone text, whatsapp text, last_order_at timestamptz, days_idle int, orders_30d int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só o admin.'; end if;
  return query
  select r.id, r.name, r.city, r.phone, r.whatsapp, lo.last_at,
         extract(day from now() - coalesce(lo.last_at, r.created_at))::int,
         (select count(*)::int from public.orders o where o.restaurant_id = r.id and o.status <> 'awaiting_payment'
            and o.created_at > now() - interval '30 days')
  from public.restaurants r
  left join lateral (select max(o.created_at) last_at from public.orders o
                     where o.restaurant_id = r.id and o.status <> 'awaiting_payment') lo on true
  where coalesce(r.hidden_by_admin, false) = false and r.subscription_status <> 'suspended'
    and coalesce(lo.last_at, r.created_at) < now() - make_interval(days => greatest(p_days, 1))
  order by coalesce(lo.last_at, r.created_at);
end $$;
grant execute on function public.admin_inactive_stores(int) to authenticated;

-- Aviso diário ao admin: lojas que completaram 7 dias sem pedido (uma vez por loja a cada 7 dias).
create or replace function public.notify_inactive_stores()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0;
begin
  for r in
    select x.id, x.name, coalesce(lo.last_at, x.created_at) last_at
    from public.restaurants x
    left join lateral (select max(o.created_at) last_at from public.orders o
                       where o.restaurant_id = x.id and o.status <> 'awaiting_payment') lo on true
    where coalesce(x.hidden_by_admin, false) = false and x.subscription_status <> 'suspended'
      and coalesce(lo.last_at, x.created_at) < now() - interval '7 days'
      and not exists (select 1 from public.notifications n where n.data->>'kind' = 'inactive_store'
                        and n.data->>'restaurant_id' = x.id::text and n.created_at > now() - interval '7 days')
  loop
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system', '😴 Loja parada: ' || r.name,
           'Sem pedidos há ' || extract(day from now() - r.last_at)::int || ' dias. Vale chamar e ajudar (promoção, divulgação, cardápio).',
           jsonb_build_object('kind', 'inactive_store', 'restaurant_id', r.id, 'url', '/admin?aba=receita')
    from public.profiles p where p.role = 'admin';
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.notify_inactive_stores() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'inactive-stores') then perform cron.unschedule('inactive-stores'); end if;
end $$;
-- 13:00 UTC = 10:00 em Recife
select cron.schedule('inactive-stores', '0 13 * * *', $cron$ select public.notify_inactive_stores(); $cron$);

notify pgrst, 'reload schema';
select (select count(*) from public.subscription_payments) as mensalidades_registradas;
