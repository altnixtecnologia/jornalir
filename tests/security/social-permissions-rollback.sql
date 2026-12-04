-- Rode DEPOIS de social-permissions-assertions.sql (mesmo banco descartável).
\set ON_ERROR_STOP 1
\ir ../../supabase/rollback/20261208100000_social_network_publish_permissions.rollback.sql
\set IG 'select public.request_instagram_publication(''20000000-0000-0000-0000-000000000001'', ''Legenda'', gen_random_uuid())'
select pg_temp.expect('R1 após reversão: operador autorizado continua passando no Instagram', (pg_temp.call_as('00000000-0000-0000-0000-0000000000c1', :'IG') <> '42501')::text, 'true');
select pg_temp.expect('R2 após reversão: materias_publicar volta a valer para as redes', (pg_temp.call_as('00000000-0000-0000-0000-0000000000c2', :'IG') <> '42501')::text, 'true');
select pg_temp.expect('R3 após reversão: operador sem Editorial continua recusado', pg_temp.call_as('00000000-0000-0000-0000-0000000000c3', :'IG'), '42501');
select pg_temp.expect('R4 após reversão: leitura do painel continua corrigida', pg_temp.visible('00000000-0000-0000-0000-0000000000c1', 'social_publication_settings'), '1');
