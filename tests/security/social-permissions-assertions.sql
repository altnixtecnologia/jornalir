-- Permissões das redes sociais (migration 20261208100000) — SOMENTE banco descartável.
-- Pré-requisito: ver social-permissions-real-functions.sql (ordem completa no cabeçalho dele).
-- Nenhuma publicação real: as RPCs só gravam no banco descartável (não há Meta, worker nem rede).
\set ON_ERROR_STOP 1

create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got;
end $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$ select set_config('test.uid', coalesce(p_uid::text, ''), false) $$;
-- Linhas visíveis numa tabela para um usuário, sob a role authenticated (RLS de verdade).
create or replace function pg_temp.visible(p_uid uuid, p_table text) returns text language plpgsql as $$
declare n int;
begin
  perform pg_temp.as_user(p_uid);
  execute 'set role authenticated';
  execute format('select count(*) from public.%I', p_table) into n;
  execute 'reset role';
  return n::text;
exception when others then execute 'reset role'; return sqlstate;
end $$;
-- SQLSTATE de uma chamada como usuário autenticado ('ok' se passou).
create or replace function pg_temp.call_as(p_uid uuid, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.as_user(p_uid);
  execute 'set role authenticated';
  execute p_sql;
  execute 'reset role';
  return 'ok';
exception when others then execute 'reset role'; return sqlstate;
end $$;

insert into public.profiles values ('00000000-0000-0000-0000-0000000000c3', 'Operador sem Editorial', 'operator', true) on conflict do nothing;
insert into auth.users values ('00000000-0000-0000-0000-0000000000c3', now()) on conflict do nothing;
insert into public.staff_memberships values ('00000000-0000-0000-0000-0000000000c3') on conflict do nothing;
insert into public.articles (id, slug, title, status, published_at)
  values ('20000000-0000-0000-0000-000000000001', 'perm-publicada', 'Publicada', 'published', now() - interval '1 hour')
  on conflict (id) do nothing;

\set OWNER '''00000000-0000-0000-0000-00000000000f'''
\set ADMIN '''00000000-0000-0000-0000-00000000000d'''
\set OPOK  '''00000000-0000-0000-0000-0000000000c1'''
\set OPNO  '''00000000-0000-0000-0000-0000000000c2'''
\set OPOUT '''00000000-0000-0000-0000-0000000000c3'''

-- ---------- ANTES: reprodução do defeito ----------
select pg_temp.expect('A1 operador autorizado: staff_can_module_action(materias_publicar)',
  (select pg_temp.call_as(:OPOK, 'select 1 where public.staff_can_module_action(''editorial'',''materias_publicar'')')), 'ok');
select pg_temp.expect('A2 DEFEITO: operador autorizado NÃO lê as configurações das redes', pg_temp.visible(:OPOK, 'social_publication_settings'), '0');
select pg_temp.expect('A3 DEFEITO: operador autorizado NÃO lê o histórico', pg_temp.visible(:OPOK, 'social_publications'), '0');
select pg_temp.expect('A4 proprietário lê as configurações (por isso só ele publicava)', pg_temp.visible(:OWNER, 'social_publication_settings'), '1');

-- ---------- Aplica a migration ----------
\ir ../../supabase/migrations/20261208100000_social_network_publish_permissions.sql

-- ---------- DEPOIS ----------
select pg_temp.expect('B1 proprietário lê configurações', pg_temp.visible(:OWNER, 'social_publication_settings'), '1');
select pg_temp.expect('B2 administrador lê configurações', pg_temp.visible(:ADMIN, 'social_publication_settings'), '1');
select pg_temp.expect('B3 operador autorizado lê configurações', pg_temp.visible(:OPOK, 'social_publication_settings'), '1');
select pg_temp.expect('B4 operador sem publicar (Editorial visível) lê configurações', pg_temp.visible(:OPNO, 'social_publication_settings'), '1');
select pg_temp.expect('B5 operador sem o módulo Editorial NÃO lê', pg_temp.visible(:OPOUT, 'social_publication_settings'), '0');
select pg_temp.expect('B6 operador sem o módulo Editorial NÃO lê o histórico', pg_temp.visible(:OPOUT, 'social_publications'), '0');
select pg_temp.expect('B7 operador autorizado lê o histórico (2 pedidos do preparo)',
  pg_temp.visible(:OPOK, 'social_publications'), (select count(*)::text from public.social_publications));

select pg_temp.expect('B8 acesso preservado: autorizado recebeu facebook_publicar e instagram_publicar',
  (select string_agg(action_key, ',' order by action_key) from public.staff_module_action_permissions
    where profile_id = :OPOK and action_key in ('facebook_publicar', 'instagram_publicar') and allowed), 'facebook_publicar,instagram_publicar');
select pg_temp.expect('B9 nenhum privilégio novo a quem não publicava',
  (select count(*)::text from public.staff_module_action_permissions where profile_id in (:OPNO, :OPOUT) and action_key like '%_publicar'), '0');
select pg_temp.expect('B10 admin/owner sem linhas (liberados pelo papel)',
  (select count(*)::text from public.staff_module_action_permissions where profile_id in (:OWNER, :ADMIN)), '0');

-- Reaplicar não duplica nada (antes de mexer nas concessões abaixo)
\ir ../../supabase/migrations/20261208100000_social_network_publish_permissions.sql
select pg_temp.expect('B11 reaplicação idempotente (mesmas 2 concessões)',
  (select count(*)::text from public.staff_module_action_permissions where action_key in ('facebook_publicar', 'instagram_publicar')), '2');

-- RPCs: 42501 = sem permissão. Qualquer outro resultado = passou da permissão (pode parar numa validação seguinte).
\set IG 'select public.request_instagram_publication(''20000000-0000-0000-0000-000000000001'', ''Legenda'', gen_random_uuid())'
\set FB 'select public.request_social_publication(''20000000-0000-0000-0000-000000000001'', ''facebook'', ''manual'', '''', null, gen_random_uuid())'
select pg_temp.expect('C1 proprietário passa na permissão do Instagram', (pg_temp.call_as(:OWNER, :'IG') <> '42501')::text, 'true');
select pg_temp.expect('C2 administrador passa na permissão do Instagram', (pg_temp.call_as(:ADMIN, :'IG') <> '42501')::text, 'true');
select pg_temp.expect('C3 operador autorizado passa no Instagram', (pg_temp.call_as(:OPOK, :'IG') <> '42501')::text, 'true');
select pg_temp.expect('C4 operador autorizado passa no Facebook', (pg_temp.call_as(:OPOK, :'FB') <> '42501')::text, 'true');
select pg_temp.expect('C5 operador sem permissão: Instagram recusado', pg_temp.call_as(:OPNO, :'IG'), '42501');
select pg_temp.expect('C6 operador sem permissão: Facebook recusado', pg_temp.call_as(:OPNO, :'FB'), '42501');
select pg_temp.expect('C7 operador sem Editorial: recusado', pg_temp.call_as(:OPOUT, :'IG'), '42501');

-- Permissão por rede: tirar só o Instagram mantém Facebook; materias_publicar sozinho não libera redes.
update public.staff_module_action_permissions set allowed = false where profile_id = :OPOK and action_key = 'instagram_publicar';
select pg_temp.expect('D1 sem instagram_publicar: Instagram recusado', pg_temp.call_as(:OPOK, :'IG'), '42501');
select pg_temp.expect('D2 sem instagram_publicar: Facebook continua', (pg_temp.call_as(:OPOK, :'FB') <> '42501')::text, 'true');
insert into public.staff_module_action_permissions values (:OPNO, 'editorial', 'materias_publicar', true);
select pg_temp.expect('D3 só materias_publicar (concedido depois): redes recusadas', pg_temp.call_as(:OPNO, :'IG'), '42501');

-- Catálogo
do $$ begin
  insert into public.staff_module_action_permissions values ('00000000-0000-0000-0000-0000000000c2', 'editorial', 'facebook_publicar', false);
  begin
    insert into public.staff_module_action_permissions values ('00000000-0000-0000-0000-0000000000c2', 'editorial', 'tiktok_publicar', true);
    raise exception 'FALHOU E2: ação desconhecida aceita';
  exception when check_violation then raise notice 'OK  E2 CHECK recusa ação desconhecida';
  end;
end $$;

-- ---------- F: cancelar, tentar novamente e republicar (04/12/2026) ----------
-- Pedidos inseridos diretamente (superusuário) em matérias próprias, para não esbarrar no índice de pedido ativo.
update public.staff_module_action_permissions set allowed = true where profile_id = :OPOK and action_key = 'instagram_publicar';
update public.social_publication_settings set facebook_homologation_enabled = true, instagram_enabled = true;
insert into public.articles (id, slug, title, status, published_at) values
  ('20000000-0000-0000-0000-0000000000f1', 'perm-f1', 'F1', 'published', now() - interval '1 hour'),
  ('20000000-0000-0000-0000-0000000000f2', 'perm-f2', 'F2', 'published', now() - interval '1 hour'),
  ('20000000-0000-0000-0000-0000000000f3', 'perm-f3', 'F3', 'published', now() - interval '1 hour')
on conflict (id) do nothing;
insert into public.social_publications (id, article_id, network, mode, status, message, scheduled_for, request_key, requested_by, homologation) values
  ('30000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000f1', 'facebook', 'scheduled', 'scheduled', 'Programado', now() + interval '1 day', gen_random_uuid(), :OWNER, false),
  ('30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000f2', 'facebook', 'manual', 'failed', 'Falhou', null, gen_random_uuid(), :OWNER, true),
  ('30000000-0000-0000-0000-0000000000a3', '20000000-0000-0000-0000-0000000000f3', 'instagram', 'manual', 'uncertain', 'Incerto', null, gen_random_uuid(), :OWNER, false);

select pg_temp.expect('F1 sem permissão: cancelar recusado', pg_temp.call_as(:OPNO, 'select public.cancel_social_publication(''30000000-0000-0000-0000-0000000000a1'')'), '42501');
select pg_temp.expect('F2 operador autorizado cancela o programado', pg_temp.call_as(:OPOK, 'select public.cancel_social_publication(''30000000-0000-0000-0000-0000000000a1'')'), 'ok');
select pg_temp.expect('F3 situação após cancelar', (select status from public.social_publications where id = '30000000-0000-0000-0000-0000000000a1'), 'cancelled');
select pg_temp.expect('F4 sem permissão: nova tentativa no Facebook recusada', pg_temp.call_as(:OPNO, 'select public.retry_social_publication(''30000000-0000-0000-0000-0000000000a2'')'), '42501');
select pg_temp.expect('F5 operador autorizado repete o que falhou (homologação manual)', pg_temp.call_as(:OPOK, 'select public.retry_social_publication(''30000000-0000-0000-0000-0000000000a2'')'), 'ok');
select pg_temp.expect('F6 situação após nova tentativa', (select status from public.social_publications where id = '30000000-0000-0000-0000-0000000000a2'), 'scheduled');
select pg_temp.expect('F7 Instagram incerto sem confirmação: recusado pela regra (não pela permissão)', pg_temp.call_as(:OPOK, 'select public.retry_instagram_publication(''30000000-0000-0000-0000-0000000000a3'')'), '55000');
select pg_temp.expect('F8 sem permissão: nova tentativa no Instagram recusada', pg_temp.call_as(:OPNO, 'select public.retry_instagram_publication(''30000000-0000-0000-0000-0000000000a3'', true)'), '42501');
select pg_temp.expect('F9 operador autorizado confirma e repete no Instagram', pg_temp.call_as(:OPOK, 'select public.retry_instagram_publication(''30000000-0000-0000-0000-0000000000a3'', true)'), 'ok');
-- Republicação: já há pedido publicado/ativo na matéria → sem confirmação pede confirmação; com confirmação passa da regra.
update public.social_publications set status = 'published', external_post_id = 'x_1', shared_at = now() where id = '30000000-0000-0000-0000-0000000000a2';
select pg_temp.expect('F10 sem permissão: republicar recusado', pg_temp.call_as(:OPNO,
  'select public.request_social_publication(''20000000-0000-0000-0000-0000000000f2'', ''facebook'', ''manual'', '''', null, gen_random_uuid(), ''{}''::jsonb, true)'), '42501');
select pg_temp.expect('F11 operador autorizado: republicar passa da permissão',
  (pg_temp.call_as(:OPOK, 'select public.request_social_publication(''20000000-0000-0000-0000-0000000000f2'', ''facebook'', ''manual'', '''', null, gen_random_uuid(), ''{}''::jsonb, true)') <> '42501')::text, 'true');
