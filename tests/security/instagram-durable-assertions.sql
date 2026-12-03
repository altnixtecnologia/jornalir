-- Instagram em etapas duráveis + quantidade de fotos (migration 20261205100000) — SOMENTE banco descartável.
-- Ordem: social-publications-harness.sql; 20261202200000; 20261203100000; 20261204100000; instagram-durable-prep.sql;
-- 20261205100000 (duas vezes: reaplicável); este arquivo.
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got;
end $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$ select set_config('test.uid', coalesce(p_uid::text, ''), false) $$;
create or replace function pg_temp.calls() returns text language sql as $$
  select count(*)::text from net.calls where url = 'https://controle.altnix.com.br/api/cron/instagram-publications' $$;

-- Funções do Facebook (e o pedido do Instagram) intactas
select pg_temp.expect('D0 funções congeladas idênticas',
  (select count(*)::text from public.test_frozen t join pg_proc p on p.proname = t.proname and p.pronamespace = 'public'::regnamespace where md5(p.prosrc) <> t.h), '0');
select pg_temp.expect('D0b funções registradas', (select count(*)::text from public.test_frozen), '8');

-- Pedido interrompido pela versão anterior
select pg_temp.expect('D1 pedido travado (2b51a2d7) => incerto, sem reenvio',
  (select status || ':' || error_kind || ':' || attempts || ':' || (last_error like 'Interrompido pelo limite de 60 s%')::text
     from public.social_publications where id = '2b51a2d7-5476-4668-b2bf-d7fa676b6457'), 'uncertain:interrupted:1:true');
select pg_temp.expect('D1b auditoria do pedido travado (uma vez, mesmo reaplicando a migration)',
  (select count(*)::text from public.audit_events where action = 'social_share_uncertain'
      and metadata ->> 'socialPublicationId' = '2b51a2d7-5476-4668-b2bf-d7fa676b6457' and metadata ->> 'origin' = 'migration:20261205100000'), '1');
select pg_temp.expect('D1c pedido recente (em andamento) não é tocado',
  (select status from public.social_publications where id = '2b51a2d7-0000-4000-8000-000000000002'), 'processing');
select pg_temp.expect('D1d nenhum acionamento à Vercel pela migration', pg_temp.calls(), '0');
-- encerra o recente para não interferir
update public.social_publications set status = 'failed', processing_started_at = null where id = '2b51a2d7-0000-4000-8000-000000000002';

-- Desligado: gatilho não chama a Vercel
select pg_temp.expect('D2 desligado: acionador devolve false', (select public.invoke_instagram_publications()::text), 'false');

update public.social_publication_settings set instagram_enabled = true;
insert into public.articles (id, slug, title, status, published_at) values
  ('14000000-0000-0000-0000-000000000001', 'a1', 'Com fotos', 'published', now() - interval '1 hour'),
  ('14000000-0000-0000-0000-000000000002', 'a2', 'Outra', 'published', now() - interval '1 hour');
select pg_temp.expect('D3 fila vazia: nenhuma chamada', (select public.invoke_instagram_publications()::text) || ':' || pg_temp.calls(), 'false:0');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table req as select * from public.request_instagram_publication('14000000-0000-0000-0000-000000000001', 'LEGENDA', '24000000-0000-0000-0000-000000000001', '{"photoCount":20}'::jsonb);
select pg_temp.as_user(null);
select pg_temp.expect('D4 pedido registrado => uma chamada à rota do Instagram (pg_net) e vigia criado',
  pg_temp.calls() || ':' || (select count(*)::text from cron.job where jobname = 'instagram-publications-watchdog'), '1:1');
select pg_temp.expect('D4b chamada autenticada pelo segredo do Vault',
  (select (headers ->> 'Authorization') = 'Bearer ' || repeat('s', 40) from net.calls order by id desc limit 1)::text, 'true');

-- Etapas
create temp table c1 as select * from public.claim_instagram_publications(1);
select pg_temp.expect('D5 reserva: processando, tentativa 1, etapa 1',
  (select status || ':' || attempts || ':' || (progress ->> 'steps') from c1), 'processing:1:1');
select pg_temp.expect('D6 checkpoint grava o progresso',
  (select public.checkpoint_instagram_publication((select id from c1), '{"steps":1,"slides":{"k1":"u1"},"items":{"k1":{"id":"I1","at":"2026-12-03T00:00:00Z"}}}'::jsonb)::text), 'true');
