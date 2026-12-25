import type { PublicArticle } from "./types";

/** Dados estruturados `NewsArticle` (Google/Discover). Função pura: sem rede, sem Next. */
export function buildNewsArticleJsonLd(article: PublicArticle, baseUrl: string): Record<string, unknown> {
  const base = baseUrl.replace(/\/+$/, "");
  const url = `${base}/noticias/${encodeURIComponent(article.slug)}`;
  const description = (article.subtitle || article.body).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 190);
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    headline: article.title.slice(0, 110),
    ...(description ? { description } : {}),
    datePublished: article.publishedAt,
    dateModified: article.editedAt || article.publishedAt,
    ...(article.cover?.url ? { image: [article.cover.url] } : {}),
    ...(article.sectionName ? { articleSection: article.sectionName } : {}),
    author: { "@type": "Organization", name: "Informativo Regional" },
    publisher: { "@type": "Organization", name: "Informativo Regional", logo: { "@type": "ImageObject", url: `${base}/brand/logo-ir.webp` } },
  };
}

/** Serializa para <script type="application/ld+json">: `<` vira \u003c, impedindo fechar a tag com `</script>`. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
