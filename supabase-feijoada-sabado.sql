-- =====================================================================
-- ITENS POR DIA DA SEMANA + FEIJOADA DE SÁBADO (Maria marmitas e Alemão)
-- Pode rodar de novo.
--
-- menu_items.weekdays: dias em que o item aparece (0 = domingo … 6 = sábado).
-- Vazio (null) = todos os dias, como antes.
-- Todo dia à 00:00 (Recife) o banco liga/desliga só os itens com dia marcado.
--
-- Maria marmitas:
--   Feijoada (R$ 15,00) .... só no sábado
--   Marmita do dia ......... todos os dias, menos sábado
-- =====================================================================

alter table public.menu_items add column if not exists weekdays smallint[];
alter table public.menu_items drop constraint if exists menu_items_weekdays_check;
alter table public.menu_items add constraint menu_items_weekdays_check
  check (weekdays is null or (weekdays <@ array[0,1,2,3,4,5,6]::smallint[] and cardinality(weekdays) between 1 and 7));

-- Liga/desliga conforme o dia de hoje em Recife.
create or replace function public.apply_menu_weekdays()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dow smallint := extract(dow from (now() at time zone 'America/Recife'))::smallint;
  v_n   integer;
begin
  update public.menu_items
     set available = (v_dow = any(weekdays))
   where weekdays is not null
     and available is distinct from (v_dow = any(weekdays));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.apply_menu_weekdays() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'menu-weekdays') then
    perform cron.unschedule('menu-weekdays');
  end if;
end $$;
-- 03:00 UTC = 00:00 em Recife (e 03:05 de reforço, se a primeira falhar)
select cron.schedule('menu-weekdays', '0,5 3 * * *', $cron$ select public.apply_menu_weekdays(); $cron$);

-- ── Maria marmitas ──
do $$
declare
  v_loja uuid := 'fda58edd-a62f-4bb8-a90b-137ce752526b';
  v_ord  int;
begin
  if not exists (select 1 from public.restaurants where id = v_loja) then
    raise exception 'Loja "Maria marmitas e Alemão" não encontrada.';
  end if;

  select coalesce(max(sort_order), 0) + 10 into v_ord from public.menu_items where restaurant_id = v_loja;

  if not exists (select 1 from public.menu_items where restaurant_id = v_loja and name = 'Feijoada') then
    insert into public.menu_items (restaurant_id, name, description, price, category, available, sort_order, weekdays)
    values (v_loja, 'Feijoada', 'Só aos sábados.', 15.00, 'Marmitas', true, v_ord, array[6]::smallint[]);
  else
    update public.menu_items set price = 15.00, weekdays = array[6]::smallint[]
     where restaurant_id = v_loja and name = 'Feijoada';
  end if;

  update public.menu_items set weekdays = array[0,1,2,3,4,5]::smallint[]
   where restaurant_id = v_loja and name = 'Marmita do dia';
end $$;

-- Aplica já para hoje.
select public.apply_menu_weekdays() as itens_ajustados_hoje;

-- Conferência
select name, price, available as disponivel_hoje, weekdays as dias
from public.menu_items
where restaurant_id = 'fda58edd-a62f-4bb8-a90b-137ce752526b'
order by sort_order;
