-- D5 — retenção de cron.job_run_details (migration 20261213100000) em banco DESCARTÁVEL. Nunca rodar em produção.
-- Uso (raiz do repositório, banco vazio): psql -v ON_ERROR_STOP=1 -f tests/security/cron-log-retention-assertions.sql
-- Cobre: simulação sem escrita; 14 d para sucesso e 365 d para demais; lotes e limite por execução; auditoria
-- preservada e registrada; travas de parâmetros; permissões; job criado desativado e não duplicado; rollback.
\set ON_ERROR_STOP on
set client_min_messages = warning;
create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;

-- Espelho mínimo do pg_cron (colunas de cron.job_run_details iguais às do pg_cron 1.6).
create schema cron;
create table cron.job(jobid bigserial primary key, schedule text, command text, jobname text, active boolean default true);
create table cron.job_run_details(jobid bigint, runid bigserial primary key, job_pid integer, database text, username text,
  command text, status text, return_message text, start_time timestamptz, end_time timestamptz);
create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  insert into cron.job(schedule, command, jobname) values (p_schedule, p_command, p_name) returning jobid $$;
create function cron.unschedule(p_job bigint) returns boolean language sql as $$ delete from cron.job where jobid = p_job returning true $$;
create function cron.alter_job(job_id bigint, active boolean) returns void language sql as $$ update cron.job set active = alter_job.active where jobid = job_id $$;

create table public.profiles(id uuid primary key);
create table public.audit_events(id uuid primary key default gen_random_uuid(), user_id uuid references public.profiles(id),
  entity_type text not null, entity_id uuid not null, action text not null, metadata jsonb not null default '{}', created_at timestamptz not null default now());
insert into public.audit_events(entity_type, entity_id, action, created_at)
  select 'article', gen_random_uuid(), 'publish', now() - interval '800 days' from generate_series(1, 50);

create table public.t_result(n serial, label text, ok boolean);
create or replace function public.t_check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  insert into public.t_result(label, ok) values (p_label, coalesce(p_ok, false));
  if not coalesce(p_ok, false) then raise exception 'FALHOU: %', p_label; end if;
end $$;

-- Massa: 12.000 sucessos antigos (20 d), 300 sucessos recentes (10 d), falhas de 100 d e de 400 d, execução sem fim de 400 d.
insert into cron.job_run_details(jobid, status, start_time, end_time)
  select 1, 'succeeded', now() - interval '20 days', now() - interval '20 days' from generate_series(1, 12000);
insert into cron.job_run_details(jobid, status, start_time, end_time)
  select 1, 'succeeded', now() - interval '10 days', now() - interval '10 days' from generate_series(1, 300);
insert into cron.job_run_details(jobid, status, start_time, end_time)
  select 2, 'failed', now() - interval '100 days', now() - interval '100 days' from generate_series(1, 16);
insert into cron.job_run_details(jobid, status, start_time, end_time)
  select 2, 'failed', now() - interval '400 days', now() - interval '400 days' from generate_series(1, 5);
insert into cron.job_run_details(jobid, status, start_time, end_time) values (3, 'running', now() - interval '400 days', null);
insert into cron.job_run_details(jobid, status, start_time, end_time) values (3, 'succeeded', now() - interval '6 days', now() - interval '6 days');

\i supabase/migrations/20261213100000_cron_log_retention.sql

-- R1: job criado desativado, comando correto.
select public.t_check((select count(*) = 1 and bool_and(not active) and bool_and(command = 'select public.cron_log_retention();')
  and bool_and(schedule = '17 4 * * *') from cron.job where jobname = 'cron-log-retention'), 'R1 job único, desativado, 04:17 UTC');

-- R2: simulação conta e não grava nada.
do $$ declare r jsonb; begin
  r := public.cron_log_retention(p_dry_run := true);
  perform public.t_check((r->>'success_eligible')::int = 12000 and (r->>'failure_eligible')::int = 6, 'R2 simulação: 12000 sucessos e 6 demais elegíveis');
end $$;
select public.t_check((select count(*) from cron.job_run_details) = 12323, 'R2 simulação não apaga');
select public.t_check((select count(*) from public.audit_events where entity_type = 'cron_log_retention') = 0, 'R2 simulação não audita');

