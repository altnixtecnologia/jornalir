import { getCachedSitemapXml } from "../../../lib/public/cachedPortalFeeds";
import { feedUnavailable, xmlResponse } from "../../../lib/public/feedResponse";
import { parseSitemapPart, SITEMAP_CACHE_CONTROL } from "../../../lib/public/portalFeeds";

export const dynamic = "force-dynamic";

/** `/sitemaps/paginas.xml` e `/sitemaps/noticias-<n>.xml`. Nome fora do padrão: 404 (sem tocar no banco). */
export async function GET(_request: Request, { params }: { params: Promise<{ part: string }> }): Promise<Response> {
  const { part } = await params;
  const parsed = parseSitemapPart(part);
  if (!parsed) return new Response("Não encontrado.", { status: 404, headers: { "Cache-Control": "public, max-age=0, s-maxage=3600" } });
  try {
    return xmlResponse(await getCachedSitemapXml(parsed), SITEMAP_CACHE_CONTROL);
  } catch {
    return feedUnavailable();
  }
}