-- (consultas separadas: na mesma instrução as subconsultas enxergam o estado anterior à função)
create temp table y1 as select public.yield_instagram_publication((select id from c1), (select progress from public.social_publications where id = (select id from c1))) as ok;
select pg_temp.expect('D7 yield devolve à fila com o progresso (aciona de novo)',
  (select ok::text from y1) || ':' || (select status || ':' || (progress ->> 'resumable') from public.social_publications where id = (select id from c1)) || ':' || pg_temp.calls(),
  'true:scheduled:true:2');
create temp table c2 as select * from public.claim_instagram_publications(1);
select pg_temp.expect('D8 continuação não conta tentativa; etapa 2; progresso preservado',
  (select attempts || ':' || (progress ->> 'steps') || ':' || (progress -> 'slides' ->> 'k1') || ':' || coalesce(progress ->> 'resumable', '-') from c2), '1:2:u1:-');
select pg_temp.expect('D9 yield com publicação já pedida => 55000', pg_temp.err(format(
  'select public.yield_instagram_publication(%L, %L::jsonb)', (select id from c2), '{"publishAttemptedAt":"2026-12-03T00:00:00Z"}')), '55000');
select pg_temp.expect('D10 checkpoint com a marca de publicação', (select public.checkpoint_instagram_publication((select id from c2),
  (select progress || '{"publishAttemptedAt":"2026-12-03T20:00:00Z","container":{"id":"K1","at":"2026-12-03T20:00:00Z","sig":"s"}}'::jsonb from c2))::text), 'true');

-- Vigia
update public.social_publications set processing_started_at = now() - interval '4 minutes' where id = (select id from c2);
create temp table w1 as select public.instagram_publications_watchdog() as r;
select pg_temp.expect('D11 vigia: parado DEPOIS do pedido de publicação => incerto (nunca reenvio)',
  (select r ->> 'uncertain' from w1) || ':' || (select status || ':' || error_kind from public.social_publications where id = (select id from c2)),
  '1:uncertain:interrupted');
select pg_temp.expect('D12 vigia removido quando não há pedido ativo',
  (select count(*)::text from cron.job where jobname = 'instagram-publications-watchdog'), '0');

-- Nova tentativa após conferência: limpa marca/contêiner final e mantém quadros e itens
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('D13 incerto exige conferência', pg_temp.err(format('select public.retry_instagram_publication(%L)', (select id from c2))), '55000');
select (public.retry_instagram_publication((select id from c2), true)).status;
select pg_temp.as_user(null);
select pg_temp.expect('D14 retry: sem marca/contêiner/etapas; quadros e itens mantidos; vigia recriado; acionado',
  (select coalesce(progress ->> 'publishAttemptedAt', '-') || ':' || coalesce(progress ->> 'container', '-') || ':' || coalesce(progress ->> 'steps', '-')
          || ':' || (progress -> 'slides' ->> 'k1') || ':' || (progress -> 'items' -> 'k1' ->> 'id') from public.social_publications where id = (select id from c2))
    || ':' || (select count(*)::text from cron.job where jobname = 'instagram-publications-watchdog') || ':' || pg_temp.calls(),
  '-:-:-:u1:I1:1:3');
create temp table c3 as select * from public.claim_instagram_publications(1);
select pg_temp.expect('D15 nova tentativa conta tentativa (2)', (select attempts::text from c3), '2');

-- Vigia: parado ANTES da publicação => volta à fila (aciona); 3 retomadas => falha
update public.social_publications set processing_started_at = now() - interval '4 minutes' where id = (select id from c3);
create temp table w2 as select public.instagram_publications_watchdog() as r;
select pg_temp.expect('D16 vigia retoma pela etapa gravada',
  (select r ->> 'resumed' from w2) || ':' || (select status || ':' || (progress ->> 'autoResumes') from public.social_publications where id = (select id from c3)) || ':' || pg_temp.calls(),
  '1:scheduled:1:4');
update public.social_publications set status = 'processing', processing_started_at = now() - interval '4 minutes',
       progress = progress || '{"autoResumes":3}'::jsonb where id = (select id from c3);
