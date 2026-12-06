-- LIMITE DE PROMOÇÕES DA LOJA — pode rodar de novo.
-- No máximo 3 promoções criadas por mês (mês de Recife) e cada uma dura até 2 dias.
-- O admin não tem limite. Excluir uma promoção não devolve a vaga do mês.
insert into public.app_settings (key, value) values ('promo_month_limit', '3'), ('promo_max_hours', '48')
on conflict (key) do nothing;

create table if not exists public.promotion_log (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.promotion_log enable row level security;

create or replace function public.promotions_enforce_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_limit int := greatest(coalesce(public.setting_num('promo_month_limit', 3), 3)::int, 0);
  v_hours int := greatest(coalesce(public.setting_num('promo_max_hours', 48), 48)::int, 1);
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Recife') at time zone 'America/Recife';
  v_n int;
begin
  if public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.starts_at := greatest(coalesce(new.starts_at, now()), now() - interval '5 minutes');
    select count(*) into v_n from public.promotion_log where restaurant_id = new.restaurant_id and created_at >= v_month;
    if v_n >= v_limit then
      raise exception 'Limite de % promoções por mês atingido. Você poderá criar outra no dia 1º do próximo mês.', v_limit;
    end if;
    insert into public.promotion_log (restaurant_id) values (new.restaurant_id);
  else
    new.starts_at := old.starts_at; -- não dá para "renovar" mudando o início
  end if;
  if new.ends_at is null or new.ends_at > new.starts_at + make_interval(hours => v_hours) then
    new.ends_at := new.starts_at + make_interval(hours => v_hours);
  end if;
  return new;
end $$;
drop trigger if exists trg_promotions_enforce_limits on public.promotions;
create trigger trg_promotions_enforce_limits before insert or update on public.promotions
  for each row execute function public.promotions_enforce_limits();

-- Promoções já ativas sem data de fim passam a terminar em 2 dias a partir de agora.
update public.promotions set ends_at = now() + interval '48 hours'
where (ends_at is null or ends_at > now() + interval '48 hours') and is_active;

notify pgrst, 'reload schema';
select count(*) as promocoes_ativas from public.promotions where is_active and (ends_at is null or ends_at > now());
