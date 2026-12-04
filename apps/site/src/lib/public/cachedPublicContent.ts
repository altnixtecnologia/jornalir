import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import type { PublicSiteAds } from "./siteAdsService";
import { fetchPublicSiteAdEntries } from "./siteAdsService";
import { fetchSiteAssineEnabledStrict } from "./siteOfferSettingsService";
import {
  getPublicArticleBySlug,
  getReadAlso,
  listPublicArticles,
  listPublicArticlesPage,
  listPublicLocalities,
  listPublicPlacement,
  listPublicSections,
  type PagedArticles,
  type PublicTaxonomyDeps,
} from "./publicContentService";
import { PUBLIC_CACHE_TAGS as T, PUBLIC_CACHE_TTL as TTL } from "./publicCachePolicy";
import type { PublicArticle, PublicPlacementType } from "./types";

/**
 * Leituras públicas do SERVIDOR do portal, em cache (Data Cache do Next 15 via unstable_cache: compartilhado entre as
 * instâncias da Vercel, invalidado por tag e com expiração de segurança). O cliente Supabase continua com
 * `cache: "no-store"` no fetch: só esta camada guarda (sem cache duplicado de fetch). Falhas LANÇAM dentro da função em
 * cache, então nunca ficam guardadas; a página aplica a mesma degradação de antes, fora do cache.
 * `cache()` do React evita repetir a mesma leitura dentro de uma renderização.
 */
const KEY = "pub-v1";

const sectionsCached = unstable_cache(() => listPublicSections(), [KEY, "sections"], { tags: [T.sections], revalidate: TTL.taxonomy });
const localitiesCached = unstable_cache(() => listPublicLocalities(), [KEY, "localities"], { tags: [T.localities], revalidate: TTL.taxonomy });

export const getCachedSections = cache(() => sectionsCached());
export const getCachedLocalities = cache(() => localitiesCached());

/** Taxonomia em cache injetada nas montagens (uma consulta por hora, não uma por listagem). */
const deps: PublicTaxonomyDeps = { sections: getCachedSections, localities: getCachedLocalities };
const EDITORIAL = { tags: [T.articles, T.sections, T.localities], revalidate: TTL.editorial };

const placementCached = unstable_cache((type: PublicPlacementType) => listPublicPlacement(type, deps), [KEY, "placement"], EDITORIAL);
export const getCachedPlacement = cache((type: PublicPlacementType) => placementCached(type));

const articleCached = unstable_cache(
  (slug: string) => getPublicArticleBySlug(slug, { ...deps, strictMedia: true }),
  [KEY, "article"],
  EDITORIAL,
);
/** Matéria por slug. Falha só da mídia: refaz sem cache, com a degradação de sempre ("sem mídia"). */
export const getCachedArticle = cache(async (slug: string): Promise<PublicArticle | null> => {
  try {
    return await articleCached(slug);
  } catch {
    return getPublicArticleBySlug(slug, deps);
  }
});

const recentCached = unstable_cache(() => listPublicArticles({ limit: 60 }, deps), [KEY, "recent60"], EDITORIAL);
export function getCachedReadAlso(current: PublicArticle, count = 4): Promise<PublicArticle[]> {
  return getReadAlso(current, count, () => recentCached());
}

type PageOptions = { page?: number; pageSize?: number; sectionId?: string };
const pageCached = unstable_cache((options: PageOptions) => listPublicArticlesPage(options, deps), [KEY, "page"], EDITORIAL);
/** Listagens sem busca textual (a busca continua direta: termos livres não se repetem o bastante para cache). */
export const getCachedArticlesPage = cache((options: PageOptions): Promise<PagedArticles> =>
  pageCached({ page: options.page, pageSize: options.pageSize, sectionId: options.sectionId || undefined }));

const adsCached = unstable_cache(() => fetchPublicSiteAdEntries(), [KEY, "ads"], { tags: [T.ads], revalidate: TTL.ads });
export const getCachedSiteAds = cache(async (): Promise<PublicSiteAds> => {
  try {
    return { mediaBySlot: new Map(await adsCached()) };
  } catch {
    return { mediaBySlot: new Map() }; // mesma regra de antes: sem configuração confiável, nenhum anúncio antigo
  }
});

const assineCached = unstable_cache(() => fetchSiteAssineEnabledStrict(), [KEY, "assine"], { tags: [T.offer], revalidate: TTL.offer });
export const getCachedAssineEnabled = cache(async (): Promise<boolean> => {
  try { return await assineCached(); } catch { return false; }
});
