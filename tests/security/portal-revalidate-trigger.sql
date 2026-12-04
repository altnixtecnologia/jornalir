-- Teste em banco DESCARTÁVEL da migration 20261207100000 (nunca produção).
--   psql -f tests/security/portal-revalidate-trigger.sql  (cria um ambiente mínimo, aplica a migration e confere)
\set ON_ERROR_STOP 1
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema if not exists net;
create table if not exists net.posts (id bigserial primary key, url text, body jsonb, headers jsonb);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net.posts(url, body, headers) values (url, body, headers) returning id $$;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator; end if; end $$;
create table if not exists public.articles (id uuid primary key default gen_random_uuid(), slug text, title text, status text not null default 'draft',
  scheduled_at timestamptz, published_at timestamptz);
create or replace function public.publish_due_scheduled_articles() returns void language plpgsql security definer set search_path = public as $$
declare r record; begin
  for r in select id from public.articles where status = 'scheduled' and scheduled_at is not null and scheduled_at <= now() loop
    update public.articles set status = 'published', published_at = scheduled_at, scheduled_at = null where id = r.id;
  end loop; end $$;

\i supabase/migrations/20261207100000_portal_revalidate_on_article_status.sql

create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got; end $$;

insert into public.articles (id, slug, title, status, scheduled_at) values
  ('20000000-0000-0000-0000-000000000001', 'prog', 'Programada', 'scheduled', now() - interval '1 minute'),
  ('20000000-0000-0000-0000-000000000002', 'rasc', 'Rascunho', 'draft', null);

-- Sem configuração no Vault: nenhuma chamada, publicação acontece normalmente
select public.publish_due_scheduled_articles();
select pg_temp.expect('P1 sem Vault: publicada e nenhuma chamada',
  (select status from public.articles where slug = 'prog') || ':' || (select count(*) from net.posts), 'published:0');

-- Com configuração: entrada e saída do ar avisam; outras mudanças não
insert into vault.decrypted_secrets values ('portal_revalidate_url', 'https://portal.exemplo/api/revalidar'), ('portal_revalidate_secret', repeat('k', 40));
update public.articles set status = 'draft' where slug = 'prog';
select pg_temp.expect('P2 despublicar avisa', (select count(*)::text from net.posts), '1');
select pg_temp.expect('P2b corpo e autorização',
  (select (body = '{"events":["article"]}'::jsonb)::text || ':' || (headers ->> 'Authorization' = 'Bearer ' || repeat('k', 40))::text from net.posts order by id desc limit 1), 'true:true');
update public.articles set status = 'scheduled', scheduled_at = now() - interval '1 second' where slug = 'prog';
select pg_temp.expect('P3 programar (fora do ar -> fora do ar) não avisa', (select count(*)::text from net.posts), '1');
select public.publish_due_scheduled_articles();
select pg_temp.expect('P4 publicação programada pelo pg_cron avisa', (select count(*)::text from net.posts), '2');
update public.articles set title = 'Outro título' where slug = 'prog';
update public.articles set status = 'adjusting' where slug = 'rasc';
select pg_temp.expect('P5 título e rascunho->ajuste não avisam', (select count(*)::text from net.posts), '2');
update vault.decrypted_secrets set decrypted_secret = 'http://inseguro/api/revalidar' where name = 'portal_revalidate_url';
update public.articles set status = 'draft' where slug = 'prog';
select pg_temp.expect('P6 URL sem HTTPS: nenhuma chamada', (select count(*)::text from net.posts), '2');
-- Sem duplicidade: várias matérias publicadas na MESMA execução do pg_cron = um aviso só
update vault.decrypted_secrets set decrypted_secret = 'https://portal.exemplo/api/revalidar' where name = 'portal_revalidate_url';
insert into public.articles (slug, title, status, scheduled_at) values ('p2', 'P2', 'scheduled', now() - interval '1 minute'), ('p3', 'P3', 'scheduled', now() - interval '1 minute'), ('p4', 'P4', 'scheduled', now() - interval '1 minute');
select public.publish_due_scheduled_articles();
select pg_temp.expect('P9 três publicadas pelo pg_cron, um aviso', (select count(*)::text from net.posts), '3');
-- Escrita pela API (PostgREST conecta como authenticator): o sistema já avisa; o gatilho não duplica
grant usage on schema public to authenticator; grant select, update on public.articles to authenticator;
set session authorization authenticator;
update public.articles set status = 'draft' where slug = 'p2';
reset session authorization;
select pg_temp.expect('P10 despublicação pela API não duplica o aviso do sistema', (select count(*)::text from net.posts), '3');
-- Falha do pg_net não desfaz a publicação
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$ begin raise exception 'pg_net fora'; end $$;
update public.articles set status = 'published' where slug = 'prog';
select pg_temp.expect('P7 falha do pg_net não impede a publicação', (select status from public.articles where slug = 'prog'), 'published');
select pg_temp.expect('P8 navegador sem execução da função',
  (has_function_privilege('authenticated', 'public.notify_portal_article_visibility()', 'EXECUTE'))::text, 'false');
