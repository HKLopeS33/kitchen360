-- =====================================================================
-- CARDÁPIO DE DOMINGO: Marmita da Ducy — rode inteiro no SQL Editor (PaPum).
-- Pode rodar de novo: não duplica nem muda o que a loja já tiver editado.
--
-- Quatro pratos prontos a R$ 20,00, que aparecem SÓ AOS DOMINGOS.
-- =====================================================================
do $$
declare
  v_loja uuid := '3344692f-6663-4ec2-aec0-d56250a6ead2';
  v_domingo boolean := extract(dow from (now() at time zone 'America/Recife')) = 0;
begin
  if not exists (select 1 from public.restaurants where id = v_loja) then
    raise exception 'Loja "Marmita da Ducy" não encontrada.';
  end if;

  insert into public.menu_items (restaurant_id, name, description, price, category, image_url, available, sort_order, weekdays)
  select v_loja, v.nome, v.descricao, 20.00, 'Cardápio de domingo',
         'https://papumdelivery.com.br/cardapio/' || v.foto, v_domingo, v.ordem, '{0}'
  from (values
    ('Feijoada',            'Feijoada, toscana assada, salada crua, farofa e abacaxi.',            'ducy-feijoada.webp',    30),
    ('Lasanha de frango',   'Lasanha de frango, arroz branco, salada crua, farofa e batata palha.', 'ducy-lasanha.webp',     40),
    ('Mangunzá',            'Mangunzá, salada crua, farofa e batata doce.',                        'ducy-mangunza.webp',    50),
    ('Estrogonofe de carne', 'Estrogonofe de carne, arroz branco, salada crua, farofa e batata palha.', 'ducy-estrogonofe.webp', 60)
  ) v(nome, descricao, foto, ordem)
  where not exists (
    select 1 from public.menu_items m where m.restaurant_id = v_loja and lower(m.name) = lower(v.nome)
  );
end $$;

-- Conferência: os 4 pratos de domingo (dias = {0}) e as 2 marmitas de sábado ({6}).
select name, price, weekdays as dias, available as disponivel_hoje, description
from public.menu_items
where restaurant_id = '3344692f-6663-4ec2-aec0-d56250a6ead2'
order by sort_order;
