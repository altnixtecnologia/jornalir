-- Custo local (banco descartável, PG18, Windows): gatilhos ligados x desligados e verificação de entrada no canal.
\timing off
create or replace function pg_temp.bench(p_n int) returns numeric language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); begin
  for i in 1..p_n loop insert into public.admin_notifications(title) values ('b'); end loop;
  return round(extract(epoch from clock_timestamp()-t0)*1000000/p_n, 1); end $$;
create or replace function pg_temp.bench_upd(p_n int) returns numeric language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); r record; c int := 0; begin
  for r in select id from public.admin_notifications where read_at is null limit p_n loop
    update public.admin_notifications set read_at=now() where id=r.id; c := c+1; end loop;
  return round(extract(epoch from clock_timestamp()-t0)*1000000/greatest(c,1), 1); end $$;
truncate realtime.messages; truncate public.admin_notifications;
select pg_temp.bench(500) as aquecimento_us;
alter table public.admin_notifications disable trigger user;
truncate public.admin_notifications;
select pg_temp.bench(3000) as insert_sem_gatilho_us, pg_temp.bench_upd(3000) as update_sem_gatilho_us;
alter table public.admin_notifications enable trigger user;
truncate public.admin_notifications; truncate realtime.messages;
select pg_temp.bench(3000) as insert_com_gatilho_us, pg_temp.bench_upd(3000) as update_com_gatilho_us;
select count(*) as avisos_gravados, pg_size_pretty(pg_total_relation_size('realtime.messages')) as tamanho, round(avg(pg_column_size(payload))) as bytes_payload from realtime.messages;
-- update que não muda read_at (edição de título): custo do gatilho que não envia
create or replace function pg_temp.bench_noop(p_n int) returns numeric language plpgsql as $$
declare t0 timestamptz := clock_timestamp(); r record; c int := 0; begin
  for r in select id from public.admin_notifications limit p_n loop
    update public.admin_notifications set title='t2' where id=r.id; c := c+1; end loop;
  return round(extract(epoch from clock_timestamp()-t0)*1000000/greatest(c,1), 1); end $$;
select pg_temp.bench_noop(3000) as update_irrelevante_com_gatilho_us;
alter table public.admin_notifications disable trigger user;
select pg_temp.bench_noop(3000) as update_irrelevante_sem_gatilho_us;
alter table public.admin_notifications enable trigger user;
-- Verificação de entrada no canal (o Realtime consulta realtime.messages com o JWT e o tópico; 6.000 linhas presentes)
begin;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', true), set_config('realtime.topic','staff-user:00000000-0000-0000-0000-00000000000a', true);
set local role authenticated;
explain (analyze, buffers, costs off, summary on) select 1 from realtime.messages where extension='broadcast' limit 1;
rollback;
