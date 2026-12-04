-- Cenários do P0 (após aplicar 20261209100000). Banco DESCARTÁVEL; a chamada HTTP é simulada em net.calls.
\set ON_ERROR_STOP 1
create or replace function t_reset() returns void language sql as $$
  truncate notification_events, notification_deliveries, notification_devices, notification_preferences, site_push_deliveries,
    native_push_devices, native_push_deliveries, agenda_events, agenda_event_invitees, agenda_event_assignees,
    event_coverages, event_coverage_members, site_request_telegram_dispatches, profiles, staff_memberships, net.calls;
  update push_worker_kicks set last_kick_at = 'epoch';
$$;
create or replace function t_ok(cond boolean, label text) returns void language plpgsql as $$
begin if not cond then raise exception 'FALHOU: %', label; end if; raise notice 'ok  %', label; end $$;
create or replace function t_calls() returns bigint language sql as $$ select count(*) from net.calls $$;
-- Inserções de preparo como a rota (service_role) para não acionar a campainha durante o setup.
create or replace function t_as_route() returns void language sql as $$ select set_config('request.jwt.claims','{"role":"service_role"}',true) $$;

-- ===== S0: nada pendente
begin; select t_reset(); select t_ok(not push_work_pending(),'S0 nada pendente => falso');
select invoke_agenda_telegram_cron(); select t_ok(t_calls()=0,'S0 cron não chama a rota'); commit;

-- ===== S1: portal (Web Push)
begin; select t_reset(); select t_as_route();
insert into notification_events(id,app_kind,kind) values ('11111111-1111-4111-8111-111111111111','site','ordinary');
insert into site_push_deliveries(event_id) values ('11111111-1111-4111-8111-111111111111');
select t_ok(push_work_pending(),'S1 entrega do portal pendente => verdadeiro (defeito corrigido)');
select invoke_agenda_telegram_cron(); select t_ok(t_calls()=1,'S1 cron chama a rota 1 vez');
update notification_events set scheduled_at=now()+interval '30 minutes';
select t_ok(not push_work_pending(),'S1 horário programado futuro => falso (respeita agendamento)');
update notification_events set kind='urgent', scheduled_at=now()-interval '2 hours';
select t_ok(not push_work_pending(),'S1 urgente vencido há >1h => falso (mesmo prazo do claim)');
update notification_events set kind='ordinary', scheduled_at=now()-interval '2 hours'; update site_push_deliveries set status='sent';
select t_ok(not push_work_pending(),'S1 entrega já enviada => falso');
rollback;

-- ===== S2: aplicativos (nativo)
begin; select t_reset(); select t_as_route();
insert into native_push_devices(id) values ('22222222-2222-4222-8222-222222222222');
insert into notification_events(id,app_kind,kind) values ('33333333-3333-4333-8333-333333333333','site','ordinary');
select t_ok(push_work_pending(),'S2 evento do portal sem entrega nativa para aparelho elegível => verdadeiro');
insert into native_push_deliveries(event_id,device_id,status) values ('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','sent');
select t_ok(not push_work_pending(),'S2 entrega nativa já criada e enviada => falso');
update native_push_deliveries set status='pending';
select t_ok(push_work_pending(),'S2 entrega nativa pendente => verdadeiro');
delete from native_push_deliveries; update native_push_devices set geo_mode='cities', geo_city_ids=array[gen_random_uuid()];
update notification_events set geo_scope='city', geo_locality_id=gen_random_uuid();
select t_ok(not push_work_pending(),'S2 aparelho de outra cidade => falso (mesma regra geográfica do claim)');
update native_push_devices set geo_mode='all', ordinary_enabled=false;
select t_ok(not push_work_pending(),'S2 aparelho sem notícias comuns => falso');
rollback;

