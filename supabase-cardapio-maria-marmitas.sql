-- =====================================================================
-- CARDÁPIO — Maria marmitas e Alemão (extraído da arte "Cardápio do dia")
--
-- Preço: R$ 15,00. Para mudar, altere v_preco (com ponto) e rode de novo.
-- Pode rodar de novo: se a "Marmita do dia" já existir, só atualiza o preço.
-- Precisa do supabase-addons.sql (complementos), que já foi rodado.
-- =====================================================================

do $$
declare
  v_preco numeric := 15.00;   -- preço da marmita

  v_loja  uuid := 'fda58edd-a62f-4bb8-a90b-137ce752526b';
  v_item  uuid;
  v_grupo uuid;
begin
  if v_preco is null or v_preco <= 0 then
    raise exception 'Preencha o preço da marmita na linha v_preco antes de rodar.';
  end if;
  if not exists (select 1 from public.restaurants where id = v_loja) then
    raise exception 'Loja "Maria marmitas e Alemão" não encontrada.';
  end if;

  select id into v_item from public.menu_items
  where restaurant_id = v_loja and name = 'Marmita do dia';

  if v_item is not null then
    update public.menu_items set price = v_preco where id = v_item;
    raise notice 'A Marmita do dia já existia: só o preço foi atualizado.';
    return;
  end if;

  insert into public.menu_items (restaurant_id, name, description, price, category, available)
  values (v_loja, 'Marmita do dia',
          'Comida caseira: escolha até 2 carnes e os acompanhamentos.',
          v_preco, 'Marmitas', true)
  returning id into v_item;

  -- Carnes: obrigatório, de 1 a 2
  insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
  values (v_item, v_loja, 'Escolha as carnes', 1, 2, 0)
  returning id into v_grupo;
  insert into public.menu_options (group_id, restaurant_id, name, price, sort_order) values
    (v_grupo, v_loja, 'Frango guisado',   0, 0),
    (v_grupo, v_loja, 'Porco assado',     0, 10),
    (v_grupo, v_loja, 'Fígado acebolado', 0, 20);

  -- Acompanhamentos: pelo menos 1, pode escolher todos
  insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
  values (v_item, v_loja, 'Escolha os acompanhamentos', 1, 5, 10)
  returning id into v_grupo;
  insert into public.menu_options (group_id, restaurant_id, name, price, sort_order) values
    (v_grupo, v_loja, 'Feijão de corda', 0, 0),
    (v_grupo, v_loja, 'Arroz',           0, 10),
    (v_grupo, v_loja, 'Macarrão',        0, 20),
    (v_grupo, v_loja, 'Farofa',          0, 30),
    (v_grupo, v_loja, 'Salada',          0, 40);

  raise notice 'Cardápio criado.';
end $$;
