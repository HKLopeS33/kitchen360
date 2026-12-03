-- Fotos da Maria marmitas e Alemão (hospedadas no site). Pode rodar de novo.
update public.restaurants
   set image_url = 'https://papumdelivery.com.br/lojas/maria-marmitas.webp'
 where id = 'fda58edd-a62f-4bb8-a90b-137ce752526b';

-- Foto da marmita: só se o item ainda estiver sem foto.
update public.menu_items
   set image_url = 'https://papumdelivery.com.br/lojas/maria-marmita-do-dia.webp'
 where restaurant_id = 'fda58edd-a62f-4bb8-a90b-137ce752526b'
   and name = 'Marmita do dia' and image_url is null;
