-- =====================================================================
-- RELATÓRIO SEMANAL PARA AS LOJAS — pode rodar de novo.
-- Toda segunda às 9h (Recife), cada loja recebe no app/push:
--   "Você vendeu R$ X em N pedidos. O mais pedido foi Y."
-- Conta só pedidos entregues de segunda a domingo da semana anterior.
-- =====================================================================
create or replace function public.weekly_store_report()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_end   timestamptz := date_trunc('week', now() at time zone 'America/Recife') at time zone 'America/Recife';
  v_start timestamptz := v_end - interval '7 days';
  r record; v_top text; v_top_q int; v_prev numeric; v_body text; v_n int := 0;
  brl constant text := 'FM999G999G990D00';
begin
  for r in
    select x.id, x.owner_id, x.name,
           coalesce(sum(o.total), 0) as total, count(o.id) as pedidos
    from public.restaurants x
    left join public.orders o on o.restaurant_id = x.id and o.status = 'delivered'
                             and o.created_at >= v_start and o.created_at < v_end
    where x.owner_id is not null and coalesce(x.hidden_by_admin, false) = false
    group by x.id
  loop
    select e->>'name', sum(coalesce((e->>'quantity')::int, 1))::int into v_top, v_top_q
    from public.orders o, jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) e
    where o.restaurant_id = r.id and o.status = 'delivered' and o.created_at >= v_start and o.created_at < v_end
    group by 1 order by 2 desc limit 1;

    select coalesce(sum(total), 0) into v_prev from public.orders
    where restaurant_id = r.id and status = 'delivered'
      and created_at >= v_start - interval '7 days' and created_at < v_start;

    if r.pedidos = 0 then
      v_body := 'Nenhum pedido entregue na semana passada. Que tal criar uma promoção ou divulgar o link da loja no seu WhatsApp?';
    else
      v_body := 'Você vendeu R$ ' || replace(replace(replace(trim(to_char(r.total, brl)), ',', '#'), '.', ','), '#', '.')
        || ' em ' || r.pedidos || ' pedido' || case when r.pedidos > 1 then 's' else '' end || '.'
        || case when v_top is not null then ' O mais pedido foi ' || v_top || ' (' || v_top_q || '×).' else '' end
        || case when v_prev > 0 and r.total > v_prev then ' 📈 ' || round((r.total / v_prev - 1) * 100) || '% a mais que na semana anterior!'
                when v_prev > 0 and r.total < v_prev then ' Na semana anterior foram R$ ' || replace(trim(to_char(v_prev, 'FM999990D00')), '.', ',') || '.'
                else '' end;
    end if;

    insert into public.notifications (user_id, type, title, body, data)
    values (r.owner_id, 'system', '📊 Sua semana no Pá Pum', v_body,
            jsonb_build_object('kind', 'weekly_report', 'url', '/configuracoes/relatorios'));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.weekly_store_report() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'weekly-store-report') then
    perform cron.unschedule('weekly-store-report');
  end if;
end $$;
-- 12:00 UTC = 09:00 em Recife, toda segunda
select cron.schedule('weekly-store-report', '0 12 * * 1', $cron$ select public.weekly_store_report(); $cron$);

select jobname, schedule from cron.job where jobname = 'weekly-store-report';