-- ===== S3: equipe (Web Push do sistema)
begin; select t_reset(); select t_as_route();
insert into profiles(id) values ('44444444-4444-4444-8444-444444444444'); insert into staff_memberships values ('44444444-4444-4444-8444-444444444444');
insert into notification_devices(id,profile_id,app_kind) values ('55555555-5555-4555-8555-555555555555','44444444-4444-4444-8444-444444444444','sistema');
insert into notification_preferences(profile_id,app_kind) values ('44444444-4444-4444-8444-444444444444','sistema');
insert into notification_events(id,app_kind,kind,target_profile_id) values ('66666666-6666-4666-8666-666666666666','sistema','agenda','44444444-4444-4444-8444-444444444444');
select t_ok(push_work_pending(),'S3 aviso da equipe sem entrega => verdadeiro');
update notification_preferences set agenda_enabled=false;
select t_ok(not push_work_pending(),'S3 preferência de agenda desligada => falso (não fica chamando à toa)');
update notification_preferences set agenda_enabled=true; update notification_events set scheduled_at=now()-interval '11 minutes';
select t_ok(not push_work_pending(),'S3 aviso de agenda com >10 min => falso (mesmo prazo da rota)');
update notification_events set scheduled_at=now();
insert into notification_deliveries(event_id,device_id,status) values ('66666666-6666-4666-8666-666666666666','55555555-5555-4555-8555-555555555555','sent');
select t_ok(not push_work_pending(),'S3 entrega já reservada => falso (sem duplicar)');
delete from notification_deliveries; update profiles set active=false;
select t_ok(not push_work_pending(),'S3 perfil inativo => falso');
rollback;

-- ===== S4: convites da agenda
begin; select t_reset(); select t_as_route();
insert into profiles(id) values ('44444444-4444-4444-8444-444444444444'); insert into staff_memberships values ('44444444-4444-4444-8444-444444444444');
insert into agenda_events(id,event_date,start_time) values ('77777777-7777-4777-8777-777777777777',(now() at time zone 'America/Sao_Paulo')::date+1,'10:00');
insert into agenda_event_invitees(event_id,profile_id) values ('77777777-7777-4777-8777-777777777777','44444444-4444-4444-8444-444444444444');
select t_ok(push_work_pending(),'S4 convite pendente sem aviso => verdadeiro');
insert into notification_events(app_kind,kind,target_profile_id,dedupe_key,created_at) values ('sistema','agenda','44444444-4444-4444-8444-444444444444',
  'agenda:invite:77777777-7777-4777-8777-777777777777:44444444-4444-4444-8444-444444444444:'||now()::text, clock_timestamp());
select t_ok(not push_work_pending(),'S4 aviso do convite já gerado => falso (deduplicado)');
update agenda_event_invitees set invited_at=clock_timestamp()+interval '1 second';
select t_ok(push_work_pending(),'S4 novo convite (reconvite) => verdadeiro');
update agenda_events set event_date=(now() at time zone 'America/Sao_Paulo')::date-1;
select t_ok(not push_work_pending(),'S4 reunião já passou => falso');
rollback;

-- ===== S5: lembrete de cobertura
begin; select t_reset(); select t_as_route();
insert into agenda_events(id,event_date,start_time) select '88888888-8888-4888-8888-888888888888', x::date, x::time
  from (select (now() at time zone 'America/Sao_Paulo') + interval '55 minutes' as x) s;
insert into event_coverages(event_id,attendance_owner_id,audible_minutes) values ('88888888-8888-4888-8888-888888888888','44444444-4444-4444-8444-444444444444',60);
select t_ok(push_work_pending(),'S5 cobertura: janela do lembrete sonoro aberta => verdadeiro');
insert into notification_events(app_kind,kind,dedupe_key) values ('sistema','agenda','coverage:reminder:88888888-8888-4888-8888-888888888888:2026-01-01T00:00:44444444-4444-4444-8444-444444444444:1');
select t_ok(not push_work_pending(),'S5 lembrete já gerado (mesma revisão) => falso');
update event_coverages set revision=2;
select t_ok(push_work_pending(),'S5 nova revisão (troca de responsável) => verdadeiro');
update event_coverages set attendance_status='present';
select t_ok(not push_work_pending(),'S5 presença confirmada => falso');
rollback;

