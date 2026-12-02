-- =====================================================================
-- HORÁRIO DE FUNCIONAMENTO — rode inteiro no SQL Editor (pode rodar de novo)
--
-- A loja só recebe pedido com a chave "Aberto" ligada E dentro do horário
-- (aceita horário que passa da meia-noite, ex.: 18:00–00:00, 18:00–02:00).
-- O horário é o da cidade da loja (fuso pelo estado).
-- =====================================================================

-- Fuso do estado (a maior parte do Brasil é -03).
create or replace function public.state_timezone(p_state text)
returns text
language sql
immutable
as $$
  select case upper(coalesce(p_state, ''))
    when 'AM' then 'America/Manaus'
    when 'RR' then 'America/Boa_Vista'
    when 'RO' then 'America/Porto_Velho'
    when 'MT' then 'America/Cuiaba'
    when 'MS' then 'America/Campo_Grande'
    when 'AC' then 'America/Rio_Branco'
    else 'America/Recife'
  end;
$$;

-- A loja está aberta agora?
create or replace function public.restaurant_open_now(p_restaurant uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  v_now time;
  v_open time;
  v_close time;
begin
  select is_open_today, open_time, close_time, state into r from public.restaurants where id = p_restaurant;
  if not found or not coalesce(r.is_open_today, false) then return false; end if;
  if r.open_time is null or r.close_time is null then return true; end if;

  v_now   := (now() at time zone public.state_timezone(r.state))::time;
  v_open  := r.open_time::time;
  v_close := r.close_time::time;

  if v_open = v_close then return true; end if;                 -- 24 horas
  if v_close = time '00:00' then return v_now >= v_open; end if; -- fecha à meia-noite
  if v_close > v_open then return v_now >= v_open and v_now < v_close; end if;
  return v_now >= v_open or v_now < v_close;                     -- passa da meia-noite
end;
$$;
grant execute on function public.restaurant_open_now(uuid) to anon, authenticated;

-- Pedido novo só com a loja aberta.
create or replace function public.orders_store_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  if public.is_privileged() then return new; end if;
  if not public.restaurant_open_now(new.restaurant_id) then
    select open_time, close_time into r from public.restaurants where id = new.restaurant_id;
    raise exception 'Este estabelecimento está fechado agora. Horário de funcionamento: % às %.',
      to_char(r.open_time::time, 'HH24:MI'), to_char(r.close_time::time, 'HH24:MI');
  end if;
  return new;
end;
$$;

drop trigger if exists orders_store_open on public.orders;
create trigger orders_store_open
  before insert on public.orders
  for each row execute function public.orders_store_open();

notify pgrst, 'reload schema';
