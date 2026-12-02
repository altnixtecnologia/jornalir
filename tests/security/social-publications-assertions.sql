-- Cenários do compartilhamento no Facebook (migration 20261202200000) — SOMENTE em banco descartável (ver harness).
-- Cobre: permissão, idempotência, duplicidade/concorrência, matéria não publicada, programada, chave de ativação,
-- acionamento só com trabalho, processamento interrompido => incerto, nova tentativa com confirmação, cancelamento,
-- republicação confirmada, view com dimensões, privilégios das funções do worker e o modo de homologação
-- (somente "agora", endereço em host autorizado, nada automático/programado, sem acionar o pg_cron).
\set ON_ERROR_STOP 1

create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got;
end $$;
-- Executa SQL e devolve o SQLSTATE (ou 'ok').
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$ select set_config('test.uid', coalesce(p_uid::text, ''), false) $$;

-- Dados
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a1', 'Editor', 'operator', true),
                                   ('00000000-0000-0000-0000-0000000000b2', 'Sem permissão', 'operator', true);
insert into public.test_perms values ('00000000-0000-0000-0000-0000000000a1', 'materias_publicar');
insert into public.articles (id, slug, title, status) values
  ('10000000-0000-0000-0000-000000000001', 'rascunho-1', 'Rascunho', 'draft'),
  ('10000000-0000-0000-0000-000000000002', 'publicada-2', 'Publicada', 'published'),
  ('10000000-0000-0000-0000-000000000003', 'programada-3', 'Programada', 'scheduled'),
  ('10000000-0000-0000-0000-000000000004', 'arquivada-4', 'Arquivada', 'archived');
update public.articles set published_at = now() - interval '1 hour' where id = '10000000-0000-0000-0000-000000000002';
update public.articles set scheduled_at = now() + interval '2 hours' where id = '10000000-0000-0000-0000-000000000003';

select pg_temp.expect('01 chave de ativação desligada por padrão',
  (select facebook_enabled::text from public.social_publication_settings), 'false');
select pg_temp.expect('02 job do pg_cron criado desativado',
  (select active::text from cron.job where jobname = 'social-publications-worker'), 'false');

select pg_temp.expect('02b homologação desligada e só domínio oficial autorizado por padrão',
  (select facebook_homologation_enabled::text || ':' || array_to_string(homologation_hosts, ',') from public.social_publication_settings),
  'false:www.informativoregional.net,informativoregional.net');

-- A) Tudo desligado: nenhum pedido é aceito (nada se acumula para disparar na ativação)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('A1 desligado: "agora" recusado => 55000', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'manual', 'Texto',
    null, '20000000-0000-0000-0000-0000000000a1', '{}'::jsonb, false, 'https://www.informativoregional.net/geral/publicada.2') $q$), '55000');
select pg_temp.expect('A2 desligado: "ao publicar" recusado => 55000', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Texto',
    null, '20000000-0000-0000-0000-0000000000a2') $q$), '55000');

-- B) Homologação: somente "agora", com endereço público num host autorizado; nada automático/programado
update public.social_publication_settings set facebook_homologation_enabled = true;
select pg_temp.expect('B1 homologação: "ao publicar" recusado => 55000', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Texto',
    null, '20000000-0000-0000-0000-0000000000b1') $q$), '55000');
select pg_temp.expect('B2 homologação: programado recusado => 55000', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'scheduled', 'Texto',
    now() + interval '1 day', '20000000-0000-0000-0000-0000000000b2') $q$), '55000');
select pg_temp.expect('B3 homologação sem endereço => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'manual', 'Texto',
    null, '20000000-0000-0000-0000-0000000000b3') $q$), '22023');
select pg_temp.expect('B4 endereço provisório da Vercel => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'manual', 'Texto',
    null, '20000000-0000-0000-0000-0000000000b4', '{}'::jsonb, false, 'https://jornalir.vercel.app/noticias/publicada-2') $q$), '22023');
select pg_temp.expect('B5 domínio parecido (sufixo) => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'manual', 'Texto',
    null, '20000000-0000-0000-0000-0000000000b5', '{}'::jsonb, false, 'https://www.informativoregional.net.evil.com/x') $q$), '22023');
