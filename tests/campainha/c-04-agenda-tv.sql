-- Agenda/Pauta TV por Broadcast privado (migration 20261214100000) — banco DESCARTÁVEL. Nunca rodar em produção.
-- Uso (raiz do repositório, banco vazio): psql -v ON_ERROR_STOP=1 -f tests/campainha/c-04-agenda-tv.sql
-- Cobre: 1 aviso por transação, sem conteúdo; instrução sem linhas não avisa; convivência com a campainha;
-- autorização do tópico; cliente não envia; desligamento emergencial (+ reaviso 1/min); rollback e reaplicação.
\set ON_ERROR_STOP on
set client_min_messages = warning;
\i tests/campainha/c-01-schema-descartavel.sql
-- Demais tabelas da Agenda/Pauta (mínimo para os gatilhos).
create table public.agenda_event_assignees(event_id uuid references public.agenda_events(id) on delete cascade, profile_id uuid, primary key(event_id, profile_id));
create table public.weekly_pauta_items(id uuid primary key default gen_random_uuid(), title text default 'Pauta privada');
create table public.pauta_week_overrides(week_start date primary key, note text);
create table public.event_coverages(id uuid primary key default gen_random_uuid(), event_id uuid);
create table public.event_coverage_members(coverage_id uuid, profile_id uuid, primary key(coverage_id, profile_id));
create table public.event_coverage_member_transfers(id uuid primary key default gen_random_uuid());
create table public.event_coverage_transfers(id uuid primary key default gen_random_uuid());
\i supabase/migrations/20261212100000_bell_private_signals.sql
\i supabase/migrations/20261214100000_agenda_tv_broadcast_signals.sql

create table public.t_result(n serial, label text, ok boolean);
create or replace function public.t_check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  insert into public.t_result(label, ok) values (p_label, coalesce(p_ok, false));
  if not coalesce(p_ok, false) then raise exception 'FALHOU: %', p_label; end if;
end $$;
create or replace function public.agenda_msgs() returns bigint language sql as $$
  select count(*) from realtime.messages where topic = 'staff-agenda' and event = 'changed' $$;

