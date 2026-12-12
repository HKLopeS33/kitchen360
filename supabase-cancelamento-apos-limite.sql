-- =====================================================================
-- CANCELAMENTO PELA LOJA: ESTORNO SEMPRE, TAXA SÓ DEPOIS DO TEMPO — rode inteiro no SQL Editor (pode rodar de novo).
-- Rode DEPOIS de supabase-auto-cancel.sql e publique a nova versão da função auto-cancel.
--
--   • A loja cancelou um pedido pago (novo, em preparo ou a caminho): o estorno
--     entra na fila e a função auto-cancel devolve o dinheiro em até 1 minuto.
--   • Se ela demorou mais que o tempo de aceite (auto_cancel_minutes, padrão 5),
--     a taxa (auto_cancel_fee, padrão R$ 1,00) também é cobrada.
--   • Se ninguém mexer no pedido, a auto-cancel cancela, estorna e cobra a taxa.
-- Cancelar antes do tempo, ou depois de aceitar, não tem taxa.
-- Pedidos cancelados antes deste SQL não são estornados (a conferência no fim conta).
-- =====================================================================

create or replace function public.orders_late_cancel_fee()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_min int := greatest(coalesce(public.setting_num('auto_cancel_minutes', 5), 5), 1)::int;
  v_fee numeric := greatest(coalesce(public.setting_num('auto_cancel_fee', 1), 1), 0);
begin
  if old.status not in ('pending', 'preparing', 'ready') or new.status <> 'cancelled' or auth.uid() is null then return new; end if;
  if not exists (select 1 from public.restaurants r where r.id = old.restaurant_id and r.owner_id = auth.uid()) then return new; end if;

  -- Estorno: sempre que a loja cancela um pedido pago.
  new.refund_status := case when old.refund_status = 'refunded' then 'refunded'
                            when old.payment_id is not null then 'queued' else 'not_needed' end;

  -- Taxa: só para pedido que ficou sem aceite além do tempo.
  if old.status <> 'pending' or coalesce(old.pending_since, old.created_at) > now() - make_interval(mins => v_min) then
    return new;
  end if;
  new.cancel_reason := 'a loja não aceitou a tempo';
  if v_fee > 0 then
    insert into public.store_charges (restaurant_id, order_id, amount, reason)
    values (old.restaurant_id, old.id, v_fee, 'Pedido #' || old.order_number || ' cancelado depois de ' || v_min || ' min sem aceitar')
    on conflict (order_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_orders_late_cancel_fee on public.orders;
create trigger trg_orders_late_cancel_fee before update of status on public.orders
  for each row execute function public.orders_late_cancel_fee();

-- Agendador (a cada minuto): pedido vencido OU estorno na fila.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'auto-cancel-orders') then
    perform cron.unschedule('auto-cancel-orders');
  end if;
end $$;
select cron.schedule(
  'auto-cancel-orders',
  '* * * * *',
  $cron$
  select net.http_post(
    url     := 'https://lafrpypxfioqvtvilqbp.supabase.co/functions/v1/auto-cancel',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.platform_secrets where key = 'cron_secret')
    ),
    body    := '{}'::jsonb
  )
  where exists (
    select 1 from public.orders
    where (status = 'cancelled' and refund_status = 'queued')
       or (status = 'pending'
      and coalesce(pending_since, created_at) < now() - make_interval(mins => coalesce(
        (select nullif(value, '')::int from public.app_settings where key = 'auto_cancel_minutes'), 5)))
  );
  $cron$
);

notify pgrst, 'reload schema';
select jobname as agendador, active as ligado,
       (select count(*) from public.orders where status = 'pending') as pedidos_aguardando_aceite,
       (select count(*) from public.orders where status = 'cancelled' and payment_status = 'approved' and refund_status is null) as cancelados_antes_sem_estorno
from cron.job where jobname = 'auto-cancel-orders';
