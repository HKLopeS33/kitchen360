-- =====================================================================
-- CARDÁPIO — Ponto do Cuscuz Gourmet (80 itens, lidos das 3 artes da loja)
--
-- Pode rodar de novo: só cria o que ainda não existe, não mexe em item já
-- cadastrado (preço ou descrição mudados no painel continuam como estão).
-- false no fim da linha = entra DESLIGADO, porque falta informação na arte.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from public.restaurants where id = 'e6ed84d0-825f-4a8a-8845-1e9141bd931c') then
    raise exception 'Loja "Ponto do Cuscuz Gourmet" não encontrada.';
  end if;
end $$;

-- Quem já rodou a primeira versão: só troca o nome para o numerado.
update public.menu_items m set name = n.novo
from (values
  ('Hambúrguer Misto', 'Hambúrguer 1 - Misto'),
  ('Hambúrguer Simples', 'Hambúrguer 2 - Simples'),
  ('Água na Boca', 'Hambúrguer 3 - Água na Boca'),
  ('X Milho', 'Hambúrguer 4 - X Milho'),
  ('Hambúrguer Moda da Casa', 'Hambúrguer 5 - Moda da Casa'),
  ('Favorito', 'Hambúrguer 6 - Favorito'),
  ('X Tudo', 'Hambúrguer 7 - X Tudo'),
  ('X Calabresa', 'Hambúrguer 8 - X Calabresa'),
  ('X Bacon', 'Hambúrguer 9 - X Bacon'),
  ('Florestano', 'Hambúrguer 10 - Florestano'),
  ('Big Burguer', 'Hambúrguer 11 - Big Burguer'),
  ('Gigante Burguer', 'Hambúrguer 12 - Gigante Burguer'),
  ('Sanduíche de Carne Bovina', 'Sanduíche 1 - Carne Bovina'),
  ('Sanduíche de Frango Desfiado', 'Sanduíche 2 - Frango Desfiado'),
  ('Sanduíche de Carne Seca', 'Sanduíche 3 - Carne Seca'),
  ('Sanduíche de Carne Bovina com Bacon', 'Sanduíche 4 - Carne Bovina com Bacon'),
  ('Sanduíche de Frango Desfiado com Bacon', 'Sanduíche 5 - Frango Desfiado com Bacon'),
  ('Sanduíche de Carne Seca com Bacon', 'Sanduíche 6 - Carne Seca com Bacon'),
  ('Sanduíche de Suíno com Bacon', 'Sanduíche 7 - Suíno com Bacon'),
  ('Hot Dog Moda da Casa', 'Hot Dog 1 - Moda da Casa'),
  ('Hot Dog Arretado de Bom', 'Hot Dog 2 - Arretado de Bom'),
  ('Hot Dog Nordestido', 'Hot Dog 3 - Nordestido'),
  ('Hot Dog Larica Hot', 'Hot Dog 4 - Larica Hot'),
  ('Hot Dog Que Sabor', 'Hot Dog 5 - Que Sabor')
) as n(antigo, novo)
where m.restaurant_id = 'e6ed84d0-825f-4a8a-8845-1e9141bd931c' and m.name = n.antigo;

