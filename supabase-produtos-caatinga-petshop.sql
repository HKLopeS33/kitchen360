-- =====================================================================
-- PRODUTOS: Caatinga Petshop (Petrolândia), 3 itens
-- Pode rodar de novo: produto que já existe (mesmo nome) não é duplicado.
-- =====================================================================

do $$
declare
  v_loja  uuid := '5858f241-3389-4392-96d6-0ffc4dcae449';
  v_total int;
begin
  if not exists (select 1 from public.restaurants where id = v_loja) then
    raise exception 'Loja "Caatinga Petshop" não encontrada.';
  end if;

  insert into public.menu_items (restaurant_id, name, description, price, category, available, sort_order)
  select v_loja, v.name, v.description, v.price, v.category, true, v.sort_order
  from (values
    ('Simparic até 10 kg',        'Antipulgas e carrapatos para cães de até 10 kg. Preço por unidade.', 109.99, 'Antipulgas e carrapatos', 10),
    ('Finotrato Life Senior 3 kg', 'Ração Finotrato Life Senior, pacote de 3 kg.',                       75.99, 'Rações',                  20),
    ('Ripercol oral 1 L',          'Vermífugo Ripercol oral, frasco de 1 litro.',                        136.99, 'Vermífugos',              30)
  ) as v(name, description, price, category, sort_order)
  where not exists (
    select 1 from public.menu_items m where m.restaurant_id = v_loja and m.name = v.name
  );

  select count(*) into v_total from public.menu_items where restaurant_id = v_loja;
  raise notice 'Caatinga Petshop: % produtos.', v_total;
end $$;

-- Conferência (esperado: 3 linhas)
select name, price, category from public.menu_items
where restaurant_id = '5858f241-3389-4392-96d6-0ffc4dcae449'
order by sort_order;
