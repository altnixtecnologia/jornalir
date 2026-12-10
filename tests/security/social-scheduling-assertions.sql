-- Agendamento nas redes (migration 20261210100000) — SOMENTE banco descartável. Nenhuma publicação real (sem Meta,
-- sem worker, sem rede: pg_net e pg_cron são simulados pelo harness).
-- Ordem: social-publications-harness.sql; 20261202200000; 20261203100000; 20261204100000; instagram-durable-prep.sql;
--        20261205100000; social-permissions-real-functions.sql; social-permissions-assertions.sql (aplica 20261208100000);
--        ESTE arquivo (aplica 20261210100000 duas vezes, testa, faz o rollback e reaplica).
\set ON_ERROR_STOP 1

create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got;
end $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$ select set_config('test.uid', coalesce(p_uid::text, ''), false) $$;
create or replace function pg_temp.call_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_uid);
  execute 'set role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then execute 'reset role'; return sqlstate;
end $$;
create or replace function pg_temp.calls() returns text language sql as $$
  select count(*)::text from net.calls where url = 'https://controle.altnix.com.br/api/cron/instagram-publications' $$;
create or replace function pg_temp.watchdog_jobs() returns text language sql as $$
  select count(*)::text from cron.job where jobname = 'instagram-publications-watchdog' $$;

\set OWNER '''00000000-0000-0000-0000-00000000000f'''
\set OPOK  '''00000000-0000-0000-0000-0000000000c1'''
\set OPNO  '''00000000-0000-0000-0000-0000000000c2'''

-- Estado limpo para o Instagram (o arquivo anterior deixou um pedido na fila).
update public.social_publications set status = 'failed', processing_started_at = null
 where network = 'instagram' and status in ('scheduled', 'processing');
update public.social_publication_settings set instagram_enabled = true;
delete from net.calls; -- contagem só desta etapa

-- Assinaturas que NÃO podem mudar (Facebook) e as que o rollback deve restaurar exatamente.
create temp table frozen_fb as
  select proname, md5(prosrc) h from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('request_social_publication', 'claim_social_publications', 'retry_social_publication',
                   'invoke_social_publications_cron', 'finish_social_publication', 'mark_stale_social_publications_uncertain',
                   'retry_instagram_publication', 'checkpoint_instagram_publication', 'yield_instagram_publication',
                   'kick_instagram_publications');
create temp table before_mig as
  select proname, pg_get_function_identity_arguments(oid) args, md5(replace(prosrc, E'', '')) h from pg_proc  -- sem CR: o checkout pode ter CRLF
   where pronamespace = 'public'::regnamespace
     and proname in ('request_instagram_publication', 'cancel_social_publication', 'claim_instagram_publications',
                     'invoke_instagram_publications', 'instagram_publications_watchdog');

\ir ../../supabase/migrations/20261210100000_social_scheduling_instagram_advance.sql
\ir ../../supabase/migrations/20261210100000_social_scheduling_instagram_advance.sql

select pg_temp.expect('S0 funções do Facebook e etapas do Instagram intactas',
  (select count(*)::text from frozen_fb f join pg_proc p on p.proname = f.proname and p.pronamespace = 'public'::regnamespace where md5(p.prosrc) <> f.h), '0');
select pg_temp.expect('S0b uma única versão do pedido do Instagram (sem ambiguidade no PostgREST)',
  (select count(*)::text from pg_proc where proname = 'request_instagram_publication' and pronamespace = 'public'::regnamespace), '1');

insert into public.articles (id, slug, title, status, published_at, scheduled_at) values
  ('51000000-0000-0000-0000-000000000001', 'ag-pub-1', 'Publicada 1', 'published', now() - interval '1 hour', null),
  ('51000000-0000-0000-0000-000000000002', 'ag-pub-2', 'Publicada 2', 'published', now() - interval '1 hour', null),
  ('51000000-0000-0000-0000-000000000003', 'ag-prog', 'Programada', 'scheduled', null, now() + interval '1 hour'),
  ('51000000-0000-0000-0000-000000000004', 'ag-rasc', 'Rascunho', 'draft', null, null),
  ('51000000-0000-0000-0000-000000000005', 'ag-pub-5', 'Publicada 5', 'published', now() - interval '1 hour', null)
on conflict (id) do nothing;

