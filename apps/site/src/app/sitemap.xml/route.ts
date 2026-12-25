import { getCachedSitemapXml } from "../../lib/public/cachedPortalFeeds";
import { feedUnavailable, xmlResponse } from "../../lib/public/feedResponse";
import { SITEMAP_CACHE_CONTROL } from "../../lib/public/portalFeeds";

export const dynamic = "force-dynamic";

/** Índice do sitemap: o XML é montado no banco; esta rota só repassa (CDN 1 h). */
export async function GET(): Promise<Response> {
  try {
    return xmlResponse(await getCachedSitemapXml({ kind: "index" }), SITEMAP_CACHE_CONTROL);
  } catch {
    return feedUnavailable();
  }
}
