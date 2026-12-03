-- =====================================================================
-- Categorias de loja "lanchonete" e "distribuidora" + ajustes da Dona Novaes
--   * adicionais de R$ 2,00 (batatas e pastéis salgados)
--   * recheios do cuscuz e da Barca Ex-GG (até 3)
--   * barcas: batatinha frita, calabresa ou bacon (escolher 1)
--   * Dona Novaes passa de hamburgueria para lanchonete
-- Rode depois do supabase-cardapio-dona-novaes.sql. Pode rodar de novo.
-- =====================================================================

alter table public.restaurants drop constraint if exists restaurants_category_check;
alter table public.restaurants add constraint restaurants_category_check
  check (category in ('restaurante', 'mercado', 'conveniencia', 'farmacia', 'pizzaria',
                      'hamburgueria', 'lanchonete', 'distribuidora'));

do $$
declare
  v_loja  uuid := '2e07ad44-bcc1-4228-aa18-927bfbd36e3b';
  v_item  record;
  v_grupo uuid;
begin
  update public.restaurants set category = 'lanchonete' where id = v_loja;
  if not found then
    raise exception 'Loja "Dona Novaes" não encontrada.';
  end if;

  -- Adicionais das batatas: R$ 2,00 cada
  for v_item in
    select m.id from public.menu_items m
    where m.restaurant_id = v_loja and m.category = 'Batatas recheadas'
      and not exists (select 1 from public.menu_option_groups g where g.menu_item_id = m.id and g.name = 'Adicionais')
  loop
    insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
    values (v_item.id, v_loja, 'Adicionais', 0, 2, 20) returning id into v_grupo;
    insert into public.menu_options (group_id, restaurant_id, name, price, sort_order) values
      (v_grupo, v_loja, 'Cheddar',  2, 0),
      (v_grupo, v_loja, 'Catupiry', 2, 10);
  end loop;

  -- Adicionais dos pastéis salgados: R$ 2,00 cada
  for v_item in
    select m.id from public.menu_items m
    where m.restaurant_id = v_loja and m.category = 'Pastéis' and m.name <> 'Pastel de morango com Nutella'
      and not exists (select 1 from public.menu_option_groups g where g.menu_item_id = m.id and g.name = 'Adicionais')
  loop
    insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
    values (v_item.id, v_loja, 'Adicionais', 0, 4, 20) returning id into v_grupo;
    insert into public.menu_options (group_id, restaurant_id, name, price, sort_order) values
      (v_grupo, v_loja, 'Ovo de codorna', 2, 0),
      (v_grupo, v_loja, 'Salada',         2, 10),
      (v_grupo, v_loja, 'Milho',          2, 20),
      (v_grupo, v_loja, 'Azeitona',       2, 30);
  end loop;

  -- Recheios do cuscuz e da Barca Ex-GG: até 3, sem custo
  for v_item in
    select m.id from public.menu_items m
    where m.restaurant_id = v_loja and m.category in ('Cuscuz', 'Barca Ex-GG')
      and not exists (select 1 from public.menu_option_groups g where g.menu_item_id = m.id and g.name = 'Recheios')
  loop
    insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
    values (v_item.id, v_loja, 'Recheios', 0, 3, 10) returning id into v_grupo;
    insert into public.menu_options (group_id, restaurant_id, name, price, sort_order) values
      (v_grupo, v_loja, 'Batatinha frita', 0, 0),
      (v_grupo, v_loja, 'Calabresa',       0, 10),
      (v_grupo, v_loja, 'Bacon',           0, 20);
  end loop;
  update public.menu_items
  set description = replace(description, ' (escreva na observação do pedido)', '')
  where restaurant_id = v_loja and category in ('Cuscuz', 'Barca Ex-GG');

  -- Barcas: inclui a batatinha frita na escolha que já existia
  for v_item in
    select g.id from public.menu_option_groups g
    join public.menu_items m on m.id = g.menu_item_id
    where m.restaurant_id = v_loja and m.category in ('Barca de cuscuz', 'Barca Ex-GG')
      and g.name = 'Calabresa ou bacon?'
  loop
    update public.menu_option_groups set name = 'Batatinha frita, calabresa ou bacon?' where id = v_item.id;
    insert into public.menu_options (group_id, restaurant_id, name, price, sort_order)
    values (v_item.id, v_loja, 'Batatinha frita', 0, -10);
  end loop;
end $$;

-- Conferência (esperado: 20 linhas)
select m.category, m.name as item, g.name as grupo, g.min_select as minimo, g.max_select as maximo,
       string_agg(o.name || case when o.price > 0 then ' +' || o.price else '' end, ', ' order by o.sort_order) as opcoes
from public.menu_option_groups g
join public.menu_items m on m.id = g.menu_item_id
join public.menu_options o on o.group_id = g.id
where m.restaurant_id = '2e07ad44-bcc1-4228-aa18-927bfbd36e3b'
group by m.category, m.name, m.sort_order, g.id, g.name, g.min_select, g.max_select, g.sort_order
order by m.sort_order, g.sort_order;
