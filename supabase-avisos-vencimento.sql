-- =====================================================================
-- AVISOS DE VENCIMENTO DA MENSALIDADE (e do fim do teste grátis)
-- Todo dia às 9h (horário de Recife) o banco confere as lojas e avisa o dono:
--   3 dias antes · 1 dia antes · no dia · 1 dia depois · 7 dias depois
-- O aviso chega no sino e no celular e, ao tocar, abre a tela de pagamento.
-- No dia seguinte ao vencimento, o admin também é avisado.
-- Não repete o mesmo aviso. Pode rodar de novo.
-- Precisa do pg_cron (já ativado pelo supabase-auto-cancel.sql).
-- =====================================================================

create or replace function public.remind_subscriptions()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r        record;
  v_due    timestamptz;
  v_days   int;
  v_stage  text;
  v_title  text;
  v_body   text;
  v_date   text;
  v_trial  boolean;
  v_sent   int := 0;
  v_today  date := (now() at time zone 'America/Recife')::date;
begin
  for r in
    select id, name, owner_id, subscription_status, trial_ends_at, subscription_active_until
    from public.restaurants
    where owner_id is not null
      and coalesce(hidden_by_admin, false) = false
      and coalesce(subscription_status, 'trial') <> 'suspended'
  loop
    -- Data que vale: a mensalidade paga, se for mais longe que o teste grátis.
    v_trial := r.subscription_active_until is null
               or (r.trial_ends_at is not null and r.trial_ends_at > r.subscription_active_until);
    v_due := case when v_trial then r.trial_ends_at else r.subscription_active_until end;
    continue when v_due is null;

    v_days := (v_due at time zone 'America/Recife')::date - v_today;
    v_stage := case v_days when 3 then 'd-3' when 1 then 'd-1' when 0 then 'd0'
                           when -1 then 'd+1' when -7 then 'd+7' end;
    continue when v_stage is null;

    -- Já avisou este estágio para esta data?
    continue when exists (
      select 1 from public.notifications n
      where n.user_id = r.owner_id and n.data->>'kind' = 'subscription_due'
        and n.data->>'stage' = v_stage and n.data->>'due' = v_due::date::text
    );

    v_date := to_char(v_due at time zone 'America/Recife', 'DD/MM');

    if v_trial then
      v_title := case v_stage
        when 'd-3' then 'Seu teste grátis termina em 3 dias'
        when 'd-1' then 'Seu teste grátis termina amanhã'
        when 'd0'  then 'Seu teste grátis termina hoje'
        when 'd+1' then 'Seu teste grátis terminou'
        else            'Sua loja está com a mensalidade pendente' end;
    else
      v_title := case v_stage
        when 'd-3' then 'Sua mensalidade vence em 3 dias'
        when 'd-1' then 'Sua mensalidade vence amanhã'
        when 'd0'  then 'Sua mensalidade vence hoje'
        when 'd+1' then 'Sua mensalidade venceu'
        else            'Sua mensalidade está atrasada' end;
    end if;

    v_body := case
      when v_days >= 0 then 'Vencimento em ' || v_date || '. Pague por Pix ou cartão para sua loja continuar recebendo pedidos sem interrupção. Toque para pagar.'
      else 'Venceu em ' || v_date || '. Pague por Pix ou cartão para manter sua loja ativa no Pá Pum. Toque para pagar.' end;

    insert into public.notifications (user_id, type, title, body, data)
    values (r.owner_id, 'system', v_title, v_body,
      jsonb_build_object('kind', 'subscription_due', 'restaurant_id', r.id,
                         'stage', v_stage, 'due', v_due::date::text, 'url', '/assinatura'));
    v_sent := v_sent + 1;

    -- Admin: avisado no dia seguinte ao vencimento.
    if v_stage = 'd+1' then
      insert into public.notifications (user_id, type, title, body, data)
      select p.id, 'system',
        (case when v_trial then 'Teste grátis terminou: ' else 'Mensalidade vencida: ' end) || r.name,
        'Venceu em ' || v_date || ' e ainda não foi paga.',
        jsonb_build_object('kind', 'subscription_due_admin', 'restaurant_id', r.id, 'url', '/admin?aba=lojas')
      from public.profiles p where p.role = 'admin';
    end if;
  end loop;

  return v_sent;
end;
$$;

revoke all on function public.remind_subscriptions() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'subscription-reminders') then
    perform cron.unschedule('subscription-reminders');
  end if;
end $$;

-- 12:00 UTC = 9:00 em Recife
select cron.schedule('subscription-reminders', '0 12 * * *', $cron$ select public.remind_subscriptions(); $cron$);

-- Conferência: quem vence em breve e quando (não envia nada)
select name,
  case when subscription_active_until is null or trial_ends_at > subscription_active_until then 'teste grátis' else 'mensalidade' end as tipo,
  to_char(greatest(coalesce(subscription_active_until, trial_ends_at), coalesce(trial_ends_at, subscription_active_until)) at time zone 'America/Recife', 'DD/MM/YYYY') as vence_em
from public.restaurants
where owner_id is not null and coalesce(hidden_by_admin, false) = false
order by greatest(coalesce(subscription_active_until, trial_ends_at), coalesce(trial_ends_at, subscription_active_until));
