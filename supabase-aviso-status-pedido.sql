-- =====================================================================
-- AVISOS DE STATUS DO PEDIDO PARA O CLIENTE (push + sininho) — pode rodar de novo.
-- Mensagens mais claras, com o nome da loja, e o toque abre o acompanhamento.
-- =====================================================================
create or replace function public.notify_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store text;
  v_title text;
  v_body  text;
begin
  if old.status = new.status or new.client_id is null then return new; end if;
  select name into v_store from public.restaurants where id = new.restaurant_id;
  v_store := coalesce(v_store, 'A loja');

  case new.status
    when 'pending' then
      v_title := '✅ Pedido recebido!';
      v_body  := v_store || ' recebeu seu pedido #' || new.order_number || '. Já já começa o preparo.';
    when 'preparing' then
      v_title := '👨‍🍳 Pedido aceito e em preparo';
      v_body  := v_store || ' está preparando seu pedido #' || new.order_number || '.';
    when 'ready' then
      v_title := '🛵 Seu pedido saiu para entrega!';
      v_body  := 'O pedido #' || new.order_number || ' de ' || v_store || ' está a caminho. Fique de olho na porta!';
    when 'delivered' then
      v_title := '🎉 Pedido entregue. Bom apetite!';
      v_body  := 'Gostou? Toque para avaliar ' || v_store || '.';
    when 'cancelled' then
      v_title := '❌ Pedido cancelado';
      v_body  := 'O pedido #' || new.order_number || ' de ' || v_store || ' foi cancelado.'
                 || case when coalesce(new.cancel_reason, '') <> '' then ' Motivo: ' || new.cancel_reason else '' end;
    else return new;
  end case;

  insert into public.notifications (user_id, type, title, body, data)
  values (new.client_id, 'order_status', v_title, v_body,
          jsonb_build_object('order_id', new.id, 'status', new.status, 'url', '/pedido/' || new.id));
  return new;
end;
$$;

drop trigger if exists trg_notify_order_status on public.orders;
create trigger trg_notify_order_status
  after update of status on public.orders
  for each row execute function public.notify_order_status_change();

select 'ok' as aviso_status_pedido;