create temp table w3 as select public.instagram_publications_watchdog() as r;
select pg_temp.expect('D17 retomado 3 vezes => falha visível (nada publicado)',
  (select r ->> 'failed' from w3) || ':' || (select status || ':' || error_kind from public.social_publications where id = (select id from c3)),
  '1:failed:interrupted');

-- Acionamento perdido: pedido na fila há 2+ min => vigia aciona de novo
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select (public.retry_instagram_publication((select id from c3))).status;
select pg_temp.as_user(null);
update public.social_publications set updated_at = now() - interval '3 minutes' where id = (select id from c3);
create temp table w4 as select public.instagram_publications_watchdog() as r;
select pg_temp.expect('D18 vigia reaciona pedido esquecido na fila', (select r ->> 'kicked' from w4) || ':' || pg_temp.calls(), 'true:6');

-- Falha no acionamento nunca desfaz o pedido
delete from vault.decrypted_secrets;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('D19 sem segredo no Vault: pedido registrado mesmo assim (vigia reaciona depois)',
  (select status from public.request_instagram_publication('14000000-0000-0000-0000-000000000002', '', '24000000-0000-0000-0000-000000000009')), 'scheduled');
select pg_temp.as_user(null);
insert into vault.decrypted_secrets values ('edition_materias_cron_secret', repeat('s', 40));

-- Permissões
select pg_temp.expect('D20 etapas só para service_role',
  (select string_agg(p.proname || '=' || has_function_privilege('authenticated', p.oid, 'execute')::text, ',' order by p.proname)
     from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('claim_instagram_publications', 'checkpoint_instagram_publication', 'yield_instagram_publication',
                        'invoke_instagram_publications', 'instagram_publications_watchdog')),
  'checkpoint_instagram_publication=false,claim_instagram_publications=false,instagram_publications_watchdog=false,invoke_instagram_publications=false,yield_instagram_publication=false');
select pg_temp.expect('D20b service_role executa as etapas',
  (select bool_and(has_function_privilege('service_role', p.oid, 'execute'))::text from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('claim_instagram_publications', 'checkpoint_instagram_publication', 'yield_instagram_publication')), 'true');

-- Quantidade de fotos
insert into public.articles (id, slug, title, status, editorial_sort_at) values
  ('15000000-0000-0000-0000-000000000001', 'f3', 'Três fotos', 'draft', now() - interval '3 day'),
  ('15000000-0000-0000-0000-000000000002', 'f0', 'Sem fotos', 'draft', now() - interval '2 day'),
  ('15000000-0000-0000-0000-000000000003', 'f1', 'Só capa', 'draft', now() - interval '1 day');
insert into public.article_media (article_id, media_id, role, sort_order) values
  ('15000000-0000-0000-0000-000000000001', gen_random_uuid(), 'cover', 0),
  ('15000000-0000-0000-0000-000000000001', gen_random_uuid(), 'gallery', 1),
  ('15000000-0000-0000-0000-000000000001', gen_random_uuid(), 'gallery', 2),
  ('15000000-0000-0000-0000-000000000001', gen_random_uuid(), 'inline', 3),
  ('15000000-0000-0000-0000-000000000003', gen_random_uuid(), 'cover', 0);
select pg_temp.expect('D21 contagem: capa + galeria (outros papéis fora); sem fotos = 0',
  (select string_agg(slug || '=' || photo_count, ',' order by slug) from public.articles_admin_photo_sort where id::text like '15000000%'), 'f0=0,f1=1,f3=3');
select pg_temp.expect('D22 ordenação global por quantidade (desc, depois data)',
  (select string_agg(slug, ',') from (select slug from public.articles_admin_photo_sort where id::text like '15000000%'
     order by photo_count desc, editorial_sort_at desc, id desc) x), 'f3,f1,f0');
select pg_temp.expect('D23 view com security_invoker (RLS de quem consulta)',
  (select coalesce(array_to_string(reloptions, ','), '') from pg_class where oid = 'public.articles_admin_photo_sort'::regclass), 'security_invoker=true');
select pg_temp.expect('D24 privilégios da view: authenticated lê, anon não',
  has_table_privilege('authenticated', 'public.articles_admin_photo_sort', 'select')::text || ':' || has_table_privilege('anon', 'public.articles_admin_photo_sort', 'select')::text, 'true:false');
select pg_temp.expect('D25 nenhuma linha de articles alterada pela migration (sem coluna nova em articles)',
  (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'articles' and column_name = 'photo_count'), '0');
