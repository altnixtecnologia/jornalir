-- Instagram (migration 20261204100000) — SOMENTE em banco descartável.
-- Ordem: social-publications-harness.sql; 20261202200000; 20261203100000; registro das funções do Facebook
-- (create table public.test_fb_src as select proname, md5(prosrc) h from pg_proc where proname in (...));
-- 20261204100000 (duas vezes: reaplicável); este arquivo.
\set ON_ERROR_STOP 1

create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got;
end $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$ select set_config('test.uid', coalesce(p_uid::text, ''), false) $$;

insert into public.profiles values ('00000000-0000-0000-0000-0000000000a1', 'Editor', 'operator', true),
                                   ('00000000-0000-0000-0000-0000000000b2', 'Sem permissão', 'operator', true);
insert into public.test_perms values ('00000000-0000-0000-0000-0000000000a1', 'materias_publicar');
insert into public.articles (id, slug, title, status, published_at) values
  ('12000000-0000-0000-0000-000000000001', 'publicada', 'Publicada', 'published', now() - interval '1 hour'),
  ('12000000-0000-0000-0000-000000000002', 'rascunho', 'Rascunho', 'draft', null),
  ('12000000-0000-0000-0000-000000000003', 'outra', 'Outra', 'published', now() - interval '1 hour');

select pg_temp.expect('I0 funções do Facebook idênticas após a migration do Instagram',
  (select count(*)::text from public.test_fb_src t join pg_proc p on p.proname = t.proname where md5(p.prosrc) <> t.h), '0');
select pg_temp.expect('I0b registro das funções do Facebook conferido', (select count(*)::text from public.test_fb_src), '5');
select pg_temp.expect('I1 chave do Instagram desligada por padrão',
  (select instagram_enabled::text from public.social_publication_settings), 'false');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('I2 desligado: pedido recusado => 55000', pg_temp.err($q$
  select public.request_instagram_publication('12000000-0000-0000-0000-000000000001', 'LEGENDA', '22000000-0000-0000-0000-000000000001') $q$), '55000');

update public.social_publication_settings set instagram_enabled = true;
select pg_temp.expect('I3 ligado: pedido manual aceito na rede instagram',
  (select network || ':' || mode || ':' || status || ':' || (preview ->> 'photoCount')
     from public.request_instagram_publication('12000000-0000-0000-0000-000000000001', 'LEGENDA', '22000000-0000-0000-0000-000000000002',
       '{"photoCount":30,"slideCount":20}'::jsonb)), 'instagram:manual:scheduled:30');
select pg_temp.expect('I4 idempotência (mesma chave = mesmo pedido)',
  (select (r.id = (select id from public.social_publications where request_key = '22000000-0000-0000-0000-000000000002'))::text
     from public.request_instagram_publication('12000000-0000-0000-0000-000000000001', 'outra', '22000000-0000-0000-0000-000000000002') r), 'true');
select pg_temp.expect('I5 segundo pedido com o primeiro ativo => 55000', pg_temp.err($q$
  select public.request_instagram_publication('12000000-0000-0000-0000-000000000001', 'X', '22000000-0000-0000-0000-000000000003') $q$), '55000');
select pg_temp.expect('I6 legenda acima de 2.200 => 22023', pg_temp.err(format(
  'select public.request_instagram_publication(%L, %L, %L)', '12000000-0000-0000-0000-000000000003', repeat('x', 2201), '22000000-0000-0000-0000-000000000004')), '22023');
select pg_temp.expect('I7 matéria não publicada => 22023', pg_temp.err($q$
  select public.request_instagram_publication('12000000-0000-0000-0000-000000000002', '', '22000000-0000-0000-0000-000000000005') $q$), '22023');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect('I8 sem materias_publicar => 42501', pg_temp.err($q$
  select public.request_instagram_publication('12000000-0000-0000-0000-000000000003', '', '22000000-0000-0000-0000-000000000006') $q$), '42501');
select pg_temp.as_user(null);

-- Reserva separada por rede
update public.social_publication_settings set facebook_homologation_enabled = true;
select pg_temp.expect('I9 a reserva do Facebook não pega pedidos do Instagram', (select count(*)::text from public.claim_social_publications(5)), '0');
create temp table ig_claimed as select * from public.claim_instagram_publications(2);
select pg_temp.expect('I10 a reserva do Instagram pega só o pedido do Instagram',
  (select count(*) || ':' || bool_and(network = 'instagram') || ':' || min(status) from ig_claimed), '1:true:processing');
