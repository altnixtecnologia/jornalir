-- Rollback de 20261213100000_cron_log_retention.sql (D5).
-- Remove o job e a função. Linhas de cron.job_run_details já apagadas NÃO voltam (histórico técnico);
-- os registros de auditoria das execuções (audit_events, entity_type 'cron_log_retention') permanecem.
-- Para só interromper sem rollback: select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'cron-log-retention'), active := false);
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'cron-log-retention';
end $$;
drop function if exists public.cron_log_retention(integer, integer, integer, integer, boolean);
