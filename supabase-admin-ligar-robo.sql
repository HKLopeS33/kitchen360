-- Admin liga e desliga o robô do WhatsApp de cada loja.
-- Pode rodar mais de uma vez. Não desliga nem conecta nenhum número sozinho.
begin;

-- Quais lojas estão com o robô ligado.
create or replace function public.admin_chatbot_switches()
returns table (restaurant_id uuid, enabled boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Só o admin.'; end if;
  return query select b.restaurant_id, b.enabled from public.whatsapp_bots b;
end $$;
revoke all on function public.admin_chatbot_switches() from public, anon;
grant execute on function public.admin_chatbot_switches() to authenticated;

-- Liga ou desliga. O número continua conectado.
create or replace function public.admin_set_chatbot(p_restaurant uuid, p_enabled boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Só o admin.'; end if;
  if p_enabled is null then raise exception 'Escolha ligar ou desligar.'; end if;
  update public.whatsapp_bots set enabled = p_enabled, updated_at = now() where restaurant_id = p_restaurant;
  if not found then raise exception 'Esta loja ainda não tem chatbot.'; end if;
  return p_enabled;
end $$;
revoke all on function public.admin_set_chatbot(uuid, boolean) from public, anon;
grant execute on function public.admin_set_chatbot(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;

select 'ok' as botao_do_robo, r.name as loja, case when b.enabled then 'ligado' else 'desligado' end as robo
from (select 1) x left join public.whatsapp_bots b on b.status = 'connected' left join public.restaurants r on r.id = b.restaurant_id;