insert into public.profiles(id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000c');
insert into public.staff values ('00000000-0000-0000-0000-00000000000a');

-- A0 (06/12/2026): instaladas DESLIGADAS — nada é enviado, nenhum reaviso, entrada recusada; ligar é decisão separada.
truncate realtime.messages;
insert into public.weekly_pauta_items(title) values ('antes de ligar');
insert into public.admin_notifications default values;
select public.t_check((select count(*) = 0 from realtime.messages), 'A0 instaladas desligadas: nenhum aviso nem reaviso');
select public.t_check((select not enabled and updated_at = 'epoch' from public.agenda_signal_control)
  and (select not enabled from public.bell_signal_control), 'A0 controles nascem desligados');
update public.bell_signal_control set enabled = true where id = 1;
update public.agenda_signal_control set enabled = true where id = 1;
delete from public.weekly_pauta_items; delete from public.admin_notifications;

-- A1: uma gravação = 1 aviso privado, sem conteúdo.
truncate realtime.messages;
insert into public.weekly_pauta_items(title) values ('Segredo da pauta');
select public.t_check(public.agenda_msgs() = 1, 'A1 inserção gera 1 aviso');
select public.t_check((select private and extension = 'broadcast' and payload->>'t' = 'weekly_pauta_items' and (payload->>'v') = '1'
  and payload ? 'at' and payload::text not like '%Segredo%' from realtime.messages where topic = 'staff-agenda'), 'A1 privado, só tabela/horário, sem conteúdo');

-- A2: lote de 30 linhas = 1 aviso; transação com 3 tabelas = 1 aviso.
truncate realtime.messages;
insert into public.weekly_pauta_items(title) select 'x' || g from generate_series(1, 30) g;
select public.t_check(public.agenda_msgs() = 1, 'A2 lote de 30 linhas = 1 aviso');
truncate realtime.messages;
begin;
insert into public.agenda_events(id) values ('00000000-0000-0000-0000-0000000000e1');
insert into public.agenda_event_assignees values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a');
insert into public.event_coverages(event_id) values ('00000000-0000-0000-0000-0000000000e1');
commit;
select public.t_check(public.agenda_msgs() = 1, 'A2 transação com 3 tabelas = 1 aviso');
-- transações seguintes voltam a avisar (a marca é só da transação)
update public.event_coverages set event_id = null;
delete from public.agenda_event_assignees;
select public.t_check(public.agenda_msgs() = 3, 'A2 transações seguintes avisam de novo');

-- A3: UPDATE/DELETE que não alteram linha nenhuma não avisam.
truncate realtime.messages;
update public.weekly_pauta_items set title = 'y' where false;
delete from public.pauta_week_overrides where week_start = '2000-01-01';
select public.t_check(public.agenda_msgs() = 0, 'A3 instrução sem linhas não avisa');

-- A4: todas as 8 tabelas avisam.
truncate realtime.messages;
insert into public.pauta_week_overrides values (current_date, 'n');
insert into public.event_coverage_members values (gen_random_uuid(), gen_random_uuid());
insert into public.event_coverage_member_transfers default values;
insert into public.event_coverage_transfers default values;
update public.agenda_events set title = 'z';
insert into public.agenda_event_assignees values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a');
insert into public.event_coverages default values;
insert into public.weekly_pauta_items default values;
select public.t_check((select count(distinct payload->>'t') = 8 from realtime.messages where topic = 'staff-agenda'), 'A4 as 8 tabelas avisam');
select public.t_check((select count(*) = 24 from pg_trigger where tgname like '%\_agenda\_signal\_%' and not tgisinternal), 'A4 24 gatilhos de instrução');

-- A5: convive com a campainha (convite continua indo ao tópico pessoal).
truncate realtime.messages;
insert into public.agenda_event_invitees(event_id, profile_id) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a');
select public.t_check((select count(*) = 1 from realtime.messages where topic = 'staff-user:00000000-0000-0000-0000-00000000000a'), 'A5 campainha intacta');

-- A6: autorização do tópico.
truncate realtime.messages;
insert into public.weekly_pauta_items default values;
create or replace function pg_temp.can_join(p_sub text, p_topic text) returns boolean language plpgsql as $$
declare v boolean; begin
  perform set_config('request.jwt.claim.sub', p_sub, true); perform set_config('realtime.topic', p_topic, true);
  set local role authenticated;
  select exists(select 1 from realtime.messages) into v;
  reset role; return v; end $$;
begin; select public.t_check(pg_temp.can_join('00000000-0000-0000-0000-00000000000a', 'staff-agenda'), 'A6 equipe entra em staff-agenda'); commit;
begin; select public.t_check(not pg_temp.can_join('00000000-0000-0000-0000-00000000000c', 'staff-agenda'), 'A6 perfil sem equipe NÃO entra'); commit;
begin; select public.t_check(not pg_temp.can_join('', 'staff-agenda'), 'A6 sem sessão NÃO entra'); commit;
update public.profiles set active = false where id = '00000000-0000-0000-0000-00000000000a';
begin; select public.t_check(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a', 'staff-agenda'), 'A6 perfil desativado perde o canal'); commit;
update public.profiles set active = true where id = '00000000-0000-0000-0000-00000000000a';

-- A7: cliente não envia nem chama o envio interno.
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  set local role authenticated;
  begin
    insert into realtime.messages(topic, extension, payload, event, private) values ('staff-agenda', 'broadcast', '{}', 'changed', true);
    perform public.t_check(false, 'A7 cliente conseguiu inserir');
  exception when insufficient_privilege then null; end;
  begin
    perform public.agenda_signal_send('weekly_pauta_items');
    perform public.t_check(false, 'A7 cliente chamou agenda_signal_send');
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.agenda_signal_control;
    perform public.t_check(false, 'A7 cliente leu a tabela de controle');
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
select public.t_check(true, 'A7 cliente não insere, não envia, não lê o controle');

-- A8: desligamento emergencial independente da campainha.
truncate realtime.messages;
update public.agenda_signal_control set enabled = false where id = 1;
select public.t_check((select count(*) = 1 from realtime.messages where topic = 'staff-agenda' and event = 'control' and payload->>'enabled' = 'false'), 'A8 desligar envia control');
truncate realtime.messages;
insert into public.weekly_pauta_items default values;
insert into public.weekly_pauta_items default values;
select public.t_check(public.agenda_msgs() = 0, 'A8 desligado não envia changed');
select public.t_check((select count(*) = 0 from realtime.messages where event = 'control'), 'A8 reaviso respeita 1/min');
update public.agenda_signal_control set last_off_notice_at = now() - interval '2 minutes';
insert into public.weekly_pauta_items default values;
select public.t_check((select count(*) = 1 from realtime.messages where event = 'control' and topic = 'staff-agenda'), 'A8 reaviso após 1 min');
begin; select public.t_check(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a', 'staff-agenda'), 'A8 desligado recusa entrada'); commit;
truncate realtime.messages;
insert into public.admin_notifications default values;
select public.t_check((select count(*) = 1 from realtime.messages where topic = 'staff-bell'), 'A8 campainha segue ligada');
update public.agenda_signal_control set enabled = true where id = 1;
truncate realtime.messages;
insert into public.weekly_pauta_items default values;
select public.t_check(public.agenda_msgs() = 1, 'A8 religar volta a enviar');

-- A9: falha do Realtime não derruba a gravação.
alter table realtime.messages rename to messages_off;
insert into public.weekly_pauta_items(title) values ('grava mesmo sem realtime');
alter table realtime.messages_off rename to messages;
select public.t_check(exists(select 1 from public.weekly_pauta_items where title = 'grava mesmo sem realtime'), 'A9 gravação preservada com Realtime indisponível');

-- A10: rollback limpa tudo e não toca na campainha; reaplicação volta a funcionar.
\i supabase/rollback/20261214100000_agenda_tv_broadcast_signals.rollback.sql
select public.t_check((select count(*) = 0 from pg_trigger where tgname like '%\_agenda\_signal\_%' and not tgisinternal), 'A10 rollback remove gatilhos');
select public.t_check(to_regclass('public.agenda_signal_control') is null and to_regprocedure('public.agenda_signal_send(text)') is null, 'A10 rollback remove controle e funções');
select public.t_check(not exists(select 1 from pg_policy where polname = 'agenda_signals_staff_read'), 'A10 rollback remove política');
truncate realtime.messages;
insert into public.weekly_pauta_items default values;
select public.t_check(public.agenda_msgs() = 0, 'A10 sem avisos após rollback');
select public.t_check(exists(select 1 from pg_trigger where tgname = 'agenda_events_bell_signal_upd'), 'A10 campainha preservada');
\i supabase/migrations/20261214100000_agenda_tv_broadcast_signals.sql
\i supabase/migrations/20261214100000_agenda_tv_broadcast_signals.sql
truncate realtime.messages;
insert into public.weekly_pauta_items default values;
select public.t_check((select count(*) = 0 from realtime.messages where topic = 'staff-agenda'), 'A10 reinstalação nasce desligada: sem aviso nem reaviso');
begin; select public.t_check(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a', 'staff-agenda'), 'A10 reinstalação desligada recusa entrada'); commit;
update public.agenda_signal_control set enabled = true where id = 1;
truncate realtime.messages;
insert into public.weekly_pauta_items default values;
select public.t_check(public.agenda_msgs() = 1, 'A10 reaplicação (2x, idempotente) volta a avisar após ligar');

select count(*) filter (where ok) || '/' || count(*) || ' OK' as resultado from public.t_result;
