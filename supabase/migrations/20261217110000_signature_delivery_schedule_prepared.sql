-- Entrega automática do PDF assinado por e-mail: agendamento PREPARADO, NÃO ATIVO (17/12/2026).
-- Não aplicar em produção sem autorização. Esta migration NÃO ativa a entrega:
--   * o job pg_cron é criado e imediatamente DESATIVADO (active=false);
--   * a rota segue protegida por SIGNATURE_DELIVERY_ENABLED (ausente => responde enabled:false sem processar nada);
--   * o segredo da chamada fica no Vault (contract_signature_cron_secret) e precisa ser cadastrado pelo proprietário.
-- Duplicidade: fila com índice único por (modalidade, canal, convite); claim com FOR UPDATE SKIP LOCKED;
-- "uncertain" nunca volta para a fila. Reprocessam-se apenas falhas DEFINITIVAS (o provedor recusou: nada foi enviado),
-- no máximo 3 tentativas, com espera crescente.

create or replace function public.requeue_failed_contract_signature_deliveries(p_max_attempts integer default 3)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  with changed as (
    update public.contract_signature_delivery_outbox
       set status = 'pending', updated_at = now(),
           last_error = left('Reenfileirada após falha definitiva: ' || coalesce(last_error, ''), 350)
     where status = 'failed'
       and attempts < least(greatest(coalesce(p_max_attempts, 1), 1), 10)
       and updated_at < now() - (interval '10 minutes' * attempts)
    returning id, modality, channel, attempts
  ), audit as (
    insert into public.audit_events(user_id, entity_type, entity_id, action, metadata)
    select null, 'contract_signature_delivery', id, 'signature_notification_requeued',
           jsonb_build_object('modality', modality, 'channel', channel, 'attempts', attempts)
      from changed
  )
  select count(*) into v_count from changed;
  return v_count;
end $$;
revoke all on function public.requeue_failed_contract_signature_deliveries(integer) from public, anon, authenticated;
grant execute on function public.requeue_failed_contract_signature_deliveries(integer) to service_role;

-- Há trabalho? (barato; evita chamar a rota quando a fila está vazia)
create or replace function public.contract_signature_delivery_work_pending()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.contract_signature_delivery_outbox
     where status = 'pending'
        or (status = 'sending' and claimed_at < now() - interval '15 minutes')
        or (status = 'failed' and attempts < 3 and updated_at < now() - (interval '10 minutes' * attempts))
  );
$$;
revoke all on function public.contract_signature_delivery_work_pending() from public, anon, authenticated;

create or replace function public.invoke_contract_signature_delivery_cron()
returns void language plpgsql security definer set search_path = '' as $fn$
declare bearer text;
begin
  if not public.contract_signature_delivery_work_pending() then return; end if;
  select decrypted_secret into bearer from vault.decrypted_secrets
   where name = 'contract_signature_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Cron de entrega de assinaturas nao configurado no Vault.';
  end if;
  perform net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/contract-signatures',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 20000
  );
end $fn$;
revoke all on function public.invoke_contract_signature_delivery_cron() from public, anon, authenticated;

do $schedule$
declare v_job bigint;
begin
  if not exists (select 1 from cron.job where jobname = 'contract-signature-delivery') then
    v_job := cron.schedule('contract-signature-delivery', '*/5 * * * *', 'select public.invoke_contract_signature_delivery_cron();');
  else
    select jobid into v_job from cron.job where jobname = 'contract-signature-delivery';
  end if;
  -- Criado INATIVO. Ativação futura (decisão do proprietário): select cron.alter_job(<jobid>, active := true);
  perform cron.alter_job(v_job, active := false);
end $schedule$;
