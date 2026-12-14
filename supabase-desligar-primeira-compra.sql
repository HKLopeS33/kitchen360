-- =====================================================================
-- DESLIGA O DESCONTO PARA NOVOS CLIENTES (primeira compra) — PaPum.
-- Rode inteiro no SQL Editor. Pode rodar de novo.
-- O aviso some do app e os próximos pedidos saem sem o desconto.
-- Pedidos já feitos com desconto continuam valendo, e a loja recebe o crédito deles.
-- Para voltar um dia: troque o '0' pela porcentagem desejada e rode de novo.
-- =====================================================================
insert into public.app_settings (key, value) values ('first_order_percent', '0')
on conflict (key) do update set value = excluded.value;

select case when public.first_order_offer() is null then 'desligado' else 'AINDA LIGADO' end as desconto_novos_clientes;