-- ---------- Compatibilidade: chamada do sistema já publicado (5 argumentos nomeados) ----------
select pg_temp.expect('S1 chamada antiga (agora) continua aceita e aciona a Vercel uma vez (chamada)', pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(p_article_id => ''51000000-0000-0000-0000-000000000005'', p_caption => ''Agora'', p_request_key => ''52000000-0000-0000-0000-000000000005'', p_preview => ''{}''::jsonb, p_confirm_republish => false)'), 'ok');
select pg_temp.expect('S1 chamada antiga (agora) continua aceita e aciona a Vercel uma vez',
  pg_temp.calls(), '1');
select pg_temp.expect('S1b pedido "agora" fica manual, sem horário',
  (select mode || ':' || coalesce(scheduled_for::text, '-') from public.social_publications where request_key = '52000000-0000-0000-0000-000000000005'), 'manual:-');
update public.social_publications set status = 'published', external_post_id = 'ig_5', shared_at = now()
 where request_key = '52000000-0000-0000-0000-000000000005';
delete from net.calls;

-- ---------- Programar ----------
select pg_temp.expect('S2 programar para daqui a 3 h: aceito, SEM chamada à Vercel, vigia presente (chamada)', pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000001'', ''Legenda programada'', ''52000000-0000-0000-0000-000000000001'', ''{"photoCount":3,"selectedMediaIds":["m1","m2","m3"]}''::jsonb, false, ''scheduled'', now() + interval ''3 hours'')'), 'ok');
select pg_temp.expect('S2 programar para daqui a 3 h: aceito, SEM chamada à Vercel, vigia presente',
  pg_temp.calls() || ':' || pg_temp.watchdog_jobs(), '0:1');
select pg_temp.expect('S2b gravado como programado, com legenda e seleção de fotos prontas',
  (select mode || ':' || status || ':' || (scheduled_for > now() + interval '2 hours')::text || ':' || message || ':' || (preview -> 'selectedMediaIds' ->> 2)
     from public.social_publications where request_key = '52000000-0000-0000-0000-000000000001'),
  'scheduled:scheduled:true:Legenda programada:m3');
select pg_temp.expect('S3 nada vencido: acionador false e reserva vazia',
  (select public.invoke_instagram_publications()::text) || ':' || (select count(*)::text from public.claim_instagram_publications(5)) || ':' || pg_temp.calls(),
  'false:0:0');
select pg_temp.expect('S4 vigia com pedido futuro: não aciona e continua existindo',
  (select (public.instagram_publications_watchdog() ->> 'kicked')) || ':' || pg_temp.calls() || ':' || pg_temp.watchdog_jobs(), 'false:0:1');

-- ---------- Validações ----------
select pg_temp.expect('S5a horário no passado recusado',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000002'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() - interval ''1 minute'')'), '22023');
select pg_temp.expect('S5b mais de 60 dias recusado',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000002'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() + interval ''61 days'')'), '22023');
select pg_temp.expect('S5c antes da publicação programada da matéria recusado',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000003'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() + interval ''30 minutes'')'), '22023');
select pg_temp.expect('S5d rascunho recusado',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000004'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() + interval ''2 hours'')'), '22023');
select pg_temp.expect('S5e modalidade desconhecida recusada',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000002'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''on_publish'', null)'), '22023');
select pg_temp.expect('S5f "agora" em matéria só programada continua recusado',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000003'', ''x'', gen_random_uuid())'), '22023');
select pg_temp.expect('S5g sem permissão: programar recusado',
  pg_temp.call_as(:OPNO, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000002'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() + interval ''2 hours'')'), '42501');

-- ---------- Editar (mesmo pedido) ----------
select pg_temp.expect('S6 editar legenda, fotos e horário: mesmo pedido, nenhum novo, sem chamada (chamada)', pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000001'', ''Legenda editada'', ''52000000-0000-0000-0000-0000000000e1'', ''{"photoCount":1,"selectedMediaIds":["m1"]}''::jsonb, false, ''scheduled'', now() + interval ''5 hours'')'), 'ok');
select pg_temp.expect('S6 editar legenda, fotos e horário: mesmo pedido, nenhum novo, sem chamada',
  (select count(*)::text from public.social_publications where article_id = '51000000-0000-0000-0000-000000000001' and network = 'instagram')
  || ':' || (select message || ':' || (preview ->> 'photoCount') || ':' || (scheduled_for > now() + interval '4 hours')::text
               from public.social_publications where request_key = '52000000-0000-0000-0000-000000000001')
  || ':' || pg_temp.calls(), '1:Legenda editada:1:true:0');
select pg_temp.expect('S6b auditoria da edição',
  (select count(*)::text from public.audit_events where action = 'social_share_updated' and metadata ->> 'network' = 'instagram'), '1');
select pg_temp.expect('S6c mesma chave repetida (duplo clique) devolve o pedido sem alterar (chamada)', pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000001'', ''Outra'', ''52000000-0000-0000-0000-000000000001'', ''{}''::jsonb, false, ''scheduled'', now() + interval ''9 hours'')'), 'ok');
select pg_temp.expect('S6c mesma chave repetida (duplo clique) devolve o pedido sem alterar',
  (select message from public.social_publications where request_key = '52000000-0000-0000-0000-000000000001'), 'Legenda editada');

