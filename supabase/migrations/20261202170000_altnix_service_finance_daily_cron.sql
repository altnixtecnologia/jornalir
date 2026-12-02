-- Rotina financeira diária (/api/cron/altnix-service-finance): acionador único no pg_cron (autorizado em 02/12/2026).
-- Comprovado antes: nenhum pg_cron, função SQL, cron da Vercel ou workflow do n8n acionava a rota
-- (altnix_operational.finance_daily_progress vazio). Reaproveita pg_cron + pg_net + Vault, como invoke_edition_materias_cron.
--
-- Autenticação: a rota exige "Bearer <CRON_SECRET>". O CRON_SECRET da Vercel é "sensível" (ilegível); o mesmo valor já está
-- no Vault como 'edition_materias_cron_secret' (as rotas edition-materias e agenda-telegram também validam CRON_SECRET e
-- responderam 200 às chamadas autenticadas com ele). O segredo não é copiado nem exposto.
--
-- Efeitos da chamada (todos protegidos pelas travas já existentes; esta migration não liga nenhuma):
--   * avaliação de serviços e entrega ao Informativo só com JORNALIR_SERVICE_FINANCE_WORKER_ENABLED=true (hoje false);
--   * WhatsApp ao cliente só com WHATSAPP_AUTOMATIC_FINANCE_ENABLED e demais chaves (ausentes);
--   * Telegram financeiro só com FINANCE_TELEGRAM_ENABLED (ausente); lembretes só com FINANCE_PARTIAL_REMINDERS_ENABLED (ausente).
-- Idempotência: a RPC diária usa trava consultiva e progresso do dia; despachos têm chaves únicas.
-- Registro: cron.job_run_details (execução) e net._http_response (resposta da rota).
-- Horário: 11:05 UTC = 08:05 em Brasília (sem conflito com os jobs de minuto, nem com os crons das 03:xx UTC).
-- O job é criado DESATIVADO; a ativação é feita depois da validação (cron.alter_job ... active := true).

create or replace function public.invoke_altnix_service_finance_cron()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  bearer text;
  request_id bigint;
begin
  select decrypted_secret into bearer from vault.decrypted_secrets
   where name = 'edition_materias_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Rotina financeira diária sem segredo no Vault (edition_materias_cron_secret).';
  end if;
  select net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/altnix-service-finance',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 60000
  ) into request_id;
  return request_id;
end;
$$;

revoke all on function public.invoke_altnix_service_finance_cron() from public, anon, authenticated;

-- Um único job (sem duplicar se reaplicado), criado desativado.
do $$
declare v_job bigint;
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'altnix-service-finance-daily';
  v_job := cron.schedule('altnix-service-finance-daily', '5 11 * * *', 'select public.invoke_altnix_service_finance_cron();');
  perform cron.alter_job(job_id := v_job, active := false);
end $$;