select pg_temp.expect('B6 HTTP sem TLS => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'manual', 'Texto',
    null, '20000000-0000-0000-0000-0000000000b6', '{}'::jsonb, false, 'http://www.informativoregional.net/geral/publicada.2') $q$), '22023');
select pg_temp.expect('B7 homologação no domínio oficial: aceito e marcado',
  (select homologation::text || ':' || link_override from public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook',
    'manual', 'Texto', null, '20000000-0000-0000-0000-0000000000b7', '{}'::jsonb, false, 'https://www.informativoregional.net/geral/publicada.2')),
  'true:https://www.informativoregional.net/geral/publicada.2');
select public.invoke_social_publications_cron();
select pg_temp.expect('B8 homologação não aciona o pg_cron/Vercel (só o disparo manual)', (select count(*)::text from net.calls), '0');
create temp table claimed_h as select * from public.claim_social_publications(5);
select pg_temp.expect('B9 reserva somente o pedido de homologação',
  (select count(*) || ':' || bool_and(homologation) from claimed_h), '1:true');
select (public.finish_social_publication((select id from claimed_h), 'published', '999_1', 'https://www.facebook.com/999_1')).status;
insert into public.social_publications (article_id, network, mode, status, message, request_key, requested_by)
values ('10000000-0000-0000-0000-000000000003', 'facebook', 'on_publish', 'failed', 'x', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('B10 homologação não repete pedido automático antigo => 55000', pg_temp.err(format(
  'select public.retry_social_publication(%L)', (select id from public.social_publications where article_id = '10000000-0000-0000-0000-000000000003'))), '55000');
delete from public.social_publications where article_id = '10000000-0000-0000-0000-000000000003';

-- C) Produção (compartilhamento definitivo ligado)
update public.social_publication_settings set facebook_homologation_enabled = false, facebook_enabled = true;
select pg_temp.expect('C0 produção não aceita endereço avulso => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Texto',
    null, '20000000-0000-0000-0000-0000000000c0', '{}'::jsonb, false, 'https://www.informativoregional.net/geral/x.1') $q$), '22023');

-- Permissão
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect('03 sem materias_publicar => 42501', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Texto',
    null, '20000000-0000-0000-0000-000000000001') $q$), '42501');
select pg_temp.as_user(null);
select pg_temp.expect('04 sem sessão => 42501', pg_temp.err($q$
  select public.cancel_social_publication('20000000-0000-0000-0000-000000000001') $q$), '42501');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
-- Matéria não publicada
select pg_temp.expect('05 "agora" em matéria não publicada => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'manual', 'Texto',
    null, '20000000-0000-0000-0000-000000000002') $q$), '22023');
select pg_temp.expect('06 matéria arquivada => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000004', 'facebook', 'on_publish', 'Texto',
    null, '20000000-0000-0000-0000-000000000003') $q$), '22023');
select pg_temp.expect('07 "ao publicar" em matéria já publicada => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000002', 'facebook', 'on_publish', 'Texto',
    null, '20000000-0000-0000-0000-000000000004') $q$), '22023');
select pg_temp.expect('08 texto vazio => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', '   ',
    null, '20000000-0000-0000-0000-000000000005') $q$), '22023');

-- "Ao publicar" em rascunho + idempotência da requisição
select (public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Primeiro texto',
  null, '20000000-0000-0000-0000-000000000010')).status;
select (public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Repetição',
  null, '20000000-0000-0000-0000-000000000010')).status;
select pg_temp.expect('09 mesma requisição repetida => 1 linha e texto original',
  (select count(*) || ':' || min(message) from public.social_publications where article_id = '10000000-0000-0000-0000-000000000001'),
  '1:Primeiro texto');
-- Novo pedido (outra aba) com o anterior ainda programado: atualiza o mesmo, não cria outro
select (public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'on_publish', 'Texto revisado',
  null, '20000000-0000-0000-0000-000000000011')).status;
select pg_temp.expect('10 segundo pedido atualiza o programado',
  (select count(*) || ':' || min(message) from public.social_publications where article_id = '10000000-0000-0000-0000-000000000001'),
  '1:Texto revisado');
