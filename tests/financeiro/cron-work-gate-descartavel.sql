-- Banco DESCARTÁVEL: stubs mínimos de vault/net/tabelas; confere que sem trabalho não há chamada HTTP. Dados fictícios.
do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if; end $$;
create schema vault; create schema net; create schema altnix_operational;
create table vault.decrypted_secrets(name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('edition_materias_cron_secret', repeat('s', 40));
create table net.calls(id bigserial primary key, url text);
create function net.http_get(url text, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into net.calls(url) values (url) returning id $$;
create table altnix_operational.service_binding(service_id uuid, enabled boolean);
create table altnix_operational.service_outbox(event_id uuid, delivered_at timestamptz);
create table public.receivables(id uuid, status text);
create table public.receivable_receipts(id uuid, receivable_id uuid, received_at timestamptz, reversed_at timestamptz);
create table public.customer_notification_dispatches(id uuid, event_type text, entity_id uuid, status text, attempts int, max_attempts int);
create table public.finance_telegram_dispatches(event_key text, status text, attempts int);
\i supabase/migrations/20261215120000_altnix_service_finance_cron_work_gate.sql
create table t(n int, label text, ok boolean);
insert into t select 1, 'sem trabalho: retorna null', public.invoke_altnix_service_finance_cron() is null;
insert into t select 2, 'sem trabalho: 0 chamadas HTTP', (select count(*) from net.calls) = 0;
insert into public.receivables values (gen_random_uuid(), 'paid'), (gen_random_uuid(), 'cancelled');
insert into t select 3, 'títulos pagos/cancelados não contam', public.invoke_altnix_service_finance_cron() is null;
insert into altnix_operational.service_binding values (gen_random_uuid(), false);
insert into altnix_operational.service_outbox values (gen_random_uuid(), now());
insert into t select 4, 'vínculo desligado e fila entregue não contam', public.invoke_altnix_service_finance_cron() is null and (select count(*) from net.calls) = 0;
insert into public.receivables values (gen_random_uuid(), 'partially_paid');
insert into t select 5, 'saldo parcial em aberto: chama a rota', public.invoke_altnix_service_finance_cron() is not null;
delete from public.receivables where status = 'partially_paid';
insert into altnix_operational.service_outbox values (gen_random_uuid(), null);
insert into t select 6, 'fila pendente: chama a rota', public.invoke_altnix_service_finance_cron() is not null;
delete from altnix_operational.service_outbox where delivered_at is null;
update altnix_operational.service_binding set enabled = true;
insert into t select 7, 'vínculo habilitado: chama a rota', public.invoke_altnix_service_finance_cron() is not null;
insert into t select 8, 'exatamente 3 chamadas', (select count(*) from net.calls) = 3;
update altnix_operational.service_binding set enabled = false;
insert into public.receivable_receipts values (gen_random_uuid(), gen_random_uuid(), now() - interval '10 days', null);
insert into public.customer_notification_dispatches values (gen_random_uuid(), 'overdue', gen_random_uuid(), 'pending', 3, 3);
insert into public.finance_telegram_dispatches values ('overdue:x', 'failed', 3);
insert into t select 11, 'recibo antigo, fila esgotada e Telegram no limite não contam', public.invoke_altnix_service_finance_cron() is null;
insert into public.receivable_receipts values ((select gen_random_uuid()), gen_random_uuid(), now() - interval '1 day', null);
insert into t select 12, 'recibo recente sem aviso: chama a rota', public.invoke_altnix_service_finance_cron() is not null;
insert into public.customer_notification_dispatches select gen_random_uuid(), 'receipt_available', rr.id, 'accepted', 1, 3 from public.receivable_receipts rr where rr.received_at > now() - interval '2 days';
insert into t select 13, 'recibo já avisado não conta', public.invoke_altnix_service_finance_cron() is null;
insert into public.customer_notification_dispatches values (gen_random_uuid(), 'due_soon', gen_random_uuid(), 'pending', 1, 3);
insert into t select 14, 'aviso pendente com tentativas: chama a rota', public.invoke_altnix_service_finance_cron() is not null;
delete from public.customer_notification_dispatches where event_type = 'due_soon';
insert into public.finance_telegram_dispatches values ('overdue:y', 'failed', 1);
insert into t select 15, 'Telegram com falha dentro do limite: chama a rota', public.invoke_altnix_service_finance_cron() is not null;
delete from public.finance_telegram_dispatches where event_key = 'overdue:y';
update altnix_operational.service_binding set enabled = true;
insert into t select 9, 'sem execução para anon/authenticated',
  not has_function_privilege('authenticated', 'public.invoke_altnix_service_finance_cron()', 'execute')
  and not has_function_privilege('anon', 'public.altnix_service_finance_has_work()', 'execute');
\i supabase/rollback/20261215120000_altnix_service_finance_cron_work_gate.rollback.sql
delete from altnix_operational.service_binding;
insert into t select 10, 'rollback: volta a chamar sempre', public.invoke_altnix_service_finance_cron() is not null
  and to_regprocedure('public.altnix_service_finance_has_work()') is null;
select string_agg(case when ok then 'OK ' else 'FALHOU ' end || n || ' ' || label, E'\n' order by n) from t;
select count(*) filter (where ok) || '/' || count(*) || ' OK' from t;
