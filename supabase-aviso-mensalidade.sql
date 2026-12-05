-- =====================================================================
-- AVISO DE MENSALIDADE PAGA
-- Quando o pagamento da mensalidade de uma loja é confirmado (Pix ou cartão),
-- o admin recebe uma notificação (sino + celular) e a loja recebe a confirmação.
-- Funciona pelos dois caminhos, porque olha a própria loja ser renovada.
-- Pode rodar de novo.
-- =====================================================================

create or replace function public.notify_subscription_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fee   numeric;
  v_until text;
begin
  if new.last_subscription_payment_id is null
     or new.last_subscription_payment_id is not distinct from old.last_subscription_payment_id then
    return new;
  end if;

  select nullif(value, '')::numeric into v_fee from public.app_settings where key = 'monthly_fee';
  v_until := to_char(new.subscription_active_until at time zone 'America/Recife', 'DD/MM/YYYY');

  -- Admins
  insert into public.notifications (user_id, type, title, body, data)
  select p.id, 'system',
    'Mensalidade paga: ' || new.name,
    'Pagamento confirmado' || coalesce(' · R$ ' || replace(to_char(v_fee, 'FM999990.00'), '.', ','), '')
      || ' · ativa até ' || coalesce(v_until, '—') || '.',
    jsonb_build_object('kind', 'subscription_paid', 'restaurant_id', new.id,
                       'payment_id', new.last_subscription_payment_id, 'url', '/admin?aba=lojas')
  from public.profiles p
  where p.role = 'admin';

  -- Dono da loja
  if new.owner_id is not null then
    insert into public.notifications (user_id, type, title, body, data)
    values (new.owner_id, 'system',
      'Mensalidade confirmada',
      'Recebemos seu pagamento. Sua loja está ativa até ' || coalesce(v_until, '—') || '. Obrigado!',
      jsonb_build_object('kind', 'subscription_paid', 'restaurant_id', new.id, 'url', '/assinatura'));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_subscription_paid on public.restaurants;
create trigger trg_notify_subscription_paid
  after update of last_subscription_payment_id on public.restaurants
  for each row execute function public.notify_subscription_paid();

-- Conferência: deve mostrar o gatilho
select tgname from pg_trigger where tgname = 'trg_notify_subscription_paid';
