-- =====================================================================
-- PERFIL DO ENTREGADOR — rode no SQL Editor (pode rodar de novo).
-- Rode DEPOIS de supabase-entregadores.sql.
--
-- O entregador aprovado altera telefone, cidade, veículo, placa, Pix e CNH.
-- Nome e CPF só mudam pelo admin (suporte). Se ele trocar de veículo ou de
-- foto da CNH, o admin recebe um aviso para conferir.
-- =====================================================================

create or replace function public.couriers_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.reject_reason := null; new.online := false; new.approved_at := null;
    return new;
  end if;
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  if old.status = 'rejected' and (new.cnh_photo is distinct from old.cnh_photo or new.selfie_photo is distinct from old.selfie_photo
      or new.name is distinct from old.name or new.cpf is distinct from old.cpf) then
    -- Recusado reenviando os dados: volta para análise.
    new.status := 'pending'; new.reject_reason := null;
  else
    new.status := old.status; new.reject_reason := old.reject_reason;
    -- Cadastro já analisado: nome, CPF e selfie só pelo suporte.
    new.name := old.name; new.cpf := old.cpf; new.selfie_photo := old.selfie_photo;
  end if;
  new.approved_at := old.approved_at;
  if new.status <> 'approved' then new.online := false; end if;

  if old.status = 'approved' and (new.vehicle is distinct from old.vehicle or new.cnh_photo is distinct from old.cnh_photo or new.plate is distinct from old.plate) then
    insert into public.notifications (user_id, type, title, body, data)
    select p.id, 'system', 'Entregador alterou o veículo 🛵',
      new.name || ' · ' || case new.vehicle when 'moto' then 'Moto' when 'bike' then 'Bicicleta' else 'Carro' end
        || coalesce(' ' || new.plate, '') || case when new.cnh_photo is distinct from old.cnh_photo then ' · nova foto da CNH' else '' end,
      jsonb_build_object('kind', 'courier_signup', 'url', '/admin')
    from public.profiles p where p.role = 'admin';
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';
select 'ok' as perfil_entregador;
