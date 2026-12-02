-- =====================================================================
-- VÁRIAS CIDADES — rode inteiro no SQL Editor (pode rodar de novo)
--
-- • O cliente tem uma cidade no perfil (padrão: Floresta - PE).
-- • O app mostra só as lojas da cidade escolhida.
-- • O banco RECUSA pedido de cliente para loja de outra cidade.
-- =====================================================================

-- 1) Cidade do cliente ---------------------------------------------------------
alter table public.profiles add column if not exists city  text;
alter table public.profiles add column if not exists state text;
update public.profiles set city = 'Floresta' where city is null or trim(city) = '';
update public.profiles set state = 'PE' where state is null or trim(state) = '';
alter table public.profiles alter column city  set default 'Floresta';
alter table public.profiles alter column state set default 'PE';

-- Lojas sem cidade ficam em Floresta - PE.
update public.restaurants set city = 'Floresta' where city is null or trim(city) = '';
update public.restaurants set state = 'PE' where state is null or trim(state) = '';

-- Compara cidades sem diferenciar maiúsculas, acentos e espaços.
create or replace function public.norm_city(t text)
returns text
language sql
immutable
as $$
  select lower(regexp_replace(translate(trim(coalesce(t, '')),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'), '\s+', ' ', 'g'));
$$;

-- Novo cadastro guarda a cidade escolhida no app.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(new.raw_user_meta_data->>'role', 'client');
begin
  if v_role not in ('client', 'restaurant_owner') then
    v_role := 'client';
  end if;

  insert into public.profiles (id, email, name, role, address, city, state)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', 'Usuário'),
    v_role,
    coalesce(new.raw_user_meta_data->>'address', ''),
    coalesce(nullif(trim(new.raw_user_meta_data->>'city'), ''), 'Floresta'),
    coalesce(nullif(upper(trim(new.raw_user_meta_data->>'state')), ''), 'PE')
  );
  return new;
end;
$$;


-- 2) Cidades atendidas (para o seletor de cidade) ----------------------------------
create or replace function public.available_cities()
returns table (city text, state text, stores bigint)
language sql
stable
security definer
set search_path = public
as $$
  select min(r.city), upper(min(r.state)), count(*)
  from public.restaurants r
  where not coalesce(r.hidden_by_admin, false)
  group by public.norm_city(r.city), upper(r.state)
  order by 3 desc, 1;
$$;
grant execute on function public.available_cities() to anon, authenticated;


-- 3) Pedido só para loja da cidade do cliente ---------------------------------
create or replace function public.orders_same_city()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client_city text; v_client_state text;
  v_store_city text;  v_store_state text;
begin
  select city, state into v_client_city, v_client_state from public.profiles where id = new.client_id;
  select city, state into v_store_city, v_store_state from public.restaurants where id = new.restaurant_id;

  if public.norm_city(coalesce(v_client_city, 'Floresta')) <> public.norm_city(coalesce(v_store_city, 'Floresta'))
     or upper(coalesce(v_client_state, 'PE')) <> upper(coalesce(v_store_state, 'PE')) then
    raise exception 'Este estabelecimento fica em % - %, e sua cidade é % - %. Só é possível pedir de lojas da sua cidade.',
      coalesce(v_store_city, 'Floresta'), upper(coalesce(v_store_state, 'PE')),
      coalesce(v_client_city, 'Floresta'), upper(coalesce(v_client_state, 'PE'));
  end if;
  return new;
end;
$$;

drop trigger if exists orders_same_city on public.orders;
create trigger orders_same_city
  before insert on public.orders
  for each row execute function public.orders_same_city();

notify pgrst, 'reload schema';
