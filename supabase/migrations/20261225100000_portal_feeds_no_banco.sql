-- Portal: sitemap e RSS gerados NO BANCO (25/12/2026).
--
-- Motivo: a Vercel gratuita tem limites de execução/transferência; o banco já é pago e monta XML com uma consulta.
-- A rota do portal só repassa o texto pronto (em cache de CDN), sem montar nada em JavaScript.
--
-- Segurança: funções SECURITY INVOKER (padrão) que leem APENAS as views públicas `public_*` já liberadas ao `anon`.
-- Nenhuma tabela-base, nenhum dado privado. Não altera dados existentes. Reversão: supabase/rollback/20261225100000_*.
--
-- O sitemap é dividido porque há ~24 mil matérias: um arquivo único passaria de 4,5 MB (limite de resposta da Vercel).
-- As partes de matérias seguem ordem CRONOLÓGICA CRESCENTE: matéria nova só entra na última parte, então as antigas
-- ficam estáveis (e em cache) para sempre.

create or replace function public.portal_xml_escape(p text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select replace(replace(replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&apos;')
$$;

create or replace function public.portal_base_url(p text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select regexp_replace(btrim(coalesce(p, '')), '/+$', '')
$$;

-- Data/hora no formato do RSS (RFC 822), sem depender do idioma configurado no servidor.
create or replace function public.portal_rfc822(ts timestamptz)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select (array['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])[extract(dow from ts at time zone 'UTC')::int + 1]
    || ', ' || to_char(ts at time zone 'UTC', 'DD') || ' '
    || (array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'])[extract(month from ts at time zone 'UTC')::int]
    || ' ' || to_char(ts at time zone 'UTC', 'YYYY HH24:MI:SS') || ' GMT'
$$;

-- Índice: páginas fixas + uma entrada por parte de 5.000 matérias.
create or replace function public.portal_sitemap_index_xml(p_base text)
returns text
language sql
stable
set search_path = public, pg_catalog
as $$
  with b as (select public.portal_base_url(p_base) as base),
  total as (select count(*)::int as n from public.public_articles),
  parts as (select generate_series(1, greatest(1, ceil((select n from total) / 5000.0)::int)) as p)
  select '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
    || '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    || '<sitemap><loc>' || public.portal_xml_escape(b.base) || '/sitemaps/paginas.xml</loc></sitemap>'
    || coalesce((
         select string_agg('<sitemap><loc>' || public.portal_xml_escape(b.base) || '/sitemaps/noticias-' || parts.p || '.xml</loc></sitemap>', '' order by parts.p)
         from parts
       ), '')
    || '</sitemapindex>'
  from b
$$;

-- Páginas fixas + editorias.
create or replace function public.portal_sitemap_pages_xml(p_base text)
returns text
language sql
stable
set search_path = public, pg_catalog
as $$
  with b as (select public.portal_base_url(p_base) as base),
  fixed(path, freq, prio) as (
    values ('/', 'hourly', '1.0'), ('/noticias', 'hourly', '0.9'), ('/jornal-online', 'daily', '0.8'),
           ('/sobre', 'monthly', '0.4'), ('/contato', 'monthly', '0.4'), ('/assine', 'monthly', '0.4'),
           ('/aplicativo', 'monthly', '0.4'), ('/privacidade', 'yearly', '0.2')
  ),
  sections as (
    select '/editoria/' || s.slug as path, 'hourly' as freq, '0.7' as prio
    from public.public_editorial_sections s
    where s.slug ~ '^[a-z0-9-]+$'
  ),
  urls as (select * from fixed union all select * from sections)
  select '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
    || '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    || coalesce((
         select string_agg('<url><loc>' || public.portal_xml_escape(b.base || u.path) || '</loc><changefreq>' || u.freq || '</changefreq><priority>' || u.prio || '</priority></url>', '' order by u.path)
         from urls u
       ), '')
    || '</urlset>'
  from b
$$;

-- Parte N (a partir de 1) das matérias, 5.000 por parte, ordem cronológica crescente.
create or replace function public.portal_sitemap_articles_xml(p_base text, p_part int)
returns text
language sql
stable
set search_path = public, pg_catalog
as $$
  with b as (select public.portal_base_url(p_base) as base),
  chunk as (
    select a.slug, a.id, a.published_at,
           coalesce(a.editorial_edited_at, a.updated_at, a.published_at) as lastmod
    from public.public_articles a
    where a.slug ~ '^[a-z0-9-]+$' and greatest(coalesce(p_part, 1), 1) >= 1
    order by a.published_at, a.id
    offset (greatest(coalesce(p_part, 1), 1) - 1) * 5000
    limit 5000
  )
  select '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
    || '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    || coalesce((
         select string_agg('<url><loc>' || public.portal_xml_escape(b.base || '/noticias/' || c.slug) || '</loc><lastmod>'
                           || to_char(c.lastmod at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '</lastmod></url>', '' order by c.published_at, c.id)
         from chunk c
       ), '')
    || '</urlset>'
  from b
$$;

-- RSS 2.0 com as matérias mais recentes (limite 1..100).
create or replace function public.portal_rss_xml(p_base text, p_limit int default 30)
returns text
language sql
stable
set search_path = public, pg_catalog
as $$
  with b as (select public.portal_base_url(p_base) as base),
  items as (
    select a.slug, a.title, a.published_at,
           coalesce(nullif(btrim(a.subtitle), ''),
                    left(btrim(regexp_replace(regexp_replace(coalesce(a.body, ''), '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 280)) as descr,
           s.name as section_name
    from public.public_articles a
    left join public.public_editorial_sections s on s.id = a.section_id
    where a.slug ~ '^[a-z0-9-]+$'
    order by a.published_at desc, a.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 100)
  )
  select '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
    || '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
    || '<title>Informativo Regional</title>'
    || '<link>' || public.portal_xml_escape(b.base) || '/</link>'
    || '<description>Notícias da região: última hora, política, polícia, esporte e mais.</description>'
    || '<language>pt-BR</language>'
    || '<atom:link href="' || public.portal_xml_escape(b.base) || '/feed.xml" rel="self" type="application/rss+xml"/>'
    || coalesce((
         select string_agg(
           '<item><title>' || public.portal_xml_escape(i.title) || '</title>'
           || '<link>' || public.portal_xml_escape(b.base || '/noticias/' || i.slug) || '</link>'
           || '<guid isPermaLink="true">' || public.portal_xml_escape(b.base || '/noticias/' || i.slug) || '</guid>'
           || '<pubDate>' || public.portal_rfc822(i.published_at) || '</pubDate>'
           || case when i.section_name is not null then '<category>' || public.portal_xml_escape(i.section_name) || '</category>' else '' end
           || '<description>' || public.portal_xml_escape(i.descr) || '</description></item>',
           '' order by i.published_at desc)
         from items i
       ), '')
    || '</channel></rss>'
  from b
$$;

revoke all on function public.portal_sitemap_index_xml(text), public.portal_sitemap_pages_xml(text),
  public.portal_sitemap_articles_xml(text, int), public.portal_rss_xml(text, int) from public;
grant execute on function public.portal_xml_escape(text), public.portal_base_url(text), public.portal_rfc822(timestamptz),
  public.portal_sitemap_index_xml(text), public.portal_sitemap_pages_xml(text),
  public.portal_sitemap_articles_xml(text, int), public.portal_rss_xml(text, int) to anon, authenticated, service_role;
