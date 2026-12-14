-- =====================================================================
-- CORREÇÃO: pedido em dinheiro era recusado ("Algum valor informado não é válido").
-- A tabela de pedidos só aceitava pix, credit_card e debit_card.
-- Agora aceita também dinheiro e as formas do pedido de balcão.
-- Rode inteiro no SQL Editor (PaPum). Pode rodar de novo.
-- =====================================================================
do $$
declare c record;
begin
  for c in select con.conname from pg_constraint con
            join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
           where con.conrelid = 'public.orders'::regclass and con.contype = 'c' and a.attname = 'payment_method'
  loop
    execute format('alter table public.orders drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('pix', 'credit_card', 'debit_card', 'cash', 'card', 'later'));

notify pgrst, 'reload schema';
select conname as regra, pg_get_constraintdef(oid) as formas_aceitas
  from pg_constraint where conrelid = 'public.orders'::regclass and conname = 'orders_payment_method_check';