-- ===== S6: compromisso atrasado
begin; select t_reset(); select t_as_route();
insert into agenda_events(id,event_date,start_time,end_time) select '99999999-9999-4999-8999-999999999999', x::date, (x-interval '1 hour')::time, x::time
  from (select (now() at time zone 'America/Sao_Paulo') - interval '20 minutes' as x) s
  where ((now() at time zone 'America/Sao_Paulo') - interval '80 minutes')::date = (now() at time zone 'America/Sao_Paulo')::date;
insert into agenda_event_assignees(event_id,profile_id,assignment_type) select id,'44444444-4444-4444-8444-444444444444','responsible' from agenda_events;
select t_ok((select count(*) from agenda_events)=0 or push_work_pending(),'S6 atrasado sem conclusão => verdadeiro');
insert into notification_events(app_kind,kind,dedupe_key) values ('sistema','agenda','agenda:overdue:99999999-9999-4999-8999-999999999999:x:y');
select t_ok(not push_work_pending(),'S6 aviso de atraso já gerado => falso');
delete from notification_events; update agenda_event_assignees set completed_at=now();
select t_ok(not push_work_pending(),'S6 responsável concluiu => falso');
rollback;

-- ===== S7: condições antigas preservadas (lembrete da Agenda e Telegram)
begin; select t_reset();
insert into site_request_telegram_dispatches(status,attempts) values ('pending',0);
select invoke_agenda_telegram_cron(); select t_ok(t_calls()=1,'S7 aviso de Telegram pendente continua chamando a rota');
rollback;

-- ===== S8: campainha
begin; select t_reset(); commit;
begin; set local request.jwt.claims = '{"role":"authenticated","sub":"x"}';
insert into notification_events(app_kind,kind) values ('site','urgent');
insert into notification_events(app_kind,kind) values ('site','urgent');
commit;
select t_ok(t_calls()=1,'S8 2 avisos na mesma transação => 1 chamada');
insert into notification_events(app_kind,kind) values ('site','ordinary');
select t_ok(t_calls()=1,'S8 novo aviso dentro de 20 s => sem nova chamada (o job por minuto recupera)');
update push_worker_kicks set last_kick_at=now()-interval '21 seconds';
insert into notification_events(app_kind,kind) values ('site','ordinary');
select t_ok(t_calls()=2,'S8 depois de 20 s => nova chamada');
update push_worker_kicks set last_kick_at='epoch';
begin; select t_as_route(); insert into notification_events(app_kind,kind) values ('sistema','agenda'); commit;
select t_ok(t_calls()=2,'S8 gravação da própria rota (service_role) => não desperta (sem laço)');
insert into notification_events(app_kind,kind,scheduled_at) values ('site','ordinary',now()+interval '1 hour');
select t_ok(t_calls()=2,'S8 aviso programado para depois => não desperta agora');
insert into agenda_events(id,event_date,start_time) values ('77777777-7777-4777-8777-777777777777',current_date+1,'10:00');
insert into agenda_event_invitees(event_id,profile_id) values ('77777777-7777-4777-8777-777777777777',gen_random_uuid());
select t_ok(t_calls()=3,'S8 convite criado => desperta');
update push_worker_kicks set last_kick_at='epoch';
update agenda_event_invitees set status='accepted';
select t_ok(t_calls()=3,'S8 convite aceito => não desperta');
select t_ok((select last_origin from push_worker_kicks) like 'evento:%','S8 origem registrada');

-- ===== S9: falha no despertar não desfaz a gravação
update push_worker_kicks set last_kick_at='epoch'; delete from vault.decrypted_secrets;
insert into notification_events(id,app_kind,kind) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','site','urgent');
select t_ok(exists(select 1 from notification_events where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),'S9 sem segredo: aviso gravado mesmo assim (falha só gera warning)');
insert into vault.decrypted_secrets values ('agenda_telegram_cron_secret', repeat('s',40));

-- ===== S10: acesso
select t_ok(not has_function_privilege('authenticated','public.push_work_pending()','execute'),'S10 authenticated não executa push_work_pending');
select t_ok(not has_function_privilege('anon','public.call_agenda_push_worker(text)','execute'),'S10 anon não chama a rota');
select t_ok(not has_table_privilege('authenticated','public.push_worker_kicks','select'),'S10 tabela de estado fechada');
