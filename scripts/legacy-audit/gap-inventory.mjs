#!/usr/bin/env node
// Inventário SOMENTE LEITURA de uma JANELA do site legado (padrão: 26/10/2026 até hoje) contra o banco novo (01/12/2026).
//
// Diferente do sync-recent (que só olha a janela depois da última matéria importada), este percorre a paginação
// inteira de todas as categorias para achar também LACUNAS entre datas já processadas. Não grava nada no banco nem
// no R2; não baixa imagens. Reaproveita o parser, a identidade, a barreira de integridade e o limitador de requisições
// da ferramenta existente. Consumo controlado:
//   - páginas de listagem ficam em cache (output/gap-cache/listing): `pagina=1` é a mais ANTIGA, então as páginas
//     antigas não mudam e uma nova execução só baixa de novo a(s) última(s) página(s) de cada categoria;
//   - o banco é lido em lotes paginados (nunca uma consulta por matéria);
//   - o detalhe (página da matéria) só é baixado para quem precisa de decisão: ausentes, existentes sem foto e as
//     existentes recentes (posteriores aos lotes históricos), e também fica em cache.
//
// Uso: node --env-file=<.env.local com SUPABASE_URL/SERVICE_ROLE> scripts/legacy-audit/gap-inventory.mjs [--rps=3]
//      [--recent-from=2026-09-26] [--refresh-tail=2]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchText, createRateLimiter } from "./lib/http.mjs";
import { parseListingItems, parseListingMeta, parseArticlePage } from "./lib/parse.mjs";
import { PROVIDER, normalizeUrl } from "./lib/identity.mjs";
import { CATEGORY_TO_SECTION_SLUG } from "./lib/batches.mjs";
import { parseBrDateTime } from "./lib/dates.mjs";
import { dedupeByIdentity, candidateKey, collectImageRefs, classifyCandidates } from "./lib/pipeline.mjs";
import { normalizeTitle } from "./lib/integrity.mjs";
import { supabaseAdmin } from "./lib/importer.mjs";
import { prepareExisting, matchLegacyAgainstExisting, plainText, isSameText } from "./lib/existing-match.mjs";

const BASE = "https://www.informativoregional.net";
const HERE = fileURLToPath(new URL("./", import.meta.url));
const OUT_ROOT = path.join(HERE, "output");
const LISTING_CACHE = path.join(OUT_ROOT, "gap-cache", "listing");
const DETAIL_CACHE = path.join(OUT_ROOT, "gap-cache", "detail");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const RPS = args.rps ? Number(args.rps) : 3;
// Janela (decisão do proprietário, 01/12/2026): a última importação do legado foi em 29/10/2026; o período analisado é
// de 26/10/2026 (3 dias de margem) até hoje. O acervo histórico NÃO é percorrido de novo; ampliar só com evidência.
const FROM = typeof args.from === "string" ? args.from : "2026-10-26";
const RECENT_FROM = FROM;
const MAX_PAGES_PER_CATEGORY = 40; // válvula de segurança
const CATEGORIES = Object.keys(CATEGORY_TO_SECTION_SLUG);
const log = (...m) => console.log(...m);
const safeName = (s) => s.replace(/[^a-z0-9_-]+/gi, "_");

async function cachedFetch(file, url, throttle, refresh) {
  if (!refresh && existsSync(file)) return { ok: true, text: await readFile(file, "utf8"), cached: true };
  await throttle();
  const res = await fetchText(url);
  if (res.ok) await writeFile(file, res.text, "utf8");
  return { ...res, cached: false };
}

async function crawlCategory(category, throttle, stats) {
  const metaFile = path.join(LISTING_CACHE, `${safeName(category)}-meta.html`);
  const meta = await cachedFetch(metaFile, `${BASE}/${category}/?pagina=1&filtro=antigos`, throttle, true);
  if (!meta.ok) { stats.listingErrors.push({ category, page: "meta", status: meta.status }); return { items: [], total: null, lastPage: null }; }
  const { total, lastPage } = parseListingMeta(meta.text);
  if (!lastPage) { stats.listingErrors.push({ category, page: "meta", status: "sem última página" }); return { items: [], total, lastPage }; }
  // `pagina=1` é a mais ANTIGA: anda da última página para trás e para quando uma página inteira é anterior à janela.
  const items = [];
  for (let page = lastPage; page >= Math.max(1, lastPage - MAX_PAGES_PER_CATEGORY + 1); page -= 1) {
    const file = path.join(LISTING_CACHE, `${safeName(category)}-${page}.html`);
    const res = await cachedFetch(file, `${BASE}/${category}/?pagina=${page}&filtro=antigos`, throttle, true);
    if (!res.ok) { stats.listingErrors.push({ category, page, status: res.status }); break; }
    stats.listingFetched += 1;
    const pageItems = parseListingItems(res.text, category);
    if (pageItems.length === 0) continue; // o site às vezes anuncia uma página além do fim real
    items.push(...pageItems);
    const newest = parseBrDateTime(pageItems[pageItems.length - 1].listingDateRaw);
    if (newest && !newest.isBug && newest.dateIso < FROM) break;
  }
  return { items, total, lastPage };
}

