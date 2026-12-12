-- =====================================================================
-- CARDÁPIO DE SÁBADO: Marmita da Ducy — rode inteiro no SQL Editor (PaPum).
-- Pode rodar de novo: não duplica nem apaga o que a loja já tiver montado.
--
-- Cria Marmita M (R$ 18) e Marmita G (R$ 20), que aparecem SÓ AOS SÁBADOS.
-- A "Marmita M" que já estava começada (com grupos vazios) é completada.
-- =====================================================================
alter table public.menu_items add column if not exists weekdays smallint[];

do $$
declare
  v_loja uuid := '3344692f-6663-4ec2-aec0-d56250a6ead2';
  v_item uuid; v_grupo uuid; t record; g record;
begin
  if not exists (select 1 from public.restaurants where id = v_loja) then
    raise exception 'Loja "Marmita da Ducy" não encontrada.';
  end if;

  -- Aproveita a "Marmita M" começada no painel (ainda sem nenhuma opção).
  if not exists (select 1 from public.menu_items where restaurant_id = v_loja and name = 'Marmita M (sábado)') then
    update public.menu_items m set name = 'Marmita M (sábado)'
     where m.id = (select x.id from public.menu_items x
                    where x.restaurant_id = v_loja and x.name = 'Marmita M' and x.weekdays is null
                      and not exists (select 1 from public.menu_option_groups og join public.menu_options o on o.group_id = og.id where og.menu_item_id = x.id)
                    order by x.created_at limit 1);
  end if;

  for t in select * from (values ('Marmita M (sábado)', 18.00, 10), ('Marmita G (sábado)', 20.00, 20)) v(nome, preco, ordem) loop
    select id into v_item from public.menu_items where restaurant_id = v_loja and name = t.nome limit 1;
    if v_item is null then
      insert into public.menu_items (restaurant_id, name, description, price, category, available, sort_order)
      values (v_loja, t.nome, '', t.preco, 'Marmitas', true, t.ordem) returning id into v_item;
    end if;
    update public.menu_items set
      description = 'Com 2 carnes. Escolha as carnes, os acompanhamentos e a salada. Entregas a partir das 11h.',
      price = t.preco, category = 'Marmitas', sort_order = t.ordem, weekdays = '{6}',
      image_url = coalesce(nullif(image_url, ''), 'https://papumdelivery.com.br/cardapio/ducy-sabado.webp')
    where id = v_item;

    -- Grupos sem nenhuma opção travam o pedido: saem.
    delete from public.menu_option_groups og where og.menu_item_id = v_item
      and not exists (select 1 from public.menu_options o where o.group_id = og.id);

    for g in select * from (values
      ('Escolha até 2 carnes', 1, 2, 0, array['Frango assado', 'Boi ao molho', 'Lasanha de frango', 'Boi assado', 'Porco assado']),
      ('Acompanhamentos',      1, 6, 10, array['Tropeiro', 'Baião', 'Arroz branco', 'Macarrão', 'Farofa', 'Batata palha']),
      ('Salada',               0, 2, 20, array['Salada crua', 'Macaxeira'])
    ) v(nome, minimo, maximo, ordem, opcoes) loop
      if not exists (select 1 from public.menu_option_groups where menu_item_id = v_item and name = g.nome) then
        insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
        values (v_item, v_loja, g.nome, g.minimo, g.maximo, g.ordem) returning id into v_grupo;
        insert into public.menu_options (group_id, restaurant_id, name, price, sort_order)
        select v_grupo, v_loja, o.nome, 0, o.n * 10 from unnest(g.opcoes) with ordinality o(nome, n);
      end if;
    end loop;
  end loop;
end $$;

-- Conferência: 2 marmitas, cada uma com 3 grupos (5 carnes, 6 acompanhamentos, 2 saladas).
select m.name, m.price, m.weekdays as dias, og.name as grupo, count(o.id) as opcoes
from public.menu_items m
left join public.menu_option_groups og on og.menu_item_id = m.id
left join public.menu_options o on o.group_id = og.id
where m.restaurant_id = '3344692f-6663-4ec2-aec0-d56250a6ead2'
group by m.name, m.price, m.weekdays, m.sort_order, og.name, og.sort_order order by m.sort_order, og.sort_order;
