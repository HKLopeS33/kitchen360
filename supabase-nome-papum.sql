-- =====================================================================
-- NOME "PaPum" NOS TEXTOS DO SERVIDOR — rode no SQL Editor (pode rodar de novo).
--
-- Troca "Pá Pum" por "PaPum" dentro das funções do banco que já estão
-- rodando (avisos, chat, cupons, relatório semanal, cobranças de entregador).
-- Não precisa rodar de novo os SQL antigos: cada função é recriada igual,
-- só com o nome novo. Permissões e gatilhos continuam os mesmos.
-- =====================================================================

do $$
declare r record; n int := 0;
begin
  for r in
    select p.oid, p.proname
      from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
     where ns.nspname = 'public' and p.prokind = 'f'
       and (p.prosrc like '%Pá Pum%' or p.prosrc like '%PÁ PUM%')
  loop
    execute replace(replace(pg_get_functiondef(r.oid), 'Pá Pum', 'PaPum'), 'PÁ PUM', 'PAPUM');
    n := n + 1;
    raise notice 'atualizada: %', r.proname;
  end loop;
  raise notice '% função(ões) atualizada(s)', n;
end $$;

-- Cobranças em aberto/antigas com o nome antigo na descrição.
update public.store_charges set reason = replace(reason, 'Pá Pum', 'PaPum') where reason like '%Pá Pum%';

-- Conferência: deve mostrar 0.
select count(*) as funcoes_ainda_com_nome_antigo
  from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
 where ns.nspname = 'public' and (p.prosrc like '%Pá Pum%' or p.prosrc like '%PÁ PUM%');
