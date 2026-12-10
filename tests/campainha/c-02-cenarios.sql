-- Cenários da campainha no banco descartável (sem Realtime real: valida avisos gravados, payloads e autorização).
\set ON_ERROR_STOP on
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$
begin if not coalesce(c,false) then raise exception 'FALHOU: %', label; end if; raise notice 'ok: %', label; end $$;

insert into public.profiles(id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c');
insert into public.staff values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
-- c: perfil ativo SEM vínculo de equipe

-- 0. 06/12/2026: instalada DESLIGADA — gravações não geram aviso nem reaviso de desligamento (custo zero).
truncate realtime.messages;
insert into public.admin_notifications(title) values ('antes de ligar');
insert into public.site_interest_requests(name) values ('antes de ligar');
select pg_temp.ok((select count(*)=0 from realtime.messages), 'instalada desligada: nenhum aviso nem reaviso');
select pg_temp.ok((select not enabled and updated_at='epoch' from public.bell_signal_control), 'controle nasce desligado');
-- Piloto: ligar é decisão separada.
update public.bell_signal_control set enabled=true where id=1;
delete from public.admin_notifications; delete from public.site_interest_requests;

-- 1. aviso administrativo: 1 delta, sem conteúdo, privado
truncate realtime.messages;
insert into public.admin_notifications(title, message) values ('Segredo do titulo','Segredo da mensagem');
select pg_temp.ok((select count(*)=1 from realtime.messages), '1 aviso por insercao');
select pg_temp.ok((select topic='staff-bell' and event='delta' and private and extension='broadcast' and payload->'changes'->0->>'k'='n+' from realtime.messages), 'delta n+ privado em staff-bell');
select pg_temp.ok((select payload::text not like '%Segredo%' and payload ? 'id' and payload ? 'at' and (payload->>'v')='1' from realtime.messages), 'sem titulo/mensagem; id unico e horario');
-- 2. leitura → n-; edição de outro campo → nada; marcar já lido de novo → nada
truncate realtime.messages;
update public.admin_notifications set read_at=now();
update public.admin_notifications set title='outro';
update public.admin_notifications set read_at=now();
select pg_temp.ok((select count(*)=1 from realtime.messages) and (select payload->'changes'->0->>'k'='n-' from realtime.messages), 'leitura gera n-; demais atualizacoes nao geram aviso');
-- 3. lote de 25 → 1 recount
truncate realtime.messages;
insert into public.admin_notifications(title) select 'x'||g from generate_series(1,25) g;
select pg_temp.ok((select count(*)=1 from realtime.messages where event='recount' and payload->>'scope'='notifications'), 'lote >20 vira 1 recount');
truncate realtime.messages;
update public.admin_notifications set read_at=now() where read_at is null and title in ('x1','x2','x3');
select pg_temp.ok((select jsonb_array_length(payload->'changes')=3 from realtime.messages where event='delta'), 'lote pequeno agrupado em 1 aviso');
truncate realtime.messages;
delete from public.admin_notifications where title='x4';
select pg_temp.ok((select payload->'changes'->0->>'k'='n-' from realtime.messages), 'exclusao de nao lido gera n-');
-- 4. solicitação: r+ sem dados pessoais; atendimento r-
truncate realtime.messages;
insert into public.site_interest_requests(name, phone, email) values ('Maria Pessoal','48911112222','maria@x');
update public.site_interest_requests set attended_at=now();
select pg_temp.ok((select count(*)=2 from realtime.messages), 'solicitacao: r+ e r-');
select pg_temp.ok((select bool_and(payload::text not like '%Maria%' and payload::text not like '%4891111%' and payload::text not like '%maria@%') from realtime.messages), 'sem nome/telefone/e-mail');
-- 5. convites: agrupados por pessoa, tópico próprio
truncate realtime.messages;
insert into public.agenda_events(id) values ('00000000-0000-0000-0000-0000000000e1'),('00000000-0000-0000-0000-0000000000e2'),('00000000-0000-0000-0000-0000000000e3');
insert into public.agenda_event_invitees(event_id, profile_id) values
 ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*)=2 from realtime.messages), '1 aviso por pessoa por instrucao');