select pg_temp.expect('11 concorrência: segunda linha ativa barrada pelo índice único', pg_temp.err($q$
  insert into public.social_publications (article_id, network, mode, message, request_key, requested_by)
  values ('10000000-0000-0000-0000-000000000001', 'facebook', 'manual', 'x', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1') $q$), '23505');

-- Chave desligada: nada é reservado nem chama a Vercel, mesmo com trabalho pronto
update public.social_publication_settings set facebook_enabled = false;
update public.articles set status = 'published', published_at = now() - interval '1 minute' where id = '10000000-0000-0000-0000-000000000001';
select public.invoke_social_publications_cron();
select pg_temp.expect('12 desligado: nenhuma chamada à Vercel', (select count(*)::text from net.calls), '0');
select pg_temp.expect('13 desligado: claim não reserva', (select count(*)::text from public.claim_social_publications(5)), '0');

update public.social_publication_settings set facebook_enabled = true;
-- Ligado: rascunho não publicado (outro pedido) não aciona
update public.articles set status = 'draft', published_at = null where id = '10000000-0000-0000-0000-000000000001';
select public.invoke_social_publications_cron();
select pg_temp.expect('14 matéria ainda não publicada: nenhuma chamada', (select count(*)::text from net.calls), '0');
-- Matéria entra no ar => uma chamada e uma reserva
update public.articles set status = 'published', published_at = now() - interval '1 minute' where id = '10000000-0000-0000-0000-000000000001';
select public.invoke_social_publications_cron();
select pg_temp.expect('15 publicada: uma chamada à rota social-publications',
  (select count(*) || ':' || min(url) from net.calls), '1:https://controle.altnix.com.br/api/cron/social-publications');
create temp table claimed as select * from public.claim_social_publications(5);
select pg_temp.expect('16 reserva atômica: 1 item em processamento, tentativa 1',
  (select count(*) || ':' || min(status) || ':' || min(attempts) from claimed), '1:processing:1');
select pg_temp.expect('17 segunda reserva não pega o mesmo item (sem duplicidade)',
  (select count(*)::text from public.claim_social_publications(5)), '0');
select pg_temp.expect('18 "ao publicar" sendo processado: novo pedido bloqueado => 55000', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'manual', 'x',
    null, '20000000-0000-0000-0000-000000000012') $q$), '55000');
select (public.finish_social_publication((select id from claimed), 'published', '123456_7890', 'https://www.facebook.com/123456_7890',
  'https://www.informativoregional.net/noticias/rascunho-1')).status;
select pg_temp.expect('19 concluído: compartilhada com ID e URL da Meta',
  (select status || ':' || external_post_id || ':' || (shared_at is not null) from public.social_publications where id = (select id from claimed)),
  'published:123456_7890:true');
select pg_temp.expect('20 conclusão repetida não altera (guarda por processing)',
  (select coalesce((public.finish_social_publication((select id from claimed), 'failed', null, null, null, 'rejected', 'x')).status, 'nulo')), 'nulo');
select pg_temp.expect('21 auditoria registrada (pedido e publicação)',
  (select string_agg(action, ',' order by created_at, action) from public.audit_events
    where entity_id = '10000000-0000-0000-0000-000000000001' and action in ('social_share_requested', 'social_share_published')),
  'social_share_requested,social_share_published');

-- Republicação: exige confirmação
select pg_temp.expect('22 compartilhar de novo sem confirmação => 23505', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000001', 'facebook', 'manual', 'De novo',
    null, '20000000-0000-0000-0000-000000000013') $q$), '23505');
select pg_temp.expect('23 com confirmação: novo pedido vinculado ao anterior',
  (select (r.republish_of = (select id from claimed))::text from public.request_social_publication('10000000-0000-0000-0000-000000000001',
    'facebook', 'manual', 'De novo', null, '20000000-0000-0000-0000-000000000014', '{}'::jsonb, true) r), 'true');

-- Processamento interrompido => incerto (sem reenvio automático)
create temp table claimed2 as select * from public.claim_social_publications(5);
update public.social_publications set processing_started_at = now() - interval '11 minutes' where id = (select id from claimed2);
select public.invoke_social_publications_cron();
select pg_temp.expect('24 interrompido há >10 min vira incerto',
  (select status || ':' || error_kind from public.social_publications where id = (select id from claimed2)), 'uncertain:interrupted');
select pg_temp.expect('25 incerto não é reservado de novo', (select count(*)::text from public.claim_social_publications(5)), '0');
select pg_temp.expect('26 tentar de novo sem confirmar conferência => 55000', pg_temp.err(format(
  'select public.retry_social_publication(%L)', (select id from claimed2))), '55000');