async function fetchAll(sb, table, columns, filter, pageSize = 1000) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    let q = sb.from(table).select(columns).order("id").range(from, from + pageSize - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function getDetail(c, throttle, stats) {
  const file = path.join(DETAIL_CACHE, `${safeName(candidateKey(c))}.html`);
  const res = await cachedFetch(file, c.primary.url, throttle, false);
  if (!res.ok) { stats.detailErrors.push({ url: c.primary.url, status: res.status ?? res.error }); return null; }
  if (!res.cached) stats.detailFetched += 1; else stats.detailFromCache += 1;
  return parseArticlePage(res.text, c.primary.url);
}

async function main() {
  await mkdir(LISTING_CACHE, { recursive: true });
  await mkdir(DETAIL_CACHE, { recursive: true });
  const started = new Date();
  const sb = supabaseAdmin();
  const host = new URL(process.env.SUPABASE_URL).host;
  log(`== Inventário (somente leitura) da janela ${FROM} até hoje — destino ${host}, ${RPS} req/s ==`);
  const throttle = createRateLimiter(RPS);
  const stats = { listingFetched: 0, listingFromCache: 0, listingErrors: [], detailFetched: 0, detailFromCache: 0, detailErrors: [] };

  // 1) Listagens completas
  const coverage = [];
  const allItems = [];
  for (const category of CATEGORIES) {
    const { items, total, lastPage } = await crawlCategory(category, throttle, stats);
    coverage.push({ category, officialTotal: total, found: items.length, lastPage });
    allItems.push(...items);
    log(`  ${category}: ${items.length} itens (total oficial ${total ?? "?"}, ${lastPage ?? "?"} páginas)`);
  }
  const candidates = dedupeByIdentity(allItems)
    .map((c) => { const parsed = parseBrDateTime(c.primary.listingDateRaw); return Object.assign(c, { parsedDate: parsed, publishedIso: parsed && !parsed.isBug ? parsed.dateIso : null }); })
    .filter((c) => !c.publishedIso || c.publishedIso >= FROM);
  const dated = candidates.filter((c) => c.publishedIso).map((c) => c.publishedIso).sort();
  log(`Itens de listagem: ${allItems.length} | matérias únicas: ${candidates.length} | período ${dated[0]} a ${dated[dated.length - 1]}`);

  // 2) Banco em lotes
  // Banco só para a janela: fontes pelos ids/URLs encontrados, matérias publicadas desde o início da janela, as
  // não-legadas sem data (rascunhos do PDF) e a mídia dessas matérias — em lotes, nunca uma consulta por matéria.
  const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
  const sources = [];
  for (const ids of chunk([...new Set(candidates.map((c) => c.identity.externalId).filter(Boolean).map(String))], 150)) {
    const { data, error } = await sb.from("article_external_sources").select("id, article_id, external_id, source_url, original_published_at").eq("provider", PROVIDER).in("external_id", ids);
    if (error) throw error; sources.push(...(data ?? []));
  }
  for (const urls of chunk(candidates.filter((c) => !c.identity.externalId).map((c) => c.identity.normalizedUrl), 100)) {
    const { data, error } = await sb.from("article_external_sources").select("id, article_id, external_id, source_url, original_published_at").eq("provider", PROVIDER).in("source_url", urls);
    if (error) throw error; sources.push(...(data ?? []));
  }
  const windowStart = `${FROM}T00:00:00-03:00`;
  const articles = [
    ...await fetchAll(sb, "articles", "id, origin, status, title, slug, published_at, created_at, newspaper_edition_id", (q) => q.gte("published_at", windowStart)),
    ...await fetchAll(sb, "articles", "id, origin, status, title, slug, published_at, created_at, newspaper_edition_id", (q) => q.neq("origin", "legacy_site").is("published_at", null)),
  ];
  const knownIds = new Set(articles.map((a) => a.id));
  for (const ids of chunk([...new Set(sources.map((s) => s.article_id).filter((id) => !knownIds.has(id)))], 150)) {
    const { data, error } = await sb.from("articles").select("id, origin, status, title, slug, published_at, created_at, newspaper_edition_id").in("id", ids);
    if (error) throw error; articles.push(...(data ?? []));
  }
  const mediaLinks = [];
  for (const ids of chunk(articles.map((a) => a.id), 150)) {
    const { data, error } = await sb.from("article_media").select("id, article_id, role, media_assets(origin_source_url)").in("article_id", ids);
    if (error) throw error; mediaLinks.push(...(data ?? []));
  }
  const editions = await fetchAll(sb, "newspaper_editions", "id, edition_number, publication_date");
  log(`Banco: ${articles.length} matérias, ${sources.length} fontes do legado, ${mediaLinks.length} vínculos de mídia`);

  const articleById = new Map(articles.map((a) => [a.id, a]));
  const sourceByExternalId = new Map(sources.filter((s) => s.external_id).map((s) => [String(s.external_id), s]));
  const sourceByUrl = new Map(sources.filter((s) => s.source_url).map((s) => [s.source_url, s]));
  const mediaByArticle = new Map();
  for (const link of mediaLinks) {
    if (!mediaByArticle.has(link.article_id)) mediaByArticle.set(link.article_id, []);
    mediaByArticle.get(link.article_id).push(link);
  }
  const editionById = new Map(editions.map((e) => [e.id, e]));
  // Matérias que já têm fonte do legado — inclusive não-legadas vinculadas antes (nunca vincular duas vezes).
  const articlesWithLegacySource = new Set(sources.map((s) => s.article_id));
  for (const ids of chunk(articles.filter((a) => a.origin !== "legacy_site").map((a) => a.id), 150)) {
    const { data, error } = await sb.from("article_external_sources").select("article_id").eq("provider", PROVIDER).in("article_id", ids);
    if (error) throw error; for (const r of data ?? []) articlesWithLegacySource.add(r.article_id);
  }

  // Matérias não-legadas (PDF/manual) com corpo: uma consulta só (são poucas).
  const nonLegacyIds = articles.filter((a) => a.origin !== "legacy_site").map((a) => a.id);
  const nonLegacyBodies = nonLegacyIds.length
    ? (await sb.from("articles").select("id, body").in("id", nonLegacyIds)).data ?? []
    : [];
  const bodyById = new Map(nonLegacyBodies.map((r) => [r.id, r.body]));
  const existingNonLegacy = prepareExisting(
    articles.filter((a) => a.origin !== "legacy_site").map((a) => ({
      ...a, body: bodyById.get(a.id) ?? "", edition_date: editionById.get(a.newspaper_edition_id)?.publication_date ?? null,
      edition_number: editionById.get(a.newspaper_edition_id)?.edition_number ?? null,
      mediaCount: (mediaByArticle.get(a.id) ?? []).length, hasLegacySource: articlesWithLegacySource.has(a.id),
    })),
  );

  // 3) Classificação
  const results = { A: [], B: 0, C: [], D: [], E: [], F: [], G: [], pdfMatch: [], manualMatch: [], notEligible: [], dateExceptions: [], noImagesAtSource: 0 };
  const needDetail = [];
  for (const c of candidates) {
    const src = (c.identity.externalId && sourceByExternalId.get(String(c.identity.externalId))) || sourceByUrl.get(c.identity.normalizedUrl);
    if (c.parsedDate?.isBug) results.dateExceptions.push({ url: c.primary.url, title: c.primary.title, raw: c.primary.listingDateRaw, existsInDb: Boolean(src) });
    if (!src) { needDetail.push({ c, kind: "missing" }); continue; }
    const art = articleById.get(src.article_id);
    c.existingArticleId = src.article_id;
    const links = mediaByArticle.get(src.article_id) ?? [];
    if (!art) { results.E.push({ url: c.primary.url, articleId: src.article_id, issue: "fonte aponta para matéria inexistente" }); continue; }
    if (!art.published_at && art.status === "published") results.E.push({ url: c.primary.url, articleId: art.id, issue: "publicada sem data de publicação" });
    if (links.length === 0 && c.primary.hasThumbInListing) { needDetail.push({ c, kind: "noMedia" }); continue; }
    if (c.publishedIso && c.publishedIso >= RECENT_FROM && links.length > 0) { needDetail.push({ c, kind: "recentCheck" }); continue; }
    if (links.length === 0) results.noImagesAtSource += 1;
    results.B += 1;
  }
  log(`Precisam do detalhe: ${needDetail.length} (ausentes ${needDetail.filter((n) => n.kind === "missing").length}, sem foto ${needDetail.filter((n) => n.kind === "noMedia").length}, recentes ${needDetail.filter((n) => n.kind === "recentCheck").length})`);

  const detailCache = new Map();
  for (const { c } of needDetail) {
    const detail = await getDetail(c, throttle, stats);
    if (detail) detailCache.set(candidateKey(c), detail);
  }

  const missing = needDetail.filter((n) => n.kind === "missing").map((n) => ({ ...n.c }));
  const { eligibleList, needsReviewList, quarantinedList, rejectedList } = classifyCandidates(missing.filter((c) => c.publishedIso), detailCache);
  for (const r of [...needsReviewList, ...quarantinedList, ...rejectedList]) {
    results.notEligible.push({ url: r.candidate.primary.url, title: r.candidate.primary.title, date: r.candidate.publishedIso, reasons: r.reasons, verdict: needsReviewList.includes(r) ? "revisão" : quarantinedList.includes(r) ? "quarentena" : "rejeitada" });
  }
  for (const { candidate: c, detail } of eligibleList) {
    const refs = detail ? collectImageRefs(detail) : [];
    const match = matchLegacyAgainstExisting({ title: detail?.title || c.primary.title, dateIso: c.publishedIso, bodyText: detail?.bodyTextFull || "" }, existingNonLegacy);
    const row = { key: candidateKey(c), url: c.primary.url, title: detail?.title || c.primary.title, date: c.publishedIso, rawDate: detail?.publishedRaw || c.primary.listingDateRaw, category: c.primary.category, images: refs.length };
    if (match?.verdict === "confirmed" && !match.existing.hasLegacySource) {
      const target = { ...row, existingId: match.existing.id, existingOrigin: match.existing.origin, existingStatus: match.existing.status, existingTitle: match.existing.title, existingMedia: match.existing.mediaCount, edition: match.existing.editionNumber, signals: match.signals };
      (match.existing.origin === "pdf" ? results.pdfMatch : results.manualMatch).push(target);
    } else if (match) {
      results.F.push({ ...row, existingId: match.existing.id, existingOrigin: match.existing.origin, existingTitle: match.existing.title, verdict: match.verdict, signals: match.signals, note: match.existing.hasLegacySource ? "matéria existente já tem fonte do legado" : undefined });
    } else {
      results.A.push(row);
    }
  }
  // 3b) Um-para-um: uma matéria existente (PDF/manual) recebe UMA publicação do site antigo (a melhor: mais texto em
  //     comum, depois mais fotos, depois data mais próxima). As demais vão para revisão — importá-las criaria a
  //     segunda matéria que a prioridade do proprietário proíbe.
  for (const listName of ["pdfMatch", "manualMatch"]) {
    const groupsById = new Map();
    for (const r of results[listName]) { if (!groupsById.has(r.existingId)) groupsById.set(r.existingId, []); groupsById.get(r.existingId).push(r); }
    const kept = [];
    for (const group of groupsById.values()) {
      // Texto arredondado a 0,1: textos equivalentes empatam e a publicação com MAIS fotos (a mais completa) vence.
      const textScore = (r) => Math.round((r.signals.contentOverlap + r.signals.reverseOverlap) * 10) / 10;
      group.sort((a, b) => textScore(b) - textScore(a) || b.images - a.images || a.signals.dateDistanceDays - b.signals.dateDistanceDays);
      kept.push(group[0]);
      for (const extra of group.slice(1)) {
        results.F.push({ ...extra, verdict: "duplicidade na origem", note: `a mesma matéria existente já corresponde a ${group[0].url} — não importada para não duplicar` });
      }
    }
    results[listName] = kept;
  }

  // 3c) Republicação na própria origem (mesmo título e texto ≥ 90% idêntico): importa só a publicação original (a mais
  //     antiga); as repetições — entre as novas ou de uma matéria do legado já existente na janela — vão para revisão.
  //     Colunas recorrentes (mesmo título, outro texto) continuam sendo importadas normalmente.
  {
    const legacyWindow = articles.filter((a) => a.origin === "legacy_site");
    const legacyBodies = new Map();
    for (const ids of chunk(legacyWindow.map((a) => a.id), 100)) {
      const { data, error } = await sb.from("articles").select("id, body").in("id", ids);
      if (error) throw error; for (const r of data ?? []) legacyBodies.set(r.id, r.body);
    }
    const bodyOf = (row) => detailCache.get(row.key)?.bodyTextFull || "";
    const sorted = [...results.A].sort((a, b) => (a.rawDate || a.date).localeCompare(b.rawDate || b.date));
    const keptA = [];
    for (const row of sorted) {
      const twin = keptA.find((k) => isSameText(k.title, bodyOf(k), row.title, bodyOf(row)));
      const existingTwin = !twin && legacyWindow.find((a) => isSameText(a.title, legacyBodies.get(a.id) || "", row.title, bodyOf(row)));
      if (twin) results.F.push({ ...row, verdict: "republicação na origem", note: `mesmo título e texto de ${twin.url} (importada como a publicação original)` });
      else if (existingTwin) results.F.push({ ...row, verdict: "republicação na origem", existingId: existingTwin.id, existingTitle: existingTwin.title, note: "mesmo título e texto de matéria do legado já existente" });
      else keptA.push(row);
    }
    results.A = keptA;
  }

  for (const c of missing.filter((x) => !x.publishedIso)) results.notEligible.push({ url: c.primary.url, title: c.primary.title, date: null, reasons: ["sem data válida na listagem"], verdict: "revisão" });

  for (const { c, kind } of needDetail.filter((n) => n.kind !== "missing")) {
    const detail = detailCache.get(candidateKey(c));
    if (!detail) { results.E.push({ url: c.primary.url, articleId: c.existingArticleId, issue: "detalhe indisponível na origem" }); continue; }
    const refs = collectImageRefs(detail);
    const links = mediaByArticle.get(c.existingArticleId) ?? [];
    const linked = new Set(links.map((l) => l.media_assets?.origin_source_url).filter(Boolean));
    const missingRefs = refs.filter((r) => !linked.has(normalizeUrl(r.src)));
    const row = { key: candidateKey(c), url: c.primary.url, articleId: c.existingArticleId, title: detail.title || c.primary.title, date: c.publishedIso, expected: refs.length, linked: links.length, missing: missingRefs.length };
    if (refs.length === 0) { results.B += 1; results.noImagesAtSource += 1; continue; }
    if (kind === "noMedia" || links.length === 0) results.C.push(row);
    else if (missingRefs.length > 0) results.D.push(row);
    else results.B += 1;
  }

  // 4) Possíveis duplicidades históricas no banco: mesmo título normalizado e mesma data (só relatório).
  const groups = new Map();
  for (const a of articles) {
    if (a.status === "archived") continue;
    const k = `${normalizeTitle(a.title)}|${(a.published_at || "").slice(0, 10)}`;
    if (!a.published_at || !normalizeTitle(a.title)) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ id: a.id, origin: a.origin, title: a.title, date: a.published_at.slice(0, 10) });
  }
  for (const group of groups.values()) if (group.length > 1) results.G.push(group);

  const summary = {
    generatedAt: new Date().toISOString(),
    destinationHost: host,
    durationSec: Math.round((Date.now() - started.getTime()) / 1000),
    listingItems: allItems.length,
    uniqueOnSite: candidates.length,
    window: { from: FROM, to: new Date().toISOString().slice(0, 10) },
    dateRange: { from: dated[0], to: dated[dated.length - 1] },
    coverage,
    db: { articles: articles.length, legacySources: sources.length, byOrigin: articles.reduce((m, a) => ({ ...m, [a.origin]: (m[a.origin] || 0) + 1 }), {}) },
    counts: {
      A_novas: results.A.length, B_completas: results.B, C_semFotos: results.C.length, D_fotosIncompletas: results.D.length,
      E_outrasFaltas: results.E.length, F_duvidosas: results.F.length, G_possiveisDuplicidades: results.G.length,
      correspondenciaPdf: results.pdfMatch.length, correspondenciaManual: results.manualMatch.length,
      naoElegiveis: results.notEligible.length, excecoesDeData: results.dateExceptions.length, semImagemNaOrigem: results.noImagesAtSource,
    },
    http: stats,
  };
  const stamp = summary.generatedAt.replace(/[:.]/g, "-");
  const outFile = path.join(OUT_ROOT, `gap-inventory-${stamp}.json`);
  await writeFile(outFile, JSON.stringify({ summary, results }, null, 1), "utf8");
  await writeFile(path.join(OUT_ROOT, "gap-inventory-latest.json"), JSON.stringify({ summary, results }, null, 1), "utf8");
  log(JSON.stringify(summary.counts, null, 1));
  log(`Requisições: listagem ${stats.listingFetched} (cache ${stats.listingFromCache}, erros ${stats.listingErrors.length}); detalhe ${stats.detailFetched} (cache ${stats.detailFromCache}, erros ${stats.detailErrors.length})`);
  log(`Relatório: ${outFile}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
