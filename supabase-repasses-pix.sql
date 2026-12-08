-- =====================================================================
-- REPASSES AUTOMÁTICOS POR PIX (Mercado Pago Payouts) — rode no SQL Editor
-- (pode rodar de novo). Rode DEPOIS de supabase-entregadores.sql.
--
-- O admin clica "Pagar por Pix" e o Pá Pum envia o Pix da conta Mercado Pago
-- do Pá Pum direto para a chave do entregador. Enquanto o Pix está sendo
-- processado, as corridas ficam "reservadas" (não são pagas duas vezes).
-- Só marca como pago e avisa o entregador quando o Mercado Pago confirma.
-- =====================================================================

-- 1) Tipo da chave Pix do entregador --------------------------------------
alter table public.couriers add column if not exists pix_key_type text;
alter table public.couriers drop constraint if exists couriers_pix_key_type_check;
alter table public.couriers add constraint couriers_pix_key_type_check
  check (pix_key_type is null or pix_key_type in ('cpf', 'cnpj', 'email', 'phone', 'random'));

-- Palpite para quem já cadastrou a chave (o entregador pode corrigir no Perfil).
update public.couriers set pix_key_type = case
    when pix_key like '%@%' then 'email'
    when pix_key ~* '^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$' then 'random'
    when pix_key ~ '^\+' then 'phone'
    when regexp_replace(pix_key, '\D', '', 'g') = regexp_replace(cpf, '\D', '', 'g') then 'cpf'
    when length(regexp_replace(pix_key, '\D', '', 'g')) = 14 then 'cnpj'
    -- 11 números sem o 9 depois do DDD não é celular: é CPF.
    when length(regexp_replace(pix_key, '\D', '', 'g')) = 11 and substr(regexp_replace(pix_key, '\D', '', 'g'), 3, 1) <> '9' then 'cpf'
    when length(regexp_replace(pix_key, '\D', '', 'g')) in (10, 11, 12, 13) then 'phone'
    else null end
 where pix_key_type is null;

