-- Reverte o agendamento preparado da entrega de PDF assinado. Não apaga linhas da fila (outbox) nem auditoria.
do $$ begin
  if exists (select 1 from cron.job where jobname = 'contract-signature-delivery') then
    perform cron.unschedule('contract-signature-delivery');
  end if;
end $$;
drop function if exists public.invoke_contract_signature_delivery_cron();
drop function if exists public.contract_signature_delivery_work_pending();
drop function if exists public.requeue_failed_contract_signature_deliveries(integer);
