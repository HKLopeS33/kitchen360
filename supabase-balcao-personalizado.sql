-- =====================================================================
-- PEDIDO DE BALCÃO: valor personalizado e endereço. ACEITE EM 10 MINUTOS.
-- Rode inteiro no SQL Editor (PaPum), DEPOIS de supabase-balcao.sql. Pode rodar de novo.
--
-- 1) Item com valor livre (ex.: Marmita de R$ 25 ou R$ 30), só em pedido de balcão
--    lançado pela própria loja. Pedido do site e do WhatsApp segue o preço do cardápio.
-- 2) "Para viagem" pode ter endereço, já pago ou a receber na entrega.
-- 3) A loja passa a ter 10 minutos para aceitar o pedido (antes: 5).
-- =====================================================================

-- 1) Pedido de balcão só com itens de valor livre não tem item do cardápio para conferir.
drop trigger if exists orders_enforce_on_insert on public.orders;
create trigger orders_enforce_on_insert before insert on public.orders
  for each row when (not (new.source = 'counter' and new.items = '[]'::jsonb))
  execute function public.orders_enforce_on_insert();

-- Fecha o pedido de balcão: itens do cardápio sem cupom + itens de valor livre.
create or replace function public.orders_apply_counter()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- O cupom é só do app: volta o preço e não gasta as unidades dele.
  select coalesce(jsonb_agg(case when e ? 'coupon_id'
           then jsonb_set(e, '{price}', to_jsonb((e->>'price')::numeric + (e->>'coupon_discount')::numeric / (e->>'coupon_units')::numeric))
                - 'coupon_id' - 'coupon_units' - 'coupon_discount' - 'original_price'
           else e end order by n), '[]'::jsonb)
    into new.items from jsonb_array_elements(new.items) with ordinality t(e, n);
  new.items := new.items || coalesce(nullif(current_setting('app.counter_custom', true), ''), '[]')::jsonb;
  if new.items = '[]'::jsonb then raise exception 'Pedido sem itens'; end if;
  select sum((e->>'price')::numeric * (e->>'quantity')::int) into new.total from jsonb_array_elements(new.items) e;
  new.status := 'preparing';
  new.payment_id := null;
  new.payment_status := case when new.payment_method = 'later' or current_setting('app.counter_due', true) = '1' then 'pending' else 'approved' end;
  new.change_for := case when new.payment_method = 'cash' and new.change_for > new.total then new.change_for end;
  return new;
end $$;

-- 2) A loja lança o pedido. Item com "custom": true usa o valor digitado pela loja.
drop function if exists public.store_counter_order(uuid, jsonb, text, text, text, numeric, text);
create or replace function public.store_counter_order(
  p_restaurant uuid, p_items jsonb, p_name text default '', p_place text default 'Balcão',
  p_payment text default 'pix', p_change_for numeric default null, p_notes text default '',
  p_address text default '', p_paid boolean default true)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v public.orders; v_el jsonb; m record; v_menu jsonb := '[]'; v_custom jsonb := '[]'; v_price numeric; v_qty int; v_name text; v_cat text; v_id uuid; v_opts jsonb; v_note text;
        v_address text := left(trim(coalesce(p_address, '')), 250);
        v_place text := coalesce(nullif(left(trim(coalesce(p_place, '')), 40), ''), 'Balcão');
        v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if auth.uid() is null or not exists (select 1 from public.restaurants r where r.id = p_restaurant and r.owner_id = auth.uid()) then
    raise exception 'Sem permissão para esta loja';
  end if;
  if p_payment is null or p_payment not in ('cash', 'pix', 'card', 'later') then raise exception 'Escolha a forma de pagamento'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Escolha pelo menos um item'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'Pedido com itens demais'; end if;

  for v_el in select * from jsonb_array_elements(p_items) loop
    if v_el->'custom' is distinct from 'true'::jsonb then v_menu := v_menu || jsonb_build_array(v_el); continue; end if;
    v_price := case when jsonb_typeof(v_el->'price') = 'number' then round((v_el->>'price')::numeric, 2) end;
    if v_price is null or v_price <= 0 or v_price > 9999 then raise exception 'Informe um valor entre R$ 0,01 e R$ 9.999,00.'; end if;
    v_qty := coalesce((v_el->>'quantity')::int, 0);
    if v_qty < 1 or v_qty > 99 then raise exception 'Quantidade inválida'; end if;
    v_name := left(trim(coalesce(v_el->>'name', '')), 80); v_cat := 'Personalizado'; v_id := null; v_opts := '[]';
    if (v_el->>'id') ~* v_uuid then
      -- Item do cardápio com outro valor: nome e complementos vêm do cardápio.
      select id, name, category into m from public.menu_items where id = (v_el->>'id')::uuid and restaurant_id = p_restaurant;
      if not found then raise exception 'Item indisponível no cardápio: %', v_name; end if;
      v_id := m.id; v_name := m.name; v_cat := m.category;
      select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'group', g.name, 'name', o.name, 'price', 0) order by g.sort_order, g.created_at, o.sort_order, o.created_at), '[]'::jsonb) into v_opts
        from public.menu_options o join public.menu_option_groups g on g.id = o.group_id
       where g.menu_item_id = m.id and o.id::text in (select x->>'id' from jsonb_array_elements(case when jsonb_typeof(v_el->'options') = 'array' then v_el->'options' else '[]'::jsonb end) x);
    end if;
    if v_name = '' then raise exception 'Informe o nome do item.'; end if;
    v_note := left(trim(coalesce(v_el->>'note', '')), 200);
    v_custom := v_custom || jsonb_build_array(
      jsonb_build_object('name', v_name, 'category', v_cat, 'price', v_price, 'quantity', v_qty, 'custom', true)
      || case when v_id is not null then jsonb_build_object('id', v_id) else '{}'::jsonb end
      || case when v_opts <> '[]'::jsonb then jsonb_build_object('options', v_opts) else '{}'::jsonb end
      || case when v_note <> '' then jsonb_build_object('note', v_note) else '{}'::jsonb end);
  end loop;

  perform set_config('app.counter_order', '1', true), set_config('app.counter_custom', v_custom::text, true),
          set_config('app.counter_due', case when v_address <> '' and not coalesce(p_paid, true) then '1' else '' end, true);
  insert into public.orders (restaurant_id, client_id, client_name, client_email, items, total, delivery_address, notes, payment_method, change_for, source)
  values (p_restaurant, null, coalesce(nullif(left(trim(coalesce(p_name, '')), 60), ''), 'Cliente do balcão'), '', v_menu, 0,
    case when v_address <> '' then 'Para viagem · ' || v_address else v_place end, left(trim(coalesce(p_notes, '')), 300), p_payment, p_change_for, 'counter')
  returning * into v;
  perform set_config('app.counter_order', '', true), set_config('app.counter_custom', '', true), set_config('app.counter_due', '', true);
  return v;
end $$;
revoke all on function public.store_counter_order(uuid, jsonb, text, text, text, numeric, text, text, boolean) from public, anon;
grant execute on function public.store_counter_order(uuid, jsonb, text, text, text, numeric, text, text, boolean) to authenticated;

-- 3) Tempo para a loja aceitar o pedido antes do cancelamento automático.
insert into public.app_settings (key, value, updated_at) values ('auto_cancel_minutes', '10', now())
on conflict (key) do update set value = excluded.value, updated_at = now();

notify pgrst, 'reload schema';
select value as minutos_para_aceitar, 'ok' as balcao_personalizado from public.app_settings where key = 'auto_cancel_minutes';
