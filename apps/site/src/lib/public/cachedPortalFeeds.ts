import "server-only";
import { unstable_cache } from "next/cache";
import { getPublicSupabaseClient } from "./supabasePublicClient";
import { PUBLIC_CACHE_TAGS as T } from "./publicCachePolicy";
import { fetchRssXml, fetchSitemapXml, siteBaseUrl, type SitemapRequest } from "./portalFeeds";

/**
 * Sitemap/RSS em cache no servidor (Data Cache, invalidado pela tag de matérias/editorias) e no CDN (cabeçalho da rota).
 * O banco faz o trabalho; a função da Vercel roda no máximo algumas vezes por hora. Falha lança dentro da função em
 * cache, então nunca fica guardada.
 */
const KEY = "pub-v1";
const TAGS = [T.articles, T.sections];

const sitemapCached = unstable_cache(
  (kind: SitemapRequest["kind"], part: number, base: string) =>
    fetchSitemapXml(getPublicSupabaseClient(), kind === "articles" ? { kind, part } : { kind }, base),
  [KEY, "sitemap"],
  { tags: TAGS, revalidate: 3600 },
);
export function getCachedSitemapXml(request: SitemapRequest): Promise<string> {
  return sitemapCached(request.kind, request.kind === "articles" ? request.part : 0, siteBaseUrl());
}

const rssCached = unstable_cache((base: string) => fetchRssXml(getPublicSupabaseClient(), base), [KEY, "rss"], { tags: TAGS, revalidate: 300 });
export function getCachedRssXml(): Promise<string> {
  return rssCached(siteBaseUrl());
}