select pg_temp.ok((select jsonb_array_length(payload->'events')=3 from realtime.messages where topic='staff-user:00000000-0000-0000-0000-00000000000a'), 'eventos agrupados no aviso da pessoa');
select pg_temp.ok((select count(*)=0 from realtime.messages where topic='staff-bell'), 'convite nao vai ao topico geral');
-- 6. resposta gera aviso; alteração irrelevante não
truncate realtime.messages;
update public.agenda_event_invitees set status='accepted', responded_at=now() where event_id='00000000-0000-0000-0000-0000000000e1' and profile_id='00000000-0000-0000-0000-00000000000b';
update public.agenda_event_invitees set invited_by='00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*)=1 from realtime.messages where topic='staff-user:00000000-0000-0000-0000-00000000000b'), 'resposta avisa; invited_by nao');
-- 7. reunião cancelada: só convidados pendentes; título não
truncate realtime.messages;
update public.agenda_events set title='novo titulo';
update public.agenda_events set status='cancelled' where id='00000000-0000-0000-0000-0000000000e1';
select pg_temp.ok((select count(*)=1 from realtime.messages) and (select topic='staff-user:00000000-0000-0000-0000-00000000000a' from realtime.messages), 'cancelamento avisa so pendente (b ja respondeu)');
-- 8. exclusão em cascata
truncate realtime.messages;
delete from public.agenda_events where id='00000000-0000-0000-0000-0000000000e2';
select pg_temp.ok((select count(*)=1 from realtime.messages where topic='staff-user:00000000-0000-0000-0000-00000000000a'), 'exclusao da reuniao (cascata) avisa');

-- 9. autorização dos canais (o Realtime verifica com o tópico configurado e o JWT do usuário)
truncate realtime.messages;
insert into public.admin_notifications default values;
insert into public.agenda_event_invitees(event_id, profile_id) values ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-00000000000b');
create or replace function pg_temp.can_join(p_sub text, p_topic text) returns boolean language plpgsql as $$
declare v boolean; begin
  perform set_config('request.jwt.claim.sub', p_sub, true); perform set_config('realtime.topic', p_topic, true);
  set local role authenticated;
  select exists(select 1 from realtime.messages) into v;
  reset role; return v; end $$;
