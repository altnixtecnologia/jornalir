-- Rollback de 20261215120000: volta a chamar a rota todos os dias (definição de 20261202170000). Não toca no job.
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
drop function if exists public.altnix_service_finance_has_work();