-- R3: travas de parâmetros.
do $$ begin
  begin perform public.cron_log_retention(p_success_days := 3); perform public.t_check(false, 'R3 sucesso < 7 d aceito');
  exception when raise_exception then null; end;
  begin perform public.cron_log_retention(p_failure_days := 30); perform public.t_check(false, 'R3 falha < 90 d aceito');
  exception when raise_exception then null; end;
  begin perform public.cron_log_retention(p_batch := 1000000); perform public.t_check(false, 'R3 lote enorme aceito');
  exception when raise_exception then null; end;
  begin perform public.cron_log_retention(p_success_days := 200, p_failure_days := 100); perform public.t_check(false, 'R3 falha < sucesso aceito');
  exception when raise_exception then null; end;
end $$;
select public.t_check(true, 'R3 parâmetros perigosos recusados');
select public.t_check((select count(*) from cron.job_run_details) = 12323, 'R3 nada apagado nas recusas');

-- R4: limite por execução: lote 1000 × 5 lotes = 5000 sucessos; falhas aguardam a próxima execução.
do $$ declare r jsonb; begin
  r := public.cron_log_retention(p_batch := 1000, p_max_batches := 5);
  perform public.t_check((r->>'success_deleted')::int = 5000 and (r->>'failure_deleted')::int = 0 and (r->>'cap_reached')::boolean, 'R4 limite de lotes respeitado');
end $$;
select public.t_check((select min(runid) from cron.job_run_details where status = 'succeeded' and end_time < now() - interval '14 days') = 5001, 'R4 apaga do mais antigo');

-- R5: execução padrão termina o acúmulo e respeita as retenções.
do $$ declare r jsonb; begin
  r := public.cron_log_retention();
  perform public.t_check((r->>'success_deleted')::int = 7000 and (r->>'failure_deleted')::int = 6 and not (r->>'cap_reached')::boolean, 'R5 padrão: 7000 sucessos + 6 demais');
end $$;
select public.t_check((select count(*) from cron.job_run_details where status = 'succeeded') = 301, 'R5 sucessos de até 14 d preservados');
select public.t_check((select count(*) from cron.job_run_details where status = 'failed') = 16, 'R5 falhas de 100 d preservadas (365 d)');
select public.t_check(not exists(select 1 from cron.job_run_details where start_time < now() - interval '365 days'), 'R5 nada com mais de 365 d');

-- R6: auditoria: 1 registro por execução real; auditoria antiga intocada.
select public.t_check((select count(*) from public.audit_events where entity_type = 'cron_log_retention' and action = 'purge') = 2, 'R6 1 registro de auditoria por execução');
select public.t_check((select sum((metadata->>'success_deleted')::int) from public.audit_events where entity_type = 'cron_log_retention') = 12000, 'R6 auditoria com as contagens');
select public.t_check((select count(*) from public.audit_events where entity_type = 'article') = 50, 'R6 auditoria antiga (800 d) preservada');
select public.t_check((select count(*) from cron.job) = 1, 'R6 agendamentos intocados');

-- R7: execução sem nada a apagar continua auditada e não falha.
do $$ declare r jsonb; begin
  r := public.cron_log_retention();
  perform public.t_check((r->>'success_deleted')::int = 0 and (r->>'batches')::int = 2, 'R7 execução vazia');
end $$;

-- R8: permissões: só o dono (postgres/cron) executa.
select public.t_check(not has_function_privilege('anon', 'public.cron_log_retention(integer,integer,integer,integer,boolean)', 'execute'), 'R8 anon não executa');
select public.t_check(not has_function_privilege('authenticated', 'public.cron_log_retention(integer,integer,integer,integer,boolean)', 'execute'), 'R8 authenticated não executa');
select public.t_check((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where proname = 'cron_log_retention'), 'R8 security definer com search_path vazio');

-- R9: reaplicar não duplica o job; rollback remove job e função e preserva auditoria.
\i supabase/migrations/20261213100000_cron_log_retention.sql
select public.t_check((select count(*) from cron.job where jobname = 'cron-log-retention') = 1, 'R9 reaplicação não duplica');
\i supabase/rollback/20261213100000_cron_log_retention.rollback.sql
select public.t_check(not exists(select 1 from cron.job where jobname = 'cron-log-retention'), 'R9 rollback remove o job');
select public.t_check(to_regprocedure('public.cron_log_retention(integer,integer,integer,integer,boolean)') is null, 'R9 rollback remove a função');
select public.t_check((select count(*) from public.audit_events where entity_type = 'cron_log_retention') = 3, 'R9 auditoria das execuções preservada');

select count(*) filter (where ok) || '/' || count(*) || ' OK' as resultado from public.t_result;