insert into public.menu_items (restaurant_id, category, name, description, price, available, sort_order)
select 'e6ed84d0-825f-4a8a-8845-1e9141bd931c', v.categoria, v.nome, v.descricao, v.preco, v.ligado, v.ordem * 10
from (values
  -- Cuscuz recheado
  ( 1, 'Cuscuz Recheado', 'Cuscuz 1',  'Carne seca, bacon, calabresa, queijo coalho, ovo e molho especial.', 25.00, true),
  ( 2, 'Cuscuz Recheado', 'Cuscuz 2',  'Frango, bacon, calabresa, queijo muçarela e molho especial.', 22.00, true),
  ( 3, 'Cuscuz Recheado', 'Cuscuz 3',  'Carne bovina, bacon, calabresa, queijo muçarela e molho especial.', 22.00, true),
  ( 4, 'Cuscuz Recheado', 'Cuscuz 4',  'Carne bovina, macaxeira, queijo coalho na chapa e molho especial.', 23.00, true),
  ( 5, 'Cuscuz Recheado', 'Cuscuz 5',  'Suíno, bacon, queijo muçarela, vinagrete e molho especial.', 25.00, true),
  ( 6, 'Cuscuz Recheado', 'Cuscuz 6',  'Cordeiro, queijo coalho na chapa, vinagrete, macaxeira e molho especial.', 25.00, true),
  ( 7, 'Cuscuz Recheado', 'Cuscuz 7',  'Carne bovina, calabresa, muçarela e molho especial.', 22.00, true),
  ( 8, 'Cuscuz Recheado', 'Cuscuz 8',  'Charque, bacon, queijo muçarela, ovo, molho barbecue e molho especial.', 25.00, true),
  ( 9, 'Cuscuz Recheado', 'Cuscuz 9',  'Calabresa, queijo muçarela, ovo e molho especial.', 22.00, true),
  (10, 'Cuscuz Recheado', 'Cuscuz 10', 'Carne seca, charque, bacon, calabresa e nata.', 23.00, true),
  (11, 'Cuscuz Recheado', 'Cuscuz 11', 'Carne seca, charque, queijo de coalho, banana caramelizada e molho especial.', 25.00, true),
  (12, 'Cuscuz Recheado', 'Cuscuz 12', 'Carne bovina, bacon, queijo coalho, barbecue e molho especial.', 22.00, true),
  (13, 'Cuscuz Recheado', 'Cuscuz 13', 'Frango, carne bovina e molho especial.', 22.00, true),
  (14, 'Cuscuz Recheado', 'Cuscuz 14', 'Carne bovina, bacon, calabresa, queijo de coalho, vinagrete e molho especial.', 25.00, true),
  (15, 'Cuscuz Recheado', 'Cuscuz 15', 'Frango, calabresa e molho especial.', 20.00, true),
  (16, 'Cuscuz Recheado', 'Cuscuz 16', 'Calabresa, bacon, vinagrete e molho especial.', 21.00, true),
  (17, 'Cuscuz Recheado', 'Cuscuz 17', 'Carne seca, bacon, requeijão e vinagrete.', 27.00, true),
  (18, 'Cuscuz Recheado', 'Cuscuz 18', 'Suíno, vinagrete e molho especial.', 23.00, true),
  (19, 'Cuscuz Recheado', 'Cuscuz 19', 'Frango, bacon, queijo muçarela e molho especial.', 25.00, true),
  (20, 'Cuscuz Recheado', 'Cuscuz 20', 'Carne seca, ovo e queijo de coalho.', 23.00, true),
  -- Espaguete
  (21, 'Espaguete', 'Espaguete 1',  'Carne bovina e molho especial.', 20.00, true),
  (22, 'Espaguete', 'Espaguete 2',  'Carne bovina, bacon, queijo muçarela e molho especial.', 23.00, true),
  (23, 'Espaguete', 'Espaguete 3',  'Suíno e molho especial.', 20.00, true),
  (24, 'Espaguete', 'Espaguete 4',  'Carne seca, bacon e molho especial.', 22.00, true),
  (25, 'Espaguete', 'Espaguete 5',  'Charque, queijo muçarela e molho especial.', 22.00, true),
  (26, 'Espaguete', 'Espaguete 6',  'Frango, bacon, queijo muçarela e molho especial.', 22.00, true),
  (27, 'Espaguete', 'Espaguete 7',  'Bacon, queijo muçarela e molho especial.', 23.00, false),           -- 1º ingrediente cortado
  (28, 'Espaguete', 'Espaguete 8',  'Molho especial.', 18.00, false),                                     -- 1º ingrediente cortado
  (29, 'Espaguete', 'Espaguete 9',  'Bacon, calabresa, milho e molho especial.', 23.00, false),           -- 1º ingrediente cortado
  (30, 'Espaguete', 'Espaguete 10', 'Carne seca, frango, calabresa e molho especial.', 23.00, true),
  (31, 'Espaguete', 'Espaguete 11', 'Carne bovina, bacon, calabresa, milho e molho especial.', 23.00, true),
  (32, 'Espaguete', 'Espaguete 12', '', 23.00, false),                                                    -- sem ingredientes na arte
  -- Hambúrgueres
  (33, 'Hambúrgueres', 'Hambúrguer 1 - Misto',        'Pão G, hambúrguer, fiambre, queijo, verdura e molho especial.', 10.00, true),
  (34, 'Hambúrgueres', 'Hambúrguer 2 - Simples',      'Pão G, hambúrguer, queijo, fiambre, verdura e molho especial.', 13.00, true),
  (35, 'Hambúrgueres', 'Hambúrguer 3 - Água na Boca',            'Pão G, hambúrguer, queijo, fiambre, batata palha, verdura e molho especial.', 14.00, true),
  (36, 'Hambúrgueres', 'Hambúrguer 4 - X Milho',                 'Pão G, hambúrguer, fiambre, queijo, verdura e molho especial.', 14.00, true),
  (37, 'Hambúrgueres', 'Hambúrguer 5 - Moda da Casa', 'Pão G, hambúrguer, fiambre, queijo, batata palha, verdura e molho especial.', 15.00, true),
  (38, 'Hambúrgueres', 'Hambúrguer 6 - Favorito',                'Pão G, hambúrguer, salsicha, queijo, ovo, verdura e molho especial.', 16.00, true),
  (39, 'Hambúrgueres', 'Hambúrguer 7 - X Tudo',                  'Pão G, hambúrguer, salsicha, fiambre, queijo, ovo, verdura e molho especial.', 18.00, true),
  (40, 'Hambúrgueres', 'Hambúrguer 8 - X Calabresa',             'Pão G, hambúrguer, salsicha, queijo, ovo, verdura e molho especial.', 20.00, true),
  (41, 'Hambúrgueres', 'Hambúrguer 9 - X Bacon',                 'Pão de leite 100 g, queijo de coalho, ovo, verdura e molho especial.', 24.00, true),
  (42, 'Hambúrgueres', 'Hambúrguer 10 - Florestano',              '2 pães GG, 2 hambúrgueres, 2 queijos de coalho, 2 salsichas, bacon, verdura e molho especial.', 28.00, true),
  (43, 'Hambúrgueres', 'Hambúrguer 11 - Big Burguer',             'Pão de leite 100 g, hambúrguer caseiro 120 g, carne seca desfiada, queijo de coalho, bacon, ovo, verdura e molho especial.', 30.00, true),
  (44, 'Hambúrgueres', 'Hambúrguer 12 - Gigante Burguer',         'Pão de leite 100 g, 2 hambúrgueres caseiros 120 g, 2 ovos, bacon, calabresa, queijo, verdura e molho especial.', 38.00, true),
  -- Sanduíches no pão bola
  (45, 'Sanduíches no Pão Bola', 'Sanduíche 1 - Carne Bovina',              'Pão bola, carne bovina e molho especial.', 12.00, true),
  (46, 'Sanduíches no Pão Bola', 'Sanduíche 2 - Frango Desfiado',           'Pão bola, frango desfiado e molho especial.', 12.00, true),
  (47, 'Sanduíches no Pão Bola', 'Sanduíche 3 - Carne Seca',                'Pão bola, carne seca e molho especial.', 13.00, true),
  (48, 'Sanduíches no Pão Bola', 'Sanduíche 4 - Carne Bovina com Bacon',    'Pão bola, carne bovina, bacon e molho especial.', 15.00, true),
  (49, 'Sanduíches no Pão Bola', 'Sanduíche 5 - Frango Desfiado com Bacon', 'Pão bola, frango desfiado, bacon e molho especial.', 15.00, true),
  (50, 'Sanduíches no Pão Bola', 'Sanduíche 6 - Carne Seca com Bacon',      'Pão bola, carne seca, bacon e molho especial.', 16.00, true),
  (51, 'Sanduíches no Pão Bola', 'Sanduíche 7 - Suíno com Bacon',           'Pão bola, suíno, bacon e molho especial.', 18.00, true),
  -- Cachorro-quente
  (52, 'Cachorro-Quente Gourmet', 'Hot Dog 1 - Moda da Casa',    'Carne bovina, salsicha, calabresa, batata palha, milho e molho especial.', 18.00, true),
  (53, 'Cachorro-Quente Gourmet', 'Hot Dog 2 - Arretado de Bom', 'Carne seca, salsicha, bacon, queijo muçarela, salada, batata palha e molho especial.', 19.00, true),
  (54, 'Cachorro-Quente Gourmet', 'Hot Dog 3 - Nordestido',      'Suíno, salsicha, bacon, queijo muçarela, calabresa, salada, barbecue, batata palha e molho especial.', 19.00, true),
  (55, 'Cachorro-Quente Gourmet', 'Hot Dog 4 - Larica Hot',      'Charque, salsicha, carne seca, bacon, queijo muçarela, salada, barbecue, batata palha e molho especial.', 19.00, true),
  (56, 'Cachorro-Quente Gourmet', 'Hot Dog 5 - Que Sabor',       'Frango, salsicha, bacon, calabresa, queijo muçarela, batata palha, salada e molho especial.', 19.00, true),
  -- Porções
  (57, 'Porção de Batata Frita', 'Batata com Bacon',     'Batata frita, bacon e molho especial.', 27.00, true),
  (58, 'Porção de Batata Frita', 'Batata com Calabresa', 'Batata frita, calabresa e molho especial.', 25.00, true),
  (59, 'Porção de Batata Frita', 'Batata com Costela',   'Batata frita, costela suína, molho barbecue e molho especial.', 30.00, true),
  (60, 'Porção de Macaxeira', 'Macaxeira - Porção 1', 'Macaxeira, carne bovina, bacon, farofa e vinagrete.', 25.00, true),
  (61, 'Porção de Macaxeira', 'Macaxeira - Porção 2', 'Macaxeira, carne seca, bacon, farofa e vinagrete.', 28.00, true),
  (62, 'Porção de Macaxeira', 'Macaxeira - Porção 3', 'Macaxeira, suíno, queijo coalho, farofa e vinagrete.', 30.00, true),
  -- Café
  (63, 'Café', 'Café Puro',               '',  4.00, true),
  (64, 'Café', 'Café com Leite',          '',  5.00, true),
  (65, 'Café', 'Cappuccino Tradicional',  '', 10.00, true),
  (66, 'Café', 'Cappuccino de Chocolate', '', 10.00, true),
  -- Sucos
  (67, 'Sucos', 'Suco de Acerola',             '', 10.00, true),
  (68, 'Sucos', 'Suco de Maracujá',            '', 12.00, true),
  (69, 'Sucos', 'Suco de Morango',             '', 10.00, true),
  (70, 'Sucos', 'Suco de Graviola',            '', 10.00, true),
  (71, 'Sucos', 'Suco de Goiaba',              '', 10.00, true),
  (72, 'Sucos', 'Suco de Caju',                '', 10.00, true),
  (73, 'Sucos', 'Suco de Abacaxi com Hortelã', '', 10.00, true),
  (74, 'Sucos', 'Jarra de Suco', 'Escreva o sabor na observação do pedido.', 25.00, true),
  -- Bebidas
  (75, 'Bebidas', 'Água Mineral com Gás', '',  4.00, true),
  (76, 'Bebidas', 'Água Mineral sem Gás', '',  3.00, true),
  (77, 'Bebidas', 'Refrigerante Lata',    'Escreva o sabor na observação do pedido.',  6.00, true),
  (78, 'Bebidas', 'Refrigerante 1L',      'Escreva o sabor na observação do pedido.', 12.00, false),      -- a arte mostra 9/12
  (79, 'Bebidas', 'Refrigerante 2L',      'Escreva o sabor na observação do pedido.', 18.00, true),
  (80, 'Bebidas', 'Coca-Cola Normal', '', 6.00, false)                                                    -- riscada na arte, sem preço: R$ 6,00 é provisório
) as v(ordem, categoria, nome, descricao, preco, ligado)
where not exists (
  select 1 from public.menu_items m
   where m.restaurant_id = 'e6ed84d0-825f-4a8a-8845-1e9141bd931c' and lower(m.name) = lower(v.nome)
);

commit;

select category as categoria, count(*) as itens, count(*) filter (where not available) as desligados,
       min(price) as menor_preco, max(price) as maior_preco
from public.menu_items where restaurant_id = 'e6ed84d0-825f-4a8a-8845-1e9141bd931c'
group by category order by min(sort_order);
