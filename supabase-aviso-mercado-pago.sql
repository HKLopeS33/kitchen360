-- =====================================================================
-- AVISO: "Conecte sua conta do Mercado Pago"
-- Vai para o dono de cada loja visível que ainda não conectou o Mercado Pago.
-- Aparece no sino do app e chega como notificação no celular (para quem ativou).
-- Ao tocar, abre Configurações já no cartão do Mercado Pago.
-- Não repete para quem já recebeu este aviso nas últimas 24 horas.
-- =====================================================================

insert into public.notifications (user_id, type, title, body, data)
select r.owner_id, 'system',
  'Complete seu perfil e receba pelo app',
  'Configure seus pagamentos online: conecte sua conta do Mercado Pago para receber Pix e cartão direto na sua conta. Toque aqui para conectar.',
  jsonb_build_object('kind', 'connect_mp', 'restaurant_id', r.id, 'url', '/configuracoes#mercado-pago')
from public.restaurants r
where r.owner_id is not null
  and coalesce(r.hidden_by_admin, false) = false
  and coalesce(r.mp_oauth_connected, false) = false
  and not exists (
    select 1 from public.notifications n
    where n.user_id = r.owner_id and n.data->>'kind' = 'connect_mp'
      and n.created_at > now() - interval '24 hours'
  );

-- Conferência: quem recebeu agora
select r.name as loja, n.created_at as enviado_em
from public.notifications n
join public.restaurants r on r.id = (n.data->>'restaurant_id')::uuid
where n.data->>'kind' = 'connect_mp' and n.created_at > now() - interval '5 minutes'
order by r.name;
