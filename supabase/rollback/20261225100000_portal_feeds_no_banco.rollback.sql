-- Reverte 20261225100000_portal_feeds_no_banco.sql. Só remove funções novas; nenhum dado é tocado.
drop function if exists public.portal_rss_xml(text, int);
drop function if exists public.portal_sitemap_articles_xml(text, int);
drop function if exists public.portal_sitemap_pages_xml(text);
drop function if exists public.portal_sitemap_index_xml(text);
drop function if exists public.portal_rfc822(timestamptz);
drop function if exists public.portal_base_url(text);
drop function if exists public.portal_xml_escape(text);