-- ---------- Antecipar ----------
select pg_temp.expect('S7 sem permissão: antecipar recusado',
  pg_temp.call_as(:OPNO, 'select public.advance_social_publication((select id from public.social_publications where request_key = ''52000000-0000-0000-0000-000000000001''))'), '42501');
select pg_temp.expect('S8 antecipar: vira "agora", aciona a Vercel uma vez e entra na reserva (chamada)', pg_temp.call_as(:OPOK, 'select public.advance_social_publication((select id from public.social_publications where request_key = ''52000000-0000-0000-0000-000000000001''))'), 'ok');
select pg_temp.expect('S8 antecipar: vira "agora", aciona a Vercel uma vez e entra na reserva',
  (select mode || ':' || coalesce(scheduled_for::text, '-') from public.social_publications where request_key = '52000000-0000-0000-0000-000000000001')
  || ':' || pg_temp.calls(), 'manual:-:1');
create temp table c1 as select * from public.claim_instagram_publications(5);
select pg_temp.expect('S8b reserva pega exatamente o antecipado', (select count(*)::text || ':' || min(message) from c1), '1:Legenda editada');
select id as c1id from c1 \gset
select pg_temp.expect('S8c em processamento: editar, antecipar e cancelar recusados',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000001'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() + interval ''2 hours'')')
  || ':' || pg_temp.call_as(:OPOK, 'select public.advance_social_publication(''' || :'c1id' || ''')')
  || ':' || pg_temp.call_as(:OPOK, 'select public.cancel_social_publication(''' || :'c1id' || ''')'), '55000:55000:55000');
update public.social_publications set status = 'published', external_post_id = 'ig_1', shared_at = now(), processing_started_at = null where id = (select id from c1);
delete from net.calls;

-- ---------- Hora chegou: matéria programada ainda fora do ar espera; no ar, o vigia aciona ----------
select pg_temp.expect('S9 programar matéria programada (depois da publicação dela)',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000003'', ''Depois'', ''52000000-0000-0000-0000-000000000003'', ''{}''::jsonb, false, ''scheduled'', now() + interval ''2 hours'')')
  || ':' || pg_temp.calls(), 'ok:0');
update public.social_publications set scheduled_for = now() - interval '1 minute' where request_key = '52000000-0000-0000-0000-000000000003';
select pg_temp.expect('S9b hora chegou mas matéria fora do ar: vigia não chama a Vercel',
  (select public.instagram_publications_watchdog() ->> 'kicked') || ':' || pg_temp.calls(), 'false:0');
select pg_temp.expect('S9c antecipar com matéria fora do ar recusado',
  pg_temp.call_as(:OPOK, 'select public.advance_social_publication((select id from public.social_publications where request_key = ''52000000-0000-0000-0000-000000000003''))'), '22023');
update public.articles set status = 'published', published_at = now() - interval '1 minute' where id = '51000000-0000-0000-0000-000000000003';
select pg_temp.expect('S9d matéria no ar: o vigia aciona (no máximo 1 min após o horário)',
  (select public.instagram_publications_watchdog() ->> 'kicked') || ':' || pg_temp.calls(), 'true:1');
create temp table c2 as select * from public.claim_instagram_publications(5);
select pg_temp.expect('S9e reserva pega o programado vencido', (select count(*)::text || ':' || min(message) from c2), '1:Depois');
update public.social_publications set status = 'published', external_post_id = 'ig_3', shared_at = now(), processing_started_at = null where id = (select id from c2);

-- ---------- Cancelar com a permissão da rede do pedido ----------
select pg_temp.expect('S10 programar na matéria 2',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000002'', ''Cancelar'', ''52000000-0000-0000-0000-000000000002'', ''{}''::jsonb, false, ''scheduled'', now() + interval ''2 hours'')'), 'ok');
update public.staff_module_action_permissions set allowed = false where profile_id = :OPOK and action_key = 'facebook_publicar';
select pg_temp.expect('S10b sem facebook_publicar mas com instagram_publicar: cancela o Instagram (antes era recusado) (chamada)', pg_temp.call_as(:OPOK, 'select public.cancel_social_publication((select id from public.social_publications where request_key = ''52000000-0000-0000-0000-000000000002''))'), 'ok');
select pg_temp.expect('S10b sem facebook_publicar mas com instagram_publicar: cancela o Instagram (antes era recusado)',
  (select status from public.social_publications where request_key = '52000000-0000-0000-0000-000000000002'), 'cancelled');
insert into public.social_publications (id, article_id, network, mode, status, message, scheduled_for, request_key, requested_by, homologation) values
  ('53000000-0000-0000-0000-0000000000f1', '51000000-0000-0000-0000-000000000002', 'facebook', 'scheduled', 'scheduled', 'FB', now() + interval '1 day', gen_random_uuid(), :OWNER, false);
select pg_temp.expect('S10c sem facebook_publicar: cancelar e antecipar Facebook recusados',
  pg_temp.call_as(:OPOK, 'select public.cancel_social_publication(''53000000-0000-0000-0000-0000000000f1'')')
  || ':' || pg_temp.call_as(:OPOK, 'select public.advance_social_publication(''53000000-0000-0000-0000-0000000000f1'')'), '42501:42501');
update public.staff_module_action_permissions set allowed = true where profile_id = :OPOK and action_key = 'facebook_publicar';
select pg_temp.expect('S10d com facebook_publicar: antecipar Facebook (chamada)',
  pg_temp.call_as(:OPOK, 'select public.advance_social_publication(''53000000-0000-0000-0000-0000000000f1'')'), 'ok');
select pg_temp.expect('S10d com facebook_publicar: antecipar Facebook (vira manual, sem chamada do Instagram)',
  (select mode || ':' || coalesce(scheduled_for::text, '-') from public.social_publications where id = '53000000-0000-0000-0000-0000000000f1')
  || ':' || pg_temp.calls(), 'manual:-:1');
update public.social_publications set status = 'cancelled' where id = '53000000-0000-0000-0000-0000000000f1';

-- ---------- Retomada com etapas não pode ser editada/cancelada ----------
insert into public.social_publications (id, article_id, network, mode, status, message, scheduled_for, request_key, requested_by, homologation, progress) values
  ('53000000-0000-0000-0000-0000000000a1', '51000000-0000-0000-0000-000000000002', 'instagram', 'scheduled', 'scheduled', 'Retomada', now() - interval '5 minutes', gen_random_uuid(), :OWNER, false,
   '{"steps":2,"resumable":true}'::jsonb);
select pg_temp.expect('S11 pedido com etapas iniciadas: editar/antecipar/cancelar recusados',
  pg_temp.call_as(:OPOK, 'select public.request_instagram_publication(''51000000-0000-0000-0000-000000000002'', ''x'', gen_random_uuid(), ''{}''::jsonb, false, ''scheduled'', now() + interval ''2 hours'')')
  || ':' || pg_temp.call_as(:OPOK, 'select public.advance_social_publication(''53000000-0000-0000-0000-0000000000a1'')')
  || ':' || pg_temp.call_as(:OPOK, 'select public.cancel_social_publication(''53000000-0000-0000-0000-0000000000a1'')'), '55000:55000:55000');

-- ---------- Rollback ----------
-- R1: com o pedido programado S11 ainda ativo, o rollback deve recusar (a transação dele é desfeita).
\set ON_ERROR_STOP 0
\ir ../../supabase/rollback/20261210100000_social_scheduling_instagram_advance.rollback.sql
\set ON_ERROR_STOP 1
rollback;
select pg_temp.expect('R1b nada foi revertido (advance ainda existe)',
  (select count(*)::text from pg_proc where proname = 'advance_social_publication'), '1');
update public.social_publications set status = 'failed' where id = '53000000-0000-0000-0000-0000000000a1';
\ir ../../supabase/rollback/20261210100000_social_scheduling_instagram_advance.rollback.sql
select pg_temp.expect('R2 rollback restaura exatamente as 5 funções anteriores',
  (select count(*)::text from before_mig b join pg_proc p on p.proname = b.proname and p.pronamespace = 'public'::regnamespace
     and pg_get_function_identity_arguments(p.oid) = b.args and md5(replace(p.prosrc, E'', '')) = b.h), '5');
select pg_temp.expect('R2b advance removido e uma só versão do pedido',
  (select count(*)::text from pg_proc where proname = 'advance_social_publication')
  || ':' || (select count(*)::text from pg_proc where proname = 'request_instagram_publication' and pronamespace = 'public'::regnamespace), '0:1');
select pg_temp.expect('R2c Facebook continua intacto após o rollback',
  (select count(*)::text from frozen_fb f join pg_proc p on p.proname = f.proname and p.pronamespace = 'public'::regnamespace where md5(p.prosrc) <> f.h), '0');
\ir ../../supabase/migrations/20261210100000_social_scheduling_instagram_advance.sql
select pg_temp.expect('R3 reaplicável depois do rollback',
  (select count(*)::text from pg_proc where proname in ('advance_social_publication', 'request_instagram_publication') and pronamespace = 'public'::regnamespace), '2');
