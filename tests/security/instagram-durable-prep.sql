-- Preparo para 20261205100000 (SOMENTE banco descartável), depois de: social-publications-harness.sql, 20261202200000,
-- 20261203100000, 20261204100000. Completa a estrutura de articles usada pela view, registra as funções que NÃO podem
-- mudar e cria dois pedidos "processando" da versão anterior (um travado há 20 min, como o 2b51a2d7; um recente).
\set ON_ERROR_STOP 1
alter table public.articles
  add column if not exists internal_reference text, add column if not exists title_style jsonb,
  add column if not exists subtitle text, add column if not exists subtitle_style jsonb,
  add column if not exists section_id uuid, add column if not exists locality_id uuid,
  add column if not exists notification_mode text default 'none', add column if not exists origin text default 'manual',
  add column if not exists author_name text, add column if not exists newspaper_edition_id uuid,
  add column if not exists newspaper_page int, add column if not exists urgent boolean default false,
  add column if not exists archived_at timestamptz, add column if not exists created_by uuid,
  add column if not exists created_at timestamptz default now(), add column if not exists updated_at timestamptz default now(),
  add column if not exists editorial_sort_at timestamptz default now();

create table public.test_frozen as
  select proname, md5(prosrc) h from pg_proc
   where pronamespace = 'public'::regnamespace
     and proname in ('request_social_publication', 'claim_social_publications', 'retry_social_publication',
                     'invoke_social_publications_cron', 'finish_social_publication', 'mark_stale_social_publications_uncertain',
                     'request_instagram_publication', 'cancel_social_publication');

insert into public.profiles values ('00000000-0000-0000-0000-0000000000a1', 'Editor', 'operator', true) on conflict do nothing;
insert into public.test_perms values ('00000000-0000-0000-0000-0000000000a1', 'materias_publicar');
insert into public.articles (id, slug, title, status, published_at) values
  ('13000000-0000-0000-0000-000000000001', 'legado', 'Legado travado', 'published', now() - interval '1 day'),
  ('13000000-0000-0000-0000-000000000002', 'recente', 'Em andamento', 'published', now() - interval '1 day');
insert into public.social_publications (id, article_id, network, mode, status, message, request_key, requested_by, attempts, processing_started_at)
values
  ('2b51a2d7-5476-4668-b2bf-d7fa676b6457', '13000000-0000-0000-0000-000000000001', 'instagram', 'manual', 'processing', 'LEGENDA',
   gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 1, now() - interval '20 minutes'),
  ('2b51a2d7-0000-4000-8000-000000000002', '13000000-0000-0000-0000-000000000002', 'instagram', 'manual', 'processing', 'LEGENDA',
   gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 1, now() - interval '1 minute');