begin; select pg_temp.ok(pg_temp.can_join('00000000-0000-0000-0000-00000000000a','staff-bell'), 'equipe A entra em staff-bell'); commit;
begin; select pg_temp.ok(pg_temp.can_join('00000000-0000-0000-0000-00000000000b','staff-user:00000000-0000-0000-0000-00000000000b'), 'B entra no proprio topico'); commit;
begin; select pg_temp.ok(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a','staff-user:00000000-0000-0000-0000-00000000000b'), 'A NAO entra no topico de B'); commit;
begin; select pg_temp.ok(not pg_temp.can_join('00000000-0000-0000-0000-00000000000c','staff-bell'), 'perfil sem equipe NAO entra'); commit;
begin; select pg_temp.ok(not pg_temp.can_join('','staff-bell'), 'sem sessao NAO entra'); commit;
begin; select pg_temp.ok(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a','outro-topico'), 'topico desconhecido negado'); commit;
-- 10. revogação: perfil desativado deixa de ser autorizado (vale na proxima verificacao: entrada/renovacao do token)
update public.profiles set active=false where id='00000000-0000-0000-0000-00000000000b';
begin; select pg_temp.ok(not pg_temp.can_join('00000000-0000-0000-0000-00000000000b','staff-user:00000000-0000-0000-0000-00000000000b'), 'perfil desativado perde o canal'); commit;
update public.profiles set active=true where id='00000000-0000-0000-0000-00000000000b';
-- 11. cliente não emite: nem inserir em realtime.messages nem chamar o envio interno
do $$ begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', true);
  set local role authenticated;
  begin
    insert into realtime.messages(topic, extension, payload, event, private) values ('staff-bell','broadcast','{}','delta',true);
    raise exception 'FALHOU: cliente conseguiu inserir';
  exception when insufficient_privilege then raise notice 'ok: cliente nao insere em realtime.messages (RLS)'; end;
  begin
    perform public.bell_signal_send('staff-bell','delta','{}');
    raise exception 'FALHOU: cliente chamou bell_signal_send';
  exception when insufficient_privilege then raise notice 'ok: cliente nao executa bell_signal_send'; end;
  reset role;
end $$;
-- 12. desligamento emergencial sem deploy (tabela de controle)
truncate realtime.messages;
update public.bell_signal_control set enabled=false where id=1;
select pg_temp.ok((select count(*)=1 from realtime.messages where event='control' and topic='staff-bell' and private and payload->>'enabled'='false'), 'desligar envia 1 aviso control aos conectados');
insert into public.admin_notifications default values;
insert into public.agenda_event_invitees(event_id, profile_id) values ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-00000000000a') on conflict do nothing;
update public.agenda_event_invitees set status='declined', responded_at=now() where profile_id='00000000-0000-0000-0000-00000000000a' and status='pending';
select pg_temp.ok((select count(*)=1 from realtime.messages), 'desligado: gatilhos nao enviam');
begin; select pg_temp.ok(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a','staff-bell'), 'desligado: entrada em staff-bell recusada'); commit;
begin; select pg_temp.ok(not pg_temp.can_join('00000000-0000-0000-0000-00000000000a','staff-user:00000000-0000-0000-0000-00000000000a'), 'desligado: entrada no topico pessoal recusada'); commit;
update public.bell_signal_control set enabled=false where id=1;
select pg_temp.ok((select count(*)=1 from realtime.messages), 'repetir desligar nao reenvia control');
-- navegador inscrito que perdeu o aviso: o próximo acontecimento real (após 60 s) reenvia o desligamento, 1 vez por minuto
update public.bell_signal_control set last_off_notice_at = now() - interval '2 minutes' where id=1;
insert into public.admin_notifications default values;
insert into public.admin_notifications default values;
select pg_temp.ok((select count(*)=2 from realtime.messages where event='control' and payload->>'enabled'='false') and (select count(*)=0 from realtime.messages where event<>'control'), 'desligado: acontecimento reenvia control (1 por minuto), sem delta');
update public.bell_signal_control set enabled=true where id=1;
begin; select pg_temp.ok(pg_temp.can_join('00000000-0000-0000-0000-00000000000a','staff-bell'), 'religado: entrada volta'); commit;
select pg_temp.ok(not has_table_privilege('authenticated','public.bell_signal_control','update') and not has_table_privilege('authenticated','public.bell_signal_control','select'), 'cliente nao le nem altera o controle');
-- 13. falha do Broadcast não derruba a gravação
alter table realtime.messages rename to messages_x;
insert into public.admin_notifications(title) values ('gravou-sem-realtime');
alter table realtime.messages_x rename to messages;
select pg_temp.ok((select count(*)=1 from public.admin_notifications where title='gravou-sem-realtime'), 'gravacao conclui mesmo com Realtime indisponivel');
-- 14. sem laço: nenhum gatilho em realtime.messages
select pg_temp.ok((select count(*)=0 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='realtime' and not t.tgisinternal), 'sem gatilhos em realtime.messages');
-- 15. privilégios
select pg_temp.ok(not has_function_privilege('authenticated','public.bell_signal_admin_notifications()','execute') and not has_function_privilege('anon','public.bell_signal_send(text,text,jsonb)','execute'), 'funcoes revogadas');
select pg_temp.ok((select count(*)=0 from pg_policies where schemaname='realtime' and tablename='messages' and cmd in ('INSERT','UPDATE','DELETE','ALL')), 'nenhuma politica de envio');
