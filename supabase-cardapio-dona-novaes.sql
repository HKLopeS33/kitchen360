-- =====================================================================
-- CARDÁPIO E FOTO: Dona Novaes (49 itens, extraídos das duas artes da loja)
--
-- Pode rodar de novo: item que já existe (mesmo nome) não é duplicado nem alterado.
-- Precisa do supabase-addons.sql (complementos), que já foi rodado.
-- Preços das batatas: vêm da primeira arte (na segunda estão apagados).
-- Adicionais de batata e pastel ficaram de fora: a arte não traz o preço.
-- =====================================================================

do $$
declare
  v_loja  uuid := '2e07ad44-bcc1-4228-aa18-927bfbd36e3b';
  v_item  uuid;
  v_grupo uuid;
  v_total int;
begin
  if not exists (select 1 from public.restaurants where id = v_loja) then
    raise exception 'Loja "Dona Novaes" não encontrada.';
  end if;

  insert into public.menu_items (restaurant_id, name, description, price, category, available, sort_order)
  select v_loja, v.name, v.description, v.price, v.category, true, v.sort_order
  from (values
    ('Tapioca de queijos', null, 12.00, 'Tapiocas tradicionais', 10),
    ('Tapioca de carne', null, 15.00, 'Tapiocas tradicionais', 20),
    ('Tapioca de carne e queijo', null, 17.00, 'Tapiocas tradicionais', 30),
    ('Tapioca de frango', null, 14.00, 'Tapiocas tradicionais', 40),
    ('Tapioca de frango e queijo', null, 16.00, 'Tapiocas tradicionais', 50),
    ('Tapioca pizza', 'Presunto, calabresa e queijo.', 16.00, 'Tapiocas tradicionais', 60),
    ('Tapioca de charque', null, 15.00, 'Tapiocas tradicionais', 70),
    ('Tapioca de charque e queijo', null, 17.00, 'Tapiocas tradicionais', 80),
    ('Tapioca de queijo e presunto', null, 12.00, 'Tapiocas tradicionais', 90),
    ('Tapioca nordestina', null, 20.00, 'Tapiocas tradicionais', 100),
    ('Tapioca rendada de carne e queijo', null, 20.00, 'Tapiocas rendadas', 110),
    ('Tapioca rendada de frango e queijo mussarela', null, 18.00, 'Tapiocas rendadas', 120),
    ('Tapioca rendada de charque e queijo', null, 20.00, 'Tapiocas rendadas', 130),
    ('Tapioca rendada 2 queijos', null, 16.00, 'Tapiocas rendadas', 140),
    ('Tapioca rendada 4 queijos', null, 20.00, 'Tapiocas rendadas', 150),
    ('Tapioca rendada de frango, carne e queijo', null, 22.00, 'Tapiocas rendadas', 160),
    ('Tapioca rendada fitness', 'Frango, queijo coalho e salada.', 20.00, 'Tapiocas rendadas', 170),
    ('Tapioca rendada X-Tapi', 'Frango, carne, presunto, calabresa, queijo, catupiry, cheddar e salada.', 25.00, 'Tapiocas rendadas', 180),
    ('Tapioca rendada nordestina', 'Carne de sol, banana da terra e queijo.', 24.00, 'Tapiocas rendadas', 190),
    ('Tapioca Romeu & Julietta', null, 19.00, 'Tapiocas doces', 200),
    ('Tapioca beijinho', null, 18.00, 'Tapiocas doces', 210),
    ('Tapioca prestígio', 'Nutella e beijinho.', 19.00, 'Tapiocas doces', 220),
    ('Tapioca cartola', 'Queijo, banana, mel e canela.', 18.00, 'Tapiocas doces', 230),
    ('Tapioca de morango e Nutella', null, 20.00, 'Tapiocas doces', 240),
    ('Tapioca de Ovomaltine', null, 20.00, 'Tapiocas doces', 250),
    ('Porção de carneiro', null, 50.00, 'Porções', 260),
    ('Porção de tripa', null, 30.00, 'Porções', 270),
    ('Porção de iscas de boi', null, 55.00, 'Porções', 280),
    ('Porção de camarão', null, 55.00, 'Porções', 290),
    ('Cuscuz unitário', 'Pode escolher até 3 tipos de recheio (escreva na observação do pedido). Vem com salada e molho da casa. Tamanho grande.', 17.00, 'Cuscuz', 300),
    ('Barca de carne', 'Serve 2 a 3 pessoas. 2 cuscuz médios recheados, salada, carne, macaxeira e batatinha frita, calabresa ou bacon.', 50.00, 'Barca de cuscuz', 310),
    ('Barca de frango', 'Serve 2 a 3 pessoas. 2 cuscuz médios recheados, salada, frango, macaxeira e batatinha frita, calabresa ou bacon.', 46.00, 'Barca de cuscuz', 320),
    ('Barca Ex-GG de carne', '4 cuscuz médios recheados, salada, carne, macaxeira e batatinha frita, calabresa ou bacon. Pode escolher até 3 tipos de recheio (escreva na observação do pedido). Vem com molho da casa.', 65.00, 'Barca Ex-GG', 330),
    ('Barca Ex-GG de frango', '4 cuscuz médios recheados, salada, frango, macaxeira e batatinha frita, calabresa ou bacon. Pode escolher até 3 tipos de recheio (escreva na observação do pedido). Vem com molho da casa.', 60.00, 'Barca Ex-GG', 340),
    ('Batata simples', 'Tamanho M. Acompanha molho da casa.', 22.00, 'Batatas recheadas', 350),
    ('Batata com calabresa ou bacon', 'Tamanho M. Acompanha molho da casa.', 25.00, 'Batatas recheadas', 360),
    ('Batata completa', 'Tamanho M. Molho da casa, bacon, calabresa, catupiry e cheddar.', 29.00, 'Batatas recheadas', 370),
    ('Pastel de carne e queijo', null, 15.00, 'Pastéis', 380),
    ('Pastel de charque e queijo', null, 15.00, 'Pastéis', 390),
    ('Pastel de frango com queijo', null, 14.00, 'Pastéis', 400),
    ('Pastel de frango com catupiry e queijo', null, 15.00, 'Pastéis', 410),
    ('Pastel X-Tudo', null, 17.00, 'Pastéis', 420),
    ('Pastel de banana da terra, carne e queijo', null, 17.00, 'Pastéis', 430),
    ('Pastel de morango com Nutella', null, 18.00, 'Pastéis', 440),
    ('Pastel de pizza', null, 14.00, 'Pastéis', 450),
    ('Pastel 2 queijos', null, 12.00, 'Pastéis', 460),
    ('Pastel 4 queijos', null, 14.00, 'Pastéis', 470),
    ('Caldo de kenga', 'Caldo e petiscos. Acompanha ovo de codorna e bacon.', 12.00, 'Caldos', 480),
    ('Caldo de costela de boi', 'Caldo e petiscos. Acompanha ovo de codorna e bacon.', 12.00, 'Caldos', 490)
  ) as v(name, description, price, category, sort_order)
  where not exists (
    select 1 from public.menu_items m where m.restaurant_id = v_loja and m.name = v.name
  );

  -- Escolha obrigatória: calabresa ou bacon
  for v_item in
    select m.id from public.menu_items m
    where m.restaurant_id = v_loja
      and m.name in ('Batata com calabresa ou bacon', 'Barca de carne', 'Barca de frango',
                     'Barca Ex-GG de carne', 'Barca Ex-GG de frango')
      and not exists (select 1 from public.menu_option_groups g
                      where g.menu_item_id = m.id and g.name = 'Calabresa ou bacon?')
  loop
    insert into public.menu_option_groups (menu_item_id, restaurant_id, name, min_select, max_select, sort_order)
    values (v_item, v_loja, 'Calabresa ou bacon?', 1, 1, 0)
    returning id into v_grupo;
    insert into public.menu_options (group_id, restaurant_id, name, price, sort_order) values
      (v_grupo, v_loja, 'Calabresa', 0, 0),
      (v_grupo, v_loja, 'Bacon',     0, 10);
  end loop;

  -- Foto da loja
  update public.restaurants
  set image_url = 'https://papumdelivery.com.br/lojas/dona-novaes.webp'
  where id = v_loja;

  select count(*) into v_total from public.menu_items where restaurant_id = v_loja;
  raise notice 'Dona Novaes: % itens no cardápio (esperado: 49).', v_total;
end $$;

-- Conferência: quantidade e faixa de preço por categoria
select category, count(*) as itens, min(price) as menor, max(price) as maior
from public.menu_items
where restaurant_id = '2e07ad44-bcc1-4228-aa18-927bfbd36e3b'
group by category order by min(sort_order);
