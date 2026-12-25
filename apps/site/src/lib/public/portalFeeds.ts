import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Sitemap e RSS do portal (25/12/2026). O XML é MONTADO NO BANCO (funções `portal_*_xml`, migration
 * 20261225100000); aqui só ficam funções puras: URL-base, interpretação do nome da parte e chamada da função.
 * Sem dependência do Next, para teste direto.
 */
export const DEFAULT_SITE_URL = "https://jornalir.vercel.app";

/** Mesmo valor do `metadataBase` do layout: ao adotar o domínio oficial, basta definir NEXT_PUBLIC_SITE_URL. */
export function siteBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+/i.test(raw) ? raw : DEFAULT_SITE_URL;
}

export type SitemapRequest =
  | { kind: "index" }
  | { kind: "pages" }
  | { kind: "articles"; part: number };

const PART_NAME = /^(?:paginas|noticias-([1-9][0-9]{0,3}))\.xml$/;

/** `paginas.xml` | `noticias-<n>.xml` (n de 1 a 9999). Qualquer outra coisa é inválida (404). */
export function parseSitemapPart(name: string): SitemapRequest | null {
  const match = PART_NAME.exec(name);
  if (!match) return null;
  return match[1] ? { kind: "articles", part: Number(match[1]) } : { kind: "pages" };
}

export const RSS_DEFAULT_LIMIT = 30;

/** Sitemap: 1 h no CDN (as partes antigas nunca mudam). RSS: 5 min. Falhas nunca são guardadas. */
export const SITEMAP_CACHE_CONTROL = "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";
export const RSS_CACHE_CONTROL = "public, max-age=0, s-maxage=300, stale-while-revalidate=3600";

export async function fetchSitemapXml(client: Pick<SupabaseClient, "rpc">, request: SitemapRequest, base: string): Promise<string> {
  const call =
    request.kind === "index"
      ? client.rpc("portal_sitemap_index_xml", { p_base: base })
      : request.kind === "pages"
        ? client.rpc("portal_sitemap_pages_xml", { p_base: base })
        : client.rpc("portal_sitemap_articles_xml", { p_base: base, p_part: request.part });
  return assertXml(await call);
}

export async function fetchRssXml(client: Pick<SupabaseClient, "rpc">, base: string, limit = RSS_DEFAULT_LIMIT): Promise<string> {
  return assertXml(await client.rpc("portal_rss_xml", { p_base: base, p_limit: limit }));
}

function assertXml(result: { data: unknown; error: { message: string } | null }): string {
  if (result.error) throw new Error(result.error.message);
  if (typeof result.data !== "string" || !result.data.startsWith("<?xml")) throw new Error("Resposta do banco não é XML.");
  return result.data;
}