select pg_temp.expect('27 com confirmação volta à fila',
  (select status from public.retry_social_publication((select id from claimed2), true)), 'scheduled');

-- Falha temporária => espera crescente (não aciona antes da hora)
create temp table claimed3 as select * from public.claim_social_publications(5);
select (public.finish_social_publication((select id from claimed3), 'retry', null, null, null, 'site_unavailable', 'Domínio não respondeu',
  now() + interval '5 minutes')).status;
delete from net.calls;
select public.invoke_social_publications_cron();
select pg_temp.expect('28 em espera de nova tentativa: nenhuma chamada', (select count(*)::text from net.calls), '0');
update public.social_publications set next_attempt_at = now() - interval '1 second' where id = (select id from claimed3);
create temp table claimed4 as select * from public.claim_social_publications(5);
select pg_temp.expect('29a espera vencida: reservado de novo (tentativa 3)',
  (select count(*) || ':' || min(attempts) from claimed4), '1:3');
select (public.finish_social_publication((select id from claimed4), 'failed', null, null, null, 'auth', 'Token inválido')).status;
delete from net.calls;
select public.invoke_social_publications_cron();
select pg_temp.expect('29b falha de autenticação não volta sozinha à fila',
  (select s.status || ':' || (select count(*) from net.calls) from public.social_publications s where s.id = (select id from claimed4)), 'failed:0');

-- Matéria programada: compartilhamento nunca antes da publicação
select pg_temp.expect('30 agendar antes da publicação da matéria => 22023', pg_temp.err($q$
  select public.request_social_publication('10000000-0000-0000-0000-000000000003', 'facebook', 'scheduled', 'x',
    now() + interval '1 hour', '20000000-0000-0000-0000-000000000020') $q$), '22023');
select (public.request_social_publication('10000000-0000-0000-0000-000000000003', 'facebook', 'scheduled', 'Programado',
  now() + interval '3 hours', '20000000-0000-0000-0000-000000000021')).status;
update public.social_publications set scheduled_for = now() - interval '1 minute' where article_id = '10000000-0000-0000-0000-000000000003';
select pg_temp.expect('31 horário vencido mas matéria ainda programada: não reserva',
  (select count(*)::text from public.claim_social_publications(5) c where c.article_id = '10000000-0000-0000-0000-000000000003'), '0');
-- Cancelamento
select pg_temp.expect('32 cancelar agendamento',
  (select status from public.cancel_social_publication((select id from public.social_publications where article_id = '10000000-0000-0000-0000-000000000003'))), 'cancelled');
select pg_temp.expect('33 cancelar de novo => 55000', pg_temp.err(format('select public.cancel_social_publication(%L)',
  (select id from public.social_publications where article_id = '10000000-0000-0000-0000-000000000003'))), '55000');

-- View e privilégios
insert into public.media_assets (id, public_url, width, height) values ('30000000-0000-0000-0000-000000000001', 'https://img/1.webp', 1024, 576);
insert into public.article_media (article_id, media_id, role) values
  ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'cover'),
  ('10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 'cover');
select pg_temp.expect('34 view expõe dimensões e mantém só publicadas',
  (select string_agg(article_id::text || ':' || width || 'x' || height, ',') from public.public_article_media),
  '10000000-0000-0000-0000-000000000002:1024x576');
select pg_temp.expect('35 navegador não executa claim/finish/stale',
  (select (has_function_privilege('authenticated', 'public.claim_social_publications(integer)', 'execute')
        or has_function_privilege('authenticated', 'public.finish_social_publication(uuid,text,text,text,text,text,text,timestamptz)', 'execute')
        or has_function_privilege('anon', 'public.request_social_publication(uuid,text,text,text,timestamptz,uuid,jsonb,boolean,text)', 'execute')
        or has_function_privilege('authenticated', 'public.invoke_social_publications_cron()', 'execute'))::text), 'false');
select pg_temp.expect('36 navegador não altera tabelas diretamente',
  (select (has_table_privilege('authenticated', 'public.social_publications', 'insert')
        or has_table_privilege('authenticated', 'public.social_publications', 'update')
        or has_table_privilege('authenticated', 'public.social_publication_settings', 'update'))::text), 'false');
