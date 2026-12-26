import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchRssXml, fetchSitemapXml, parseSitemapPart, siteBaseUrl } from "../src/lib/public/portalFeeds";
import { buildNewsArticleJsonLd, serializeJsonLd } from "../src/lib/public/articleJsonLd";
import type { PublicArticle } from "../src/lib/public/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("parseSitemapPart aceita só paginas.xml e noticias-N.xml", () => {
  assert.deepEqual(parseSitemapPart("paginas.xml"), { kind: "pages" });
  assert.deepEqual(parseSitemapPart("noticias-3.xml"), { kind: "articles", part: 3 });
  for (const bad of ["noticias-0.xml", "noticias-.xml", "noticias-10000.xml", "../x.xml", "noticias-1", "noticias-01.xml", "a.xml"]) {
    assert.equal(parseSitemapPart(bad), null, bad);
  }
});

test("siteBaseUrl: padrão, remove barra final e rejeita valor inválido", () => {
  assert.equal(siteBaseUrl({}), "https://jornalir.vercel.app");
  assert.equal(siteBaseUrl({ NEXT_PUBLIC_SITE_URL: "https://exemplo.com.br/" }), "https://exemplo.com.br");
  assert.equal(siteBaseUrl({ NEXT_PUBLIC_SITE_URL: "javascript:x" }), "https://jornalir.vercel.app");
});

test("fetchSitemapXml/fetchRssXml chamam a função certa e recusam erro ou não-XML", async () => {
  const calls: Array<[string, unknown]> = [];
  const ok = { rpc: async (n: string, a: unknown) => { calls.push([n, a]); return { data: "<?xml version=\"1.0\"?><x/>", error: null }; } };
  await fetchSitemapXml(ok as never, { kind: "articles", part: 2 }, "https://b");
  await fetchSitemapXml(ok as never, { kind: "index" }, "https://b");
  await fetchRssXml(ok as never, "https://b");
  assert.deepEqual(calls, [
    ["portal_sitemap_articles_xml", { p_base: "https://b", p_part: 2 }],
    ["portal_sitemap_index_xml", { p_base: "https://b" }],
    ["portal_rss_xml", { p_base: "https://b", p_limit: 30 }],
  ]);
  const err = { rpc: async () => ({ data: null, error: { message: "falhou" } }) };
  await assert.rejects(fetchRssXml(err as never, "https://b"));
  const html = { rpc: async () => ({ data: "<html>", error: null }) };
  await assert.rejects(fetchSitemapXml(html as never, { kind: "pages" }, "https://b"));
});

test("JSON-LD: NewsArticle correto e `</script>` no título não escapa da tag", () => {
  const article = { id: "1", slug: "a-b", title: "Titulo </script><b>", body: "<p>Corpo</p>", sectionId: "s", sectionName: "Geral", sectionSlug: "geral",
    localityId: "l", localityName: "X", urgent: false, publishedAt: "2026-12-01T10:00:00Z", gallery: [] } as PublicArticle;
  const ld = buildNewsArticleJsonLd(article, "https://b/");
  assert.equal(ld["@type"], "NewsArticle");
  assert.equal(ld.dateModified, "2026-12-01T10:00:00Z");
  assert.deepEqual(ld.mainEntityOfPage, { "@type": "WebPage", "@id": "https://b/noticias/a-b" });
  const out = serializeJsonLd(ld);
  assert.ok(!out.includes("<"));
  assert.equal((JSON.parse(out) as { headline: string }).headline, "Titulo </script><b>");
});

test("rotas: falha vira 503 no-store e sitemap/feed não usam Vercel para montar XML", () => {
  for (const f of ["../src/app/sitemap.xml/route.ts", "../src/app/sitemaps/[part]/route.ts", "../src/app/feed.xml/route.ts"]) {
    const src = read(f);
    assert.match(src, /feedUnavailable\(\)/, f);
    assert.match(src, /getCachedSitemapXml|getCachedRssXml/, f);
  }
  assert.match(read("../src/lib/public/feedResponse.ts"), /"Cache-Control": "no-store"/);
  assert.match(read("../src/lib/public/cachedPortalFeeds.ts"), /unstable_cache/);
  assert.match(read("../src/app/robots.ts"), /disallow: \["\/api\/"/);
  assert.match(read("../src/app/(public)/noticias/[slug]/page.tsx"), /application\/ld\+json/);
});

import { COPY_NOTICE_SNOOZE_MS, isInsideCopyScope, shouldShowCopyNotice } from "../src/lib/public/copyNotice";

test("aviso de cópia: aparece na primeira vez e depois só após o prazo; relógio inválido não esconde para sempre", () => {
  const now = 1_800_000_000_000;
  assert.equal(shouldShowCopyNotice(null, now), true);
  assert.equal(shouldShowCopyNotice(now - 1000, now), false);
  assert.equal(shouldShowCopyNotice(now - COPY_NOTICE_SNOOZE_MS, now), true);
  assert.equal(shouldShowCopyNotice(now + 60_000, now), true);
  assert.equal(shouldShowCopyNotice(Number.NaN, now), true);
});

test("aviso de cópia: só vale dentro da área da matéria", () => {
  const inside = { nodeType: 3, parentNode: { nodeType: 1, matches: (s: string) => s === "[data-copy-notice]", parentNode: null } };
  const outside = { nodeType: 3, parentNode: { nodeType: 1, matches: () => false, parentNode: null } };
  assert.equal(isInsideCopyScope(inside as unknown as Node), true);
  assert.equal(isInsideCopyScope(outside as unknown as Node), false);
  assert.equal(isInsideCopyScope(null), false);
});

test("aviso de cópia: modal acessível, não bloqueia a cópia e está ligado na matéria", () => {
  const src = read("../src/components/site/ArticleCopyNotice.tsx");
  assert.match(src, /role="dialog" aria-modal="true"/);
  assert.doesNotMatch(src, /preventDefault\(\);\s*\n?\s*setOpen/);
  assert.doesNotMatch(src, /clipboardData\.setData/);
  assert.match(src, /Ok, entendi/);
  assert.match(read("../src/app/(public)/noticias/[slug]/page.tsx"), /<ArticleCopyNotice \/>/);
});
