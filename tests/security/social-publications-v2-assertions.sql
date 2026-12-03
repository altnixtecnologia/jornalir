-- Cenários da migration 20261203100000 (texto opcional e endereço automático) — SOMENTE em banco descartável.
-- Ordem: social-publications-harness.sql, 20261202200000_social_publications_facebook.sql,
--        20261203100000_social_publications_optional_text_auto_link.sql (duas vezes: reaplicável) e este arquivo.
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
  ('11000000-0000-0000-0000-000000000001', 'importada-15490948', 'Importada', 'published', now() - interval '1 hour'),
  ('11000000-0000-0000-0000-000000000002', 'importada-2-15490949', 'Importada 2', 'published', now() - interval '1 hour'),
  ('11000000-0000-0000-0000-000000000003', 'nova-sem-origem', 'Nova', 'published', now() - interval '1 hour'),
  ('11000000-0000-0000-0000-000000000004', 'origem-estranha-1', 'Origem estranha', 'published', now() - interval '1 hour'),
  ('11000000-0000-0000-0000-000000000005', 'rascunho-importado-15490950', 'Rascunho', 'draft', null),
  ('11000000-0000-0000-0000-000000000006', 'outra-fonte-15490951', 'Outra fonte', 'published', now() - interval '1 hour');
insert into public.article_external_sources (article_id, provider, source_url) values
  ('11000000-0000-0000-0000-000000000001', 'informativo_regional_legacy', 'https://www.informativoregional.net/geral/importada.15490948'),
  ('11000000-0000-0000-0000-000000000002', 'informativo_regional_legacy', 'https://www.informativoregional.net/geral/importada-2.15490949'),
  ('11000000-0000-0000-0000-000000000004', 'informativo_regional_legacy', 'https://jornalir.vercel.app/noticias/origem-estranha-1'),
  ('11000000-0000-0000-0000-000000000005', 'informativo_regional_legacy', 'https://www.informativoregional.net/geral/rascunho.15490950'),
  ('11000000-0000-0000-0000-000000000006', 'outro_provedor', 'https://www.informativoregional.net/geral/outra.15490951');

select pg_temp.expect('V0 restrição do texto: só o limite de 5.000',
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'social_publications_message_check'),
  'CHECK ((char_length(message) <= 5000))');

-- Homologação
update public.social_publication_settings set facebook_homologation_enabled = true, facebook_enabled = false;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('V1 texto vazio aceito; endereço vem da importação (não do navegador)',
  (select homologation::text || '|' || quote_literal(message) || '|' || link_override
     from public.request_social_publication('11000000-0000-0000-0000-000000000001', 'facebook', 'manual', '   ',
       null, '21000000-0000-0000-0000-000000000001', '{}'::jsonb, false, null)),
  'true|''''|https://www.informativoregional.net/geral/importada.15490948');
select pg_temp.expect('V2 endereço enviado pelo navegador é ignorado (nem Vercel, nem outro)',
  (select link_override from public.request_social_publication('11000000-0000-0000-0000-000000000002', 'facebook', 'manual', 'Com texto',
       null, '21000000-0000-0000-0000-000000000002', '{}'::jsonb, false, 'https://jornalir.vercel.app/noticias/importada-2')),
  'https://www.informativoregional.net/geral/importada-2.15490949');
select pg_temp.expect('V3 matéria sem origem importada => 22023', pg_temp.err($q$
  select public.request_social_publication('11000000-0000-0000-0000-000000000003', 'facebook', 'manual', '',
    null, '21000000-0000-0000-0000-000000000003', '{}'::jsonb, false, 'https://www.informativoregional.net/geral/x.1') $q$), '22023');
select pg_temp.expect('V4 origem fora dos hosts autorizados => 22023', pg_temp.err($q$
  select public.request_social_publication('11000000-0000-0000-0000-000000000004', 'facebook', 'manual', '',
    null, '21000000-0000-0000-0000-000000000004') $q$), '22023');
select pg_temp.expect('V5 origem de outro provedor não serve => 22023', pg_temp.err($q$
  select public.request_social_publication('11000000-0000-0000-0000-000000000006', 'facebook', 'manual', '',
    null, '21000000-0000-0000-0000-000000000006') $q$), '22023');
select pg_temp.expect('V6 rascunho continua recusado em "agora" => 22023', pg_temp.err($q$
  select public.request_social_publication('11000000-0000-0000-0000-000000000005', 'facebook', 'manual', '',
    null, '21000000-0000-0000-0000-000000000005') $q$), '22023');
select pg_temp.expect('V7 homologação segue só "agora" => 55000', pg_temp.err($q$
  select public.request_social_publication('11000000-0000-0000-0000-000000000005', 'facebook', 'on_publish', '',
    null, '21000000-0000-0000-0000-000000000007') $q$), '55000');
select pg_temp.expect('V8 texto acima de 5.000 => 22023', pg_temp.err(format(
  'select public.request_social_publication(%L, %L, %L, %L, null, %L)', '11000000-0000-0000-0000-000000000003', 'facebook', 'manual',
  repeat('x', 5001), '21000000-0000-0000-0000-000000000008')), '22023');
select pg_temp.expect('V9 idempotência mantida (mesma chave devolve o mesmo pedido)',
  (select (r.id = (select id from public.social_publications where request_key = '21000000-0000-0000-0000-000000000001'))::text
     from public.request_social_publication('11000000-0000-0000-0000-000000000001', 'facebook', 'manual', 'outro',
       null, '21000000-0000-0000-0000-000000000001') r), 'true');
select pg_temp.expect('V10 reserva do worker pega os pedidos de homologação com endereço',
  (select count(*)::text from public.claim_social_publications(5)), '2');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.expect('V11 permissão continua exigida => 42501', pg_temp.err($q$
  select public.request_social_publication('11000000-0000-0000-0000-000000000003', 'facebook', 'manual', '',
    null, '21000000-0000-0000-0000-000000000011') $q$), '42501');

-- Produção (após a troca do domínio): endereço sempre o oficial (link nulo aqui; o worker monta), texto vazio aceito
update public.social_publication_settings set facebook_homologation_enabled = false, facebook_enabled = true;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect('V12 produção: texto vazio aceito, endereço do navegador ignorado, sem homologação',
  (select homologation::text || '|' || coalesce(link_override, 'null')
     from public.request_social_publication('11000000-0000-0000-0000-000000000003', 'facebook', 'manual', '',
       null, '21000000-0000-0000-0000-000000000012', '{}'::jsonb, false, 'https://www.informativoregional.net/geral/x.1')),
  'false|null');
select pg_temp.as_user(null);

select pg_temp.expect('V13 privilégios inalterados (anon sem acesso; authenticated executa)',
  (select has_function_privilege('anon', 'public.request_social_publication(uuid,text,text,text,timestamptz,uuid,jsonb,boolean,text)', 'execute')::text
     || ':' || has_function_privilege('authenticated', 'public.request_social_publication(uuid,text,text,text,timestamptz,uuid,jsonb,boolean,text)', 'execute')::text),
  'false:true');
select pg_temp.expect('V14 tabela continua sem escrita direta pelo navegador',
  (select (has_table_privilege('authenticated', 'public.social_publications', 'insert')
        or has_table_privilege('authenticated', 'public.social_publications', 'update'))::text), 'false');
