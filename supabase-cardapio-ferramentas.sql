-- CARDÁPIO: dias da semana pelo painel + horário do item — pode rodar de novo.
-- weekdays já existe se você rodou supabase-feijoada-sabado.sql; aqui garantimos tudo.
alter table public.menu_items add column if not exists weekdays smallint[];
alter table public.menu_items add column if not exists time_from time;
alter table public.menu_items add column if not exists time_until time;
notify pgrst, 'reload schema';
select count(*) filter (where weekdays is not null) as itens_com_dias,
       count(*) filter (where time_from is not null) as itens_com_horario
from public.menu_items;
