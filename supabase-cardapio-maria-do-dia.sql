-- =====================================================================
-- CARDÁPIO DO DIA (16/12): Maria marmitas e Alemão — rode inteiro no SQL Editor (PaPum).
--
-- Troca as opções da "Marmita do dia" pelas listas abaixo. O preço não muda.
-- O que não está na lista fica DESLIGADO, sem apagar: a loja religa no painel.
-- Outro dia: altere só as duas listas e rode de novo.
-- =====================================================================
do $$
declare
  v_carnes text[] := array['Frango no molho', 'Frango assado', 'Bisteca'];
  v_acomp  text[] := array['Baião', 'Macarrão', 'Farofa', 'Batata doce'];

  v_loja uuid := 'fda58edd-a62f-4bb8-a90b-137ce752526b';
  v_item uuid; v_grupo uuid; g record;
begin
  select id into v_item from public.menu_items where restaurant_id = v_loja and name = 'Marmita do dia' limit 1;
  if v_item is null then raise exception 'Item "Marmita do dia" não encontrado.'; end if;

  for g in select 'Escolha as carnes' as nome, v_carnes as opcoes, least(2, cardinality(v_carnes)) as maximo
           union all select 'Escolha os acompanhamentos', v_acomp, cardinality(v_acomp) loop
    select id into v_grupo from public.menu_option_groups where menu_item_id = v_item and name = g.nome limit 1;
    if v_grupo is null then raise exception 'Grupo "%" não encontrado.', g.nome; end if;

    update public.menu_options set available = false where group_id = v_grupo and name <> all (g.opcoes);
    update public.menu_options o set available = true, sort_order = l.n * 10
      from unnest(g.opcoes) with ordinality l(nome, n) where o.group_id = v_grupo and o.name = l.nome;
    insert into public.menu_options (group_id, restaurant_id, name, price, sort_order, available)
      select v_grupo, v_loja, l.nome, 0, l.n * 10, true from unnest(g.opcoes) with ordinality l(nome, n)
      where not exists (select 1 from public.menu_options o where o.group_id = v_grupo and o.name = l.nome);
    update public.menu_option_groups set max_select = g.maximo where id = v_grupo;
  end loop;
end $$;

-- Conferência: 2 linhas (3 carnes e 4 acompanhamentos).
select m.name as item, m.price as preco, g.name as grupo, g.max_select as ate, string_agg(o.name, ', ' order by o.sort_order) as opcoes_de_hoje
from public.menu_items m
join public.menu_option_groups g on g.menu_item_id = m.id
join public.menu_options o on o.group_id = g.id and o.available
where m.restaurant_id = 'fda58edd-a62f-4bb8-a90b-137ce752526b' and m.name = 'Marmita do dia'
group by m.name, m.price, g.name, g.max_select, g.sort_order order by g.sort_order;