select (public.finish_social_publication((select id from ig_claimed), 'published', '1789', 'https://www.instagram.com/p/abc/')).status;
select pg_temp.expect('I11 publicado com ID e link do Instagram',
  (select status || ':' || external_post_id || ':' || external_url from public.social_publications where id = (select id from ig_claimed)),
  'published:1789:https://www.instagram.com/p/abc/');

-- Republicação exige confirmação; nova tentativa só para falha/incerto (incerto exige confirmação)
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('I12 já publicada: exige confirmação => 23505', pg_temp.err($q$
  select public.request_instagram_publication('12000000-0000-0000-0000-000000000001', '', '22000000-0000-0000-0000-000000000007') $q$), '23505');
select pg_temp.expect('I13 com confirmação: nova publicação ligada à original',
  (select (republish_of = (select id from ig_claimed))::text from public.request_instagram_publication('12000000-0000-0000-0000-000000000001', '',
     '22000000-0000-0000-0000-000000000008', '{}'::jsonb, true)), 'true');
select pg_temp.as_user(null);
create temp table ig2 as select * from public.claim_instagram_publications(2);
select (public.finish_social_publication((select id from ig2), 'uncertain', null, null, null, 'uncertain', 'sem resposta')).status;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('I14 incerto sem confirmação => 55000', pg_temp.err(format('select public.retry_instagram_publication(%L)', (select id from ig2))), '55000');
select pg_temp.expect('I15 incerto confirmado volta para a fila',
  (select status from public.retry_instagram_publication((select id from ig2), true)), 'scheduled');
select pg_temp.expect('I16 a nova tentativa do Instagram não aceita pedido do Facebook => P0002', pg_temp.err(format(
  'select public.retry_instagram_publication(%L)', gen_random_uuid())), 'P0002');
select pg_temp.as_user(null);

update public.social_publication_settings set instagram_enabled = false;
select pg_temp.expect('I17 desligado: reserva não pega nada', (select count(*)::text from public.claim_instagram_publications(2)), '0');

select pg_temp.expect('I18 privilégios: navegador pede/repete, mas não reserva; anônimo nada',
  (select has_function_privilege('authenticated', 'public.request_instagram_publication(uuid,text,uuid,jsonb,boolean)', 'execute')::text || ':'
       || has_function_privilege('authenticated', 'public.claim_instagram_publications(integer)', 'execute')::text || ':'
       || has_function_privilege('anon', 'public.request_instagram_publication(uuid,text,uuid,jsonb,boolean)', 'execute')::text || ':'
       || has_function_privilege('anon', 'public.retry_instagram_publication(uuid,boolean)', 'execute')::text),
  'true:false:false:false');
select pg_temp.expect('I19 rede inválida continua recusada pela tabela', pg_temp.err($q$
  insert into public.social_publications (article_id, network, mode, status, message, request_key, requested_by)
  values ('12000000-0000-0000-0000-000000000003', 'tiktok', 'manual', 'scheduled', '', gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1') $q$), '23514');

-- Alertas de credenciais (executar com 20261203200000 aplicada antes de 20261204100000)
select pg_temp.expect('I20 credencial do Instagram cadastrada sem datas inventadas',
  (select account_label || '|' || coalesce(token_expires_on::text, 'sem') || '|' || coalesce(data_access_expires_on::text, 'sem')
     from public.integration_credentials where provider = 'instagram' and account_ref = '17841416342007455'),
  'Perfil @jornal.informativoregional|sem|sem');
select pg_temp.expect('I21 sem data definida: nenhum aviso de vencimento do Instagram',
  (select count(*)::text from public.integration_credential_alerts_due('2027-12-31') where provider = 'instagram'), '0');
select pg_temp.expect('I22a recusa no compartilhamento do Instagram marca a credencial uma vez',
  (select count(*)::text from public.mark_integration_credential_invalidated('instagram', '17841416342007455', 'Token do Instagram inválido (190)')), '1');
select pg_temp.expect('I22b segunda recusa não marca de novo',
  (select count(*)::text from public.mark_integration_credential_invalidated('instagram', '17841416342007455', 'de novo')), '0');
select pg_temp.expect('I22c aviso de recusa do Instagram devido',
  (select count(*)::text from public.integration_credential_alerts_due(null) where provider = 'instagram' and kind = 'invalidated'), '1');
select pg_temp.expect('I23 credencial do Facebook continua intacta',
  (select data_access_expires_on::text || '|' || (invalidated_at is null)::text from public.integration_credentials where provider = 'facebook'),
  '2027-03-02|true');