-- 2) Repasses enviados ------------------------------------------------------
create table if not exists public.courier_payouts (
  id                 uuid primary key default gen_random_uuid(),
  courier_id         uuid not null references public.couriers(user_id) on delete cascade,
  amount             numeric(10,2) not null check (amount > 0),
  pix_key            text not null,
  pix_key_type       text not null,
  external_reference text not null unique,
  batch_reference    text,
  mp_payout_id       text,
  mp_transaction_id  text,
  status             text not null default 'sending',  -- sending | processing | paid | failed
  mp_status          text,
  mp_status_detail   text,
  error              text,
  test               boolean not null default true,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists courier_payouts_courier_idx on public.courier_payouts (courier_id, created_at desc);
create index if not exists courier_payouts_tx_idx on public.courier_payouts (mp_transaction_id);

alter table public.courier_payouts enable row level security;
drop policy if exists courier_payouts_select on public.courier_payouts;
create policy courier_payouts_select on public.courier_payouts for select
  using (courier_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.courier_payouts from anon, authenticated;

-- Corridas reservadas por um repasse em andamento.
alter table public.courier_earnings add column if not exists payout_id uuid references public.courier_payouts(id) on delete set null;
create index if not exists courier_earnings_payout_idx on public.courier_earnings (payout_id);

-- 3) Saldos (admin): "a repassar" não inclui o que já está sendo enviado ----
drop function if exists public.admin_courier_balances();
create or replace function public.admin_courier_balances()
returns table (courier_id uuid, name text, phone text, pix_key text, pix_key_type text, city text,
               deliveries bigint, to_pay numeric, sending numeric, paid_total numeric)
language sql stable security definer set search_path = public as $$
  select c.user_id, c.name, c.phone, c.pix_key, c.pix_key_type, c.city || '/' || c.state,
    count(e.id),
    coalesce(sum(e.amount) filter (where e.paid_at is null and e.payout_id is null), 0),
    coalesce(sum(e.amount) filter (where e.paid_at is null and e.payout_id is not null), 0),
    coalesce(sum(e.amount) filter (where e.paid_at is not null), 0)
  from public.couriers c left join public.courier_earnings e on e.courier_id = c.user_id
  where public.is_admin() and c.status in ('approved', 'blocked')
  group by c.user_id order by 8 desc, c.name;
$$;
grant execute on function public.admin_courier_balances() to authenticated;

-- Pagamento manual (Pix feito à mão): não mexe no que está sendo enviado.
create or replace function public.admin_pay_courier(p_courier uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare v numeric;
begin
  if not public.is_admin() then raise exception 'Só o admin'; end if;
  with u as (update public.courier_earnings set paid_at = now()
              where courier_id = p_courier and paid_at is null and payout_id is null returning amount)
  select coalesce(sum(amount), 0) into v from u;
  if v > 0 then
    insert into public.notifications (user_id, type, title, body, data)
    values (p_courier, 'system', 'Repasse enviado 💸', 'R$ ' || replace(to_char(v, 'FM999990.00'), '.', ',') || ' pagos na sua chave Pix.', jsonb_build_object('url', '/entregador'));
  end if;
  return v;
end $$;
grant execute on function public.admin_pay_courier(uuid) to authenticated;

-- Últimos repasses automáticos (admin).
create or replace function public.admin_courier_payouts(p_limit int default 30)
returns table (id uuid, courier_id uuid, name text, amount numeric, status text, mp_status text,
               mp_status_detail text, error text, test boolean, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.courier_id, c.name, p.amount, p.status, p.mp_status, p.mp_status_detail, p.error, p.test, p.created_at, p.updated_at
  from public.courier_payouts p join public.couriers c on c.user_id = p.courier_id
  where public.is_admin()
  order by p.created_at desc limit greatest(1, least(coalesce(p_limit, 30), 200));
$$;
grant execute on function public.admin_courier_payouts(int) to authenticated;

-- 4) Usadas só pelas funções do servidor (service role) ----------------------

-- Reserva as corridas não pagas e cria um repasse por entregador.
-- Pula quem não tem chave/tipo de Pix ou tem menos de R$ 1,00 (mínimo do Mercado Pago).
create or replace function public.payout_prepare(p_couriers uuid[], p_test boolean, p_admin uuid, p_batch text)
returns table (payout_id uuid, courier_id uuid, name text, amount numeric, pix_key text, pix_key_type text, external_reference text)
language plpgsql security definer set search_path = public as $$
declare c record; v_id uuid; v_amt numeric; v_ref text;
begin
  for c in
    select co.user_id, co.name, co.pix_key, co.pix_key_type
      from public.couriers co
     where co.status in ('approved', 'blocked')
       and coalesce(trim(co.pix_key), '') <> '' and co.pix_key_type is not null
       and (p_couriers is null or co.user_id = any(p_couriers))
       and (select coalesce(sum(e.amount), 0) from public.courier_earnings e
             where e.courier_id = co.user_id and e.paid_at is null and e.payout_id is null) >= 1
     for update of co
  loop
    v_id := gen_random_uuid();
    v_ref := 'pp-' || replace(v_id::text, '-', '');
    insert into public.courier_payouts (id, courier_id, amount, pix_key, pix_key_type, external_reference, batch_reference, test, created_by)
    values (v_id, c.user_id, 1, c.pix_key, c.pix_key_type, v_ref, p_batch, p_test, p_admin);
    with u as (update public.courier_earnings set payout_id = v_id
                where courier_earnings.courier_id = c.user_id and paid_at is null and courier_earnings.payout_id is null
                returning courier_earnings.amount)
    select coalesce(sum(u.amount), 0) into v_amt from u;
    update public.courier_payouts set amount = v_amt where id = v_id;
    payout_id := v_id; courier_id := c.user_id; name := c.name; amount := v_amt;
    pix_key := c.pix_key; pix_key_type := c.pix_key_type; external_reference := v_ref;
    return next;
  end loop;
end $$;

-- Atualiza um repasse com o que o Mercado Pago informou.
-- p_result: 'processing' | 'paid' | 'failed'
create or replace function public.payout_update(p_payout uuid, p_result text, p_mp_status text, p_mp_detail text,
                                                p_error text, p_mp_payout text, p_mp_tx text)
returns void language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select * into p from public.courier_payouts where id = p_payout for update;
  if not found then return; end if;
  update public.courier_payouts set
    mp_payout_id = coalesce(p_mp_payout, mp_payout_id),
    mp_transaction_id = coalesce(p_mp_tx, mp_transaction_id),
    mp_status = coalesce(p_mp_status, mp_status),
    mp_status_detail = coalesce(p_mp_detail, mp_status_detail),
    error = case when p_result = 'failed' then coalesce(p_error, error) else error end,
    status = case when status in ('paid', 'failed') then status else coalesce(p_result, status) end,
    updated_at = now()
  where id = p_payout;
  if p.status in ('paid', 'failed') then return; end if;  -- já finalizado
  if p_result = 'paid' then
    update public.courier_earnings set paid_at = now() where payout_id = p_payout and paid_at is null;
    insert into public.notifications (user_id, type, title, body, data)
    values (p.courier_id, 'system', 'Repasse enviado 💸', 'R$ ' || replace(to_char(p.amount, 'FM999990.00'), '.', ',') || ' pagos na sua chave Pix.', jsonb_build_object('url', '/entregador'));
  elsif p_result = 'failed' then
    -- Libera as corridas para um novo envio (ou pagamento manual).
    update public.courier_earnings set payout_id = null where payout_id = p_payout and paid_at is null;
  end if;
end $$;

revoke all on function public.payout_prepare(uuid[], boolean, uuid, text) from public, anon, authenticated;
revoke all on function public.payout_update(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.payout_prepare(uuid[], boolean, uuid, text) to service_role;
grant execute on function public.payout_update(uuid, text, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
select 'ok' as repasses_pix;
