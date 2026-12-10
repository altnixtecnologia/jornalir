-- D5 (06/12/2026): retenção do histórico do pg_cron (cron.job_run_details). NÃO APLICADA.
-- Rollback: supabase/rollback/20261213100000_cron_log_retention.rollback.sql
--
-- Motivo (docs/MEDICAO-B-CONSUMO-20261206.md): cron.job_run_details é o maior gravador real do banco — 265 mil linhas,
-- ~48 MB, ~204 MB de WAL em 34 dias — e cresce ~5.760 linhas/dia (4 jobs de minuto + 2 diários). Nada o limpa hoje.
--
-- Política aprovada:
--   execuções com sucesso   (status = 'succeeded')  → mantidas 14 dias;
--   demais (falhas, interrompidas, sem fim registrado) → mantidas 365 dias (investigação).
-- Exclusão em lotes controlados (padrão 5.000 linhas × até 20 lotes = 100 mil por execução); o primeiro ciclo zera o
-- acúmulo em ~2 dias e depois cada execução remove ~5,8 mil linhas. Nada mais é apagado:
--   * NÃO toca em public.audit_events, auditorias financeiras/editoriais, net._http_response (o pg_net já mantém 6 h)
--     nem em cron.job (agendamentos);
--   * cada execução real grava UM registro em public.audit_events (entity_type 'cron_log_retention') com as contagens;
--   * modo simulação (p_dry_run) só conta, sem gravar nada.
-- Travas: limites mínimos (sucesso ≥ 7 dias, falhas ≥ 90 dias), lote 100–20.000, até 200 lotes; trava consultiva
-- impede duas execuções simultâneas. As linhas apagadas não voltam com o rollback (é só remoção de histórico técnico).
--
-- Job diário 'cron-log-retention' às 04:17 UTC (01:17 em Brasília; fora dos crons de 03:xx e 11:05 UTC),
-- criado DESATIVADO. Ativar só após decisão e simulação em produção:
--   select public.cron_log_retention(p_dry_run := true);              -- contagens, sem apagar
--   select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'cron-log-retention'), active := true);

create or replace function public.cron_log_retention(
  p_batch integer default 5000,
  p_max_batches integer default 20,
  p_success_days integer default 14,
  p_failure_days integer default 365,
  p_dry_run boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_success_cutoff timestamptz;
  v_failure_cutoff timestamptz;
  v_deleted integer;
  v_success_deleted bigint := 0;
  v_failure_deleted bigint := 0;
  v_batches integer := 0;
  v_result jsonb;
begin
  if p_success_days is null or p_success_days < 7 then raise exception 'cron_log_retention: p_success_days mínimo 7'; end if;
  if p_failure_days is null or p_failure_days < 90 then raise exception 'cron_log_retention: p_failure_days mínimo 90'; end if;
  if p_failure_days < p_success_days then raise exception 'cron_log_retention: falhas não podem ter retenção menor que sucessos'; end if;
  if p_batch is null or p_batch not between 100 and 20000 then raise exception 'cron_log_retention: p_batch entre 100 e 20000'; end if;
  if p_max_batches is null or p_max_batches not between 1 and 200 then raise exception 'cron_log_retention: p_max_batches entre 1 e 200'; end if;

  v_success_cutoff := now() - make_interval(days => p_success_days);
  v_failure_cutoff := now() - make_interval(days => p_failure_days);

  if p_dry_run then
    return jsonb_build_object(
      'dry_run', true,
      'success_days', p_success_days, 'failure_days', p_failure_days,
      'success_eligible', (select count(*) from cron.job_run_details d
                            where d.status = 'succeeded' and coalesce(d.end_time, d.start_time) < v_success_cutoff),
      'failure_eligible', (select count(*) from cron.job_run_details d
                            where d.status is distinct from 'succeeded' and coalesce(d.end_time, d.start_time) < v_failure_cutoff),
      'total_rows', (select count(*) from cron.job_run_details));
  end if;

  if not pg_try_advisory_xact_lock(hashtext('public.cron_log_retention')) then
    return jsonb_build_object('skipped', 'em_execucao');
  end if;

  -- Sucessos com mais de N dias, do mais antigo para o mais novo, em lotes.
  loop
    exit when v_batches >= p_max_batches;
    delete from cron.job_run_details d
     where d.runid in (select x.runid from cron.job_run_details x
                        where x.status = 'succeeded' and coalesce(x.end_time, x.start_time) < v_success_cutoff
                        order by x.runid limit p_batch);
    get diagnostics v_deleted = row_count;
    v_batches := v_batches + 1;
    v_success_deleted := v_success_deleted + v_deleted;
    exit when v_deleted < p_batch;
  end loop;

  -- Falhas e execuções sem sucesso com mais de 365 dias (no mesmo limite de lotes).
  loop
    exit when v_batches >= p_max_batches;
    delete from cron.job_run_details d
     where d.runid in (select x.runid from cron.job_run_details x
                        where x.status is distinct from 'succeeded' and coalesce(x.end_time, x.start_time) < v_failure_cutoff
                        order by x.runid limit p_batch);
    get diagnostics v_deleted = row_count;
    v_batches := v_batches + 1;
    v_failure_deleted := v_failure_deleted + v_deleted;
    exit when v_deleted < p_batch;
  end loop;

  v_result := jsonb_build_object(
    'success_deleted', v_success_deleted, 'failure_deleted', v_failure_deleted,
    'batches', v_batches, 'batch_size', p_batch, 'cap_reached', v_batches >= p_max_batches,
    'success_days', p_success_days, 'failure_days', p_failure_days,
    'success_cutoff', v_success_cutoff, 'failure_cutoff', v_failure_cutoff);

  insert into public.audit_events(user_id, entity_type, entity_id, action, metadata)
  values (null, 'cron_log_retention', gen_random_uuid(), 'purge', v_result);

  return v_result;
end;
$$;

revoke all on function public.cron_log_retention(integer, integer, integer, integer, boolean) from public, anon, authenticated;
comment on function public.cron_log_retention(integer, integer, integer, integer, boolean) is
  'D5: retenção de cron.job_run_details (sucesso 14 d, demais 365 d) em lotes; auditoria em audit_events. Só postgres/service.';

-- Um único job (sem duplicar se reaplicado), criado desativado.
do $$
declare v_job bigint;
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'cron-log-retention';
  v_job := cron.schedule('cron-log-retention', '17 4 * * *', 'select public.cron_log_retention();');
  perform cron.alter_job(job_id := v_job, active := false);
end $$;
