-- "Devolver ao robô": se o cliente está esperando resposta, o robô continua na hora.
-- Pode rodar mais de uma vez. Não manda mensagem para ninguém ao rodar.
begin;

create or replace function public.wa_set_bot(p_conversation uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_paused boolean; v_last public.wa_messages;
begin
  select coalesce(c.bot_paused_until > now(), false) into v_paused from public.wa_conversations c
   where c.id = p_conversation
     and exists (select 1 from public.restaurants r where r.id = c.restaurant_id and r.owner_id = auth.uid())
   for update;
  if not found then raise exception 'Conversa não encontrada.'; end if;
  update public.wa_conversations
     set bot_paused_until = case when p_on then null else now() + interval '12 hours' end, needs_human = false
   where id = p_conversation;

  -- Só quando estava pausado e a última mensagem é do cliente (até 2 horas atrás).
  -- Mensagem de segundos atrás já está sendo respondida: não responde duas vezes.
  if not p_on or not v_paused then return; end if;
  select * into v_last from public.wa_messages where conversation_id = p_conversation order by created_at desc limit 1;
  if not found or v_last.author <> 'customer' or v_last.created_at < now() - interval '2 hours'
     or v_last.created_at > now() - interval '6 seconds' then return; end if;
  begin
    perform net.http_post(
      url     := 'https://lafrpypxfioqvtvilqbp.supabase.co/functions/v1/clever-worker',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.platform_secrets where key = 'cron_secret')),
      body    := jsonb_build_object('resume', p_conversation));
  exception when others then
    raise warning 'robô não foi chamado: %', sqlerrm; -- a conversa volta para o robô mesmo assim
  end;
end $$;
revoke all on function public.wa_set_bot(uuid, boolean) from public, anon;
grant execute on function public.wa_set_bot(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;

select 'ok' as robo_continua_ao_devolver;
