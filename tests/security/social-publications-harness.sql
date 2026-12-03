-- Harness mínimo para testar 20261202200000_social_publications_facebook.sql num Postgres DESCARTÁVEL (nunca produção).
-- Simula apenas o que a migration usa: auth.uid(), Vault, pg_net, pg_cron, perfis, matérias, mídias, auditoria e as funções
-- de permissão (staff_can_module_action / has_staff_module_access) controladas pela tabela test_perms.
--   psql -v ON_ERROR_STOP=1 -f tests/security/social-publications-harness.sql
--   psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261202200000_social_publications_facebook.sql
--   psql -v ON_ERROR_STOP=1 -f tests/security/social-publications-assertions.sql
-- Texto opcional e endereço automático (03/12/2026), em outro banco descartável: harness, as duas migrations e
--   psql -v ON_ERROR_STOP=1 -f tests/security/social-publications-v2-assertions.sql
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;

create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values ('edition_materias_cron_secret', repeat('s', 40)) on conflict do nothing;

create schema if not exists net;
create table if not exists net.calls (id bigserial primary key, url text, headers jsonb, at timestamptz default now());
create or replace function net.http_get(url text, headers jsonb default '{}', timeout_milliseconds int default 1000) returns bigint
language sql as $$ insert into net.calls(url, headers) values (url, headers) returning id $$;

create schema if not exists cron;
create table if not exists cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
create or replace function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  insert into cron.job(jobname, schedule, command) values (p_name, p_schedule, p_command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create or replace function cron.unschedule(p_job bigint) returns boolean language sql as $$ delete from cron.job where jobid = p_job returning true $$;
create or replace function cron.alter_job(job_id bigint, active boolean) returns void language sql as $$ update cron.job set active = alter_job.active where jobid = job_id $$;

create table if not exists public.profiles (id uuid primary key, name text, role text, active boolean default true);
create table if not exists public.articles (
  id uuid primary key default gen_random_uuid(), slug text, title text not null, status text not null default 'draft',
  scheduled_at timestamptz, published_at timestamptz
);
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(), user_id uuid, entity_type text, entity_id uuid, action text, metadata jsonb,
  created_at timestamptz default now()
);
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(), public_url text, alt_text text, caption text, credit text, width int, height int
);
create table if not exists public.article_media (
  id uuid primary key default gen_random_uuid(), article_id uuid, media_id uuid, role text, sort_order int default 0,
  caption_override text, credit_override text
);
-- Definição de produção (lida do catálogo em 02/12/2026) antes da migration.
create or replace view public.public_article_media as
 select am.article_id, am.media_id, am.role, am.sort_order, ma.public_url as url, ma.alt_text,
    coalesce(am.caption_override, ma.caption) as caption, coalesce(am.credit_override, ma.credit) as credit
   from public.article_media am
     join public.articles a on a.id = am.article_id and a.status = 'published'::text
     join public.media_assets ma on ma.id = am.media_id;

-- Origem das matérias importadas (estrutura de produção reduzida; usada pela migration 20261203100000).
create table if not exists public.article_external_sources (
  id uuid primary key default gen_random_uuid(), article_id uuid not null, provider text not null, source_url text,
  unique (article_id, provider)
);

create table if not exists public.test_perms (uid uuid, action text);
create or replace function public.staff_can_module_action(p_module text, p_action text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.test_perms where uid = (select auth.uid()) and action = p_action) $$;
create or replace function public.has_staff_module_access(p_module text, p_write boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$ select (select auth.uid()) is not null $$;
