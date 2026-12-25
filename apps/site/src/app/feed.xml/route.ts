import { getCachedRssXml } from "../../lib/public/cachedPortalFeeds";
import { feedUnavailable, xmlResponse } from "../../lib/public/feedResponse";
import { RSS_CACHE_CONTROL } from "../../lib/public/portalFeeds";

export const dynamic = "force-dynamic";

/** RSS 2.0 das matérias mais recentes, montado no banco (CDN 5 min). */
export async function GET(): Promise<Response> {
  try {
    return xmlResponse(await getCachedRssXml(), RSS_CACHE_CONTROL);
  } catch {
    return feedUnavailable();
  }
}
