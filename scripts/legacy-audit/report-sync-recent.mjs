#!/usr/bin/env node
// Relatório humano do sync incremental (Lote 1, 18/10/2026) — SOMENTE
// LEITURA. Reaproveita 100% a mesma descoberta/crawl/dedup/classificação de
// sync-recent.mjs (nenhuma lógica de parsing/identidade/importação
// duplicada ou reescrita aqui) e só serializa o detalhe por matéria que o
// preflight original não grava em arquivo: título, data/hora, editoria,
// URL de origem, situação no banco novo, imagens identificadas e
// inconsistências. Nunca grava no Supabase nem no R2, nunca importa.
// Uso: node --env-file=.env.local scripts/legacy-audit/report-sync-recent.mjs [--no-image-size]
//
// 04/12/2026: acrescentados (ainda SOMENTE LEITURA) o relatório de
// divergências das matérias já existentes na janela (lib/divergence.mjs),
// imagens pendentes, galerias truncadas pelo parser, distribuição por
// categoria e estimativa de consumo da importação efetiva. O relatório passa
// a ter a data no nome (não sobrescreve os relatórios anteriores).
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchText, createRateLimiter } from "./lib/http.mjs";
import { parseArticlePage } from "./lib/parse.mjs";
import { CATEGORY_TO_SECTION_SLUG } from "./lib/batches.mjs";
import { dedupeByIdentity, filterByBatchRange, candidateKey, collectImageRefs, classifyCandidates } from "./lib/pipeline.mjs";
import { supabaseAdmin, findExistingArticleId } from "./lib/importer.mjs";
import { sourceHash } from "./lib/identity.mjs";
import { parseBrDateTime, toPublishedAtIso } from "./lib/dates.mjs";
import { compareExistingWithSource, DIVERGENCE_LABELS } from "./lib/divergence.mjs";
import { loadManualArticles, partitionEligibleAgainstManual } from "./lib/manual-guard.mjs";
import { findCutoff, crawlCategoryRecent } from "./sync-recent.mjs";

const AUDIT_DIR = fileURLToPath(new URL("./", import.meta.url));
const ROOT_DIR = fileURLToPath(new URL("../../", import.meta.url));
const OUTPUT_DIR = path.join(AUDIT_DIR, "output");
const RUN_DATE = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }); // YYYY-MM-DD
const REPORT_MD = path.join(ROOT_DIR, "docs", `LEGADO-DRY-RUN-sync-recent-${RUN_DATE.replace(/-/g, "")}.md`);
const MEASURE_IMAGE_SIZE = !process.argv.includes("--no-image-size");

const CATEGORIES = Object.keys(CATEGORY_TO_SECTION_SLUG).filter((c) => c !== "classificados");
const RPS = 4;

// Timestamp completo (com hora real, ex. article_external_sources.original_published_at)
// — aqui sim faz sentido converter para o fuso de exibição.
function fmtFullTimestamp(iso) {
  if (!iso) return "(sem data)";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}
// publishedIso é só "YYYY-MM-DD" (sem hora) — NUNCA converter por timezone
// aqui: vira meia-noite UTC e "volta" um dia em America/Sao_Paulo (bug já
// visto na primeira versão deste relatório). A hora real de cada matéria já
// aparece em publishedRawListing.
function fmtDateOnly(iso) {
  if (!iso) return "(sem data)";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function row(status, c, detail, extra = {}) {
  const refs = detail ? collectImageRefs(detail) : [];
  return {
    status,
    title: detail?.title || c.primary.title,
    publishedAt: detail?.publishedRaw ? c.publishedIso : (c.publishedIso ?? null),
    publishedRawListing: c.primary.listingDateRaw,
    legacyCategory: c.primary.category,
    section: CATEGORY_TO_SECTION_SLUG[c.primary.category] ?? "(?)",
    sourceUrl: c.primary.url,
    images: refs.length,
    coverUrl: detail?.coverUrl ?? null,
    ...extra,
  };
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true }); // pasta ignorada pelo git: não existe numa worktree nova
  const sb = supabaseAdmin();
  console.log("== report-sync-recent (Lote 1, dry-run) — SOMENTE LEITURA ==");

  const { lastExisting, cutoffDateIso } = await findCutoff(sb);
  const throttle = createRateLimiter(RPS);

  const allItems = [];
  for (const category of CATEGORIES) {
    const items = await crawlCategoryRecent(category, cutoffDateIso, throttle, console.log);
    console.log(`  ${category}: ${items.length} item(ns)`);
    allItems.push(...items);
  }

  const candidates = dedupeByIdentity(allItems);
  const { eligible: inRange, dateExceptions } = filterByBatchRange(candidates, { start: cutoffDateIso, end: "2100-12-31" });

  const existingRows = [];
  const newCandidates = [];
  for (const c of inRange) {
    const existingId = await findExistingArticleId(sb, c.identity);
    if (existingId) existingRows.push({ c, existingArticleId: existingId });
    else newCandidates.push(c);
  }

  const detailCache = new Map();
  const detailFetchFailed = [];
  for (const c of inRange) {
    await throttle();
    const { ok, text, status } = await fetchText(c.primary.url);
    if (!ok) { detailFetchFailed.push({ url: c.primary.url, status }); continue; }
    detailCache.set(candidateKey(c), parseArticlePage(text, c.primary.url));
  }

  const { eligibleList: classifiedEligibleList, needsReviewList, quarantinedList, rejectedList } = classifyCandidates(newCandidates, detailCache);

  // Mesma proteção mínima usada pelo sync-recent.mjs real (lib/manual-guard.mjs)
  // — o relatório precisa refletir exatamente o que o --commit faria.
  const manualArticles = await loadManualArticles(sb);
  const { finalEligible: eligibleList, manualDuplicateList, manualAmbiguousList } =
    partitionEligibleAgainstManual(classifiedEligibleList, manualArticles, detailCache, candidateKey);

  // ---- Divergências das já existentes (SOMENTE LEITURA, 1 consulta por 100) ----
  const existingIds = existingRows.map((r) => r.existingArticleId);
  const dbById = new Map();
  for (let i = 0; i < existingIds.length; i += 100) {
    const { data, error } = await sb
      .from("articles")
      .select("id, slug, title, subtitle, body, status, published_at, updated_at, article_external_sources(provider, source_hash, imported_at), article_media(count)")
      .in("id", existingIds.slice(i, i + 100));
    if (error) throw error;
    for (const a of data ?? []) dbById.set(a.id, a);
  }
  const divergenceById = new Map();
  for (const { c, existingArticleId } of existingRows) {
    const detail = detailCache.get(candidateKey(c));
    const a = dbById.get(existingArticleId);
    if (!detail || !a) continue;
    const src = (a.article_external_sources ?? []).find((s) => s.provider === "informativo_regional_legacy") ?? {};
    const parsed = parseBrDateTime(detail.publishedRaw);
    divergenceById.set(existingArticleId, {
      slug: a.slug,
      status: a.status,
      ...compareExistingWithSource({
        db: a,
        storedHash: src.source_hash ?? null,
        importedAt: src.imported_at ?? null,
        siteHash: sourceHash(c.primary, detail),
        detail,
        sitePublishedAtIso: parsed && !parsed.isBug ? toPublishedAtIso(parsed) : null,
        siteImageCount: collectImageRefs(detail).length,
        linkedImageCount: a.article_media?.[0]?.count ?? 0,
      }),
    });
  }

  // ---- Galerias maiores que o limite do parser (parse.mjs guarda só 20) ----
  const truncatedGalleries = [];
  for (const d of detailCache.values()) {
    if (d && d.galleryImageCount > (d.galleryImages?.length ?? 0)) {
      truncatedGalleries.push({ url: d.url, title: d.title, onSite: d.galleryImageCount, kept: d.galleryImages.length });
    }
  }

  // ---- Estimativa de consumo da importação efetiva (só as novas elegíveis) ----
  let newImageCount = 0;
  let newImageBytes = 0;
  let newImageBytesUnknown = 0;
  const imageUrlsSeen = new Set();
  for (const { detail } of eligibleList) {
    for (const ref of collectImageRefs(detail)) {
      newImageCount += 1;
      if (!MEASURE_IMAGE_SIZE || imageUrlsSeen.has(ref.src)) continue;
      imageUrlsSeen.add(ref.src);
      await throttle();
      const res = await fetch(ref.src, { method: "HEAD" }).catch(() => null);
      const len = Number(res?.headers.get("content-length") ?? 0);
      if (res?.ok && len > 0) newImageBytes += len; else newImageBytesUnknown += 1;
    }
  }
  const consumption = {
    legacyImageDownloads: newImageCount,
    // Por matéria nova: findExisting (1) + RPC legacy_import_article (1) + leitura de article_media (1).
    // Por imagem nova: busca de media_assets por origem (1) + insert media_assets (1) + insert article_media (1).
    // + 3 leituras fixas (corte, localidade, matérias manuais) + editorias (cache por execução).
    supabaseRequestsEstimate: eligibleList.length * 3 + newImageCount * 3 + 3,
    r2PutObjects: newImageCount,
    r2PublicGetChecks: newImageCount, // o importador confere cada objeto com um GET público após o upload
    imageBytesOriginalUpperBound: newImageBytes,
    imagesWithUnknownSize: newImageBytesUnknown,
  };

  // ---- Distribuição por categoria (editoria legada -> destino) ----
  const byCategory = {};
  const bump = (cat, field) => {
    const k = `${cat} → ${CATEGORY_TO_SECTION_SLUG[cat] ?? "?"}`;
    byCategory[k] ??= { novas: 0, existentes: 0, outras: 0 };
    byCategory[k][field] += 1;
  };
  for (const { candidate: c } of eligibleList) bump(c.primary.category, "novas");
  for (const { c } of existingRows) bump(c.primary.category, "existentes");
  for (const list of [manualDuplicateList, manualAmbiguousList, needsReviewList, quarantinedList, rejectedList]) {
    for (const { candidate: c } of list) bump(c.primary.category, "outras");
  }

  const rows = [];
  for (const { c, existingArticleId } of existingRows) {
    const dv = divergenceById.get(existingArticleId);
    rows.push(row(dv ? `já existe — ${DIVERGENCE_LABELS[dv.kind]}` : "já existe (sem comparação)", c, detailCache.get(candidateKey(c)), { existingArticleId, divergence: dv ?? null }));
  }
  for (const { candidate: c, detail } of eligibleList) rows.push(row("elegível para importar", c, detail));
  for (const { candidate: c, detail, manualMatch } of manualDuplicateList) rows.push(row("duplicata de matéria manual (fora da importação)", c, detail, { manualMatch }));
  for (const { candidate: c, detail, manualMatch } of manualAmbiguousList) rows.push(row("ambíguo vs. matéria manual — revisão humana (fora da importação)", c, detail, { manualMatch }));
  for (const { candidate: c, detail, reasons } of needsReviewList) rows.push(row("precisa revisão manual", c, detail, { reasons }));
  for (const { candidate: c, detail, reasons } of quarantinedList) rows.push(row("quarentena editorial", c, detail, { reasons }));
  for (const { candidate: c, detail, reasons } of rejectedList) rows.push(row("rejeitada", c, detail, { reasons }));
  for (const { url, status } of detailFetchFailed) rows.push({ status: "falha ao buscar detalhe", sourceUrl: url, httpStatus: status });

  rows.sort((a, b) => (a.publishedAt ?? "").localeCompare(b.publishedAt ?? ""));

  const dates = rows.map((r) => r.publishedAt).filter(Boolean).sort();
  const startDate = dates[0] ?? null;
  const endDate = dates[dates.length - 1] ?? null;

  const summary = {
    generatedAt: new Date().toISOString(),
    lastExistingInDb: lastExisting,
    cutoffDateIso,
    rangeComparedStart: startDate,
    rangeComparedEnd: endDate,
    foundOnSite: allItems.length,
    uniqueCandidatesInRange: inRange.length,
    dateExceptions: dateExceptions.length,
    alreadyExisting: existingRows.length,
    newEligible: eligibleList.length,
    manualDuplicateConfirmed: manualDuplicateList.length,
    manualAmbiguous: manualAmbiguousList.length,
    needsReview: needsReviewList.length,
    quarantined: quarantinedList.length,
    rejected: rejectedList.length,
    detailFetchFailed: detailFetchFailed.length,
    divergences: Object.fromEntries(Object.keys(DIVERGENCE_LABELS).map((k) => [k, [...divergenceById.values()].filter((d) => d.kind === k).length])),
    existingWithMissingImages: [...divergenceById.values()].filter((d) => d.missingImages > 0).length,
    missingImagesOnExisting: [...divergenceById.values()].reduce((n, d) => n + d.missingImages, 0),
    imagesPendingInNewEligible: consumption.legacyImageDownloads,
    truncatedGalleries: truncatedGalleries.length,
    byCategory,
    consumption,
  };

  console.log("\n== RESUMO ==");
  console.log(JSON.stringify(summary, null, 2));

  const mb = (b) => (b / 1024 / 1024).toFixed(1);
  const divergentRows = rows.filter((r) => r.divergence && r.divergence.kind !== "identica");
  const md = `# Dry-run de sincronização do site legado (${fmtDateOnly(RUN_DATE)})

Gerado em: ${new Date().toISOString()} · SOMENTE LEITURA — nenhuma matéria/imagem foi gravada, nenhum \`--commit\` executado.

## Resumo

| Métrica | Valor |
|---|---|
| Última matéria já existente no banco (corte do sync) | "${summary.lastExistingInDb.title}" — ${fmtFullTimestamp(summary.lastExistingInDb.originalPublishedAt)} |
| Data de corte usada na varredura | ${fmtDateOnly(summary.cutoffDateIso)} |
| Período efetivamente comparado | ${fmtDateOnly(summary.rangeComparedStart)} a ${fmtDateOnly(summary.rangeComparedEnd)} |
| Itens encontrados no site (antes de deduplicar) | ${summary.foundOnSite} |
| Candidatas únicas no intervalo | ${summary.uniqueCandidatesInRange} |
| Já existem no banco novo (só mídia a reconciliar) | ${summary.alreadyExisting} |
| **Novas elegíveis para importar** | **${summary.newEligible}** |
| Duplicata confirmada de matéria manual (fora da importação) | ${summary.manualDuplicateConfirmed} |
| Ambígua vs. matéria manual — revisão humana (fora da importação) | ${summary.manualAmbiguous} |
| Precisam de revisão manual | ${summary.needsReview} |
| Em quarentena editorial | ${summary.quarantined} |
| Rejeitadas (falha de busca) | ${summary.rejected} |
| Exceções de data | ${summary.dateExceptions} |
| Falha ao buscar detalhe (sem conclusão) | ${summary.detailFetchFailed} |
| Existentes idênticas ao site | ${summary.divergences.identica} |
| Existentes com divergência | ${summary.alreadyExisting - summary.divergences.identica} (site: ${summary.divergences.alterada_no_site}; sistema: ${summary.divergences.editada_no_sistema}; ambos: ${summary.divergences.alterada_nos_dois}) |
| Imagens pendentes nas novas elegíveis | ${summary.imagesPendingInNewEligible} |
| Imagens faltando em matérias existentes | ${summary.missingImagesOnExisting} (em ${summary.existingWithMissingImages} matéria(s)) |
| Galerias com mais de 20 imagens (parser guarda 20) | ${summary.truncatedGalleries} |

## Distribuição por categoria

| Editoria legada → destino | Novas | Existentes | Fora da importação |
|---|---|---|---|
${Object.entries(summary.byCategory).sort().map(([k, v]) => `| ${k} | ${v.novas} | ${v.existentes} | ${v.outras} |`).join("\n")}

## Estimativa de consumo da importação efetiva (\`--commit --publish-recent\`)

| Recurso | Estimativa |
|---|---|
| Downloads de imagem do site legado | ${consumption.legacyImageDownloads} |
| Requisições ao Supabase (aprox.) | ${consumption.supabaseRequestsEstimate} |
| Objetos gravados no R2 (PUT) | ${consumption.r2PutObjects} |
| Conferências públicas no R2 (GET) | ${consumption.r2PublicGetChecks} |
| Volume original das imagens (antes da conversão WebP; teto) | ${mb(consumption.imageBytesOriginalUpperBound)} MB${consumption.imagesWithUnknownSize ? ` (+${consumption.imagesWithUnknownSize} sem tamanho informado)` : ""} |

## Divergências das matérias já existentes (nada é sobrescrito)

${divergentRows.length === 0 ? "Nenhuma divergência." : divergentRows.map((r) => `- **${r.title}** — ${DIVERGENCE_LABELS[r.divergence.kind]}; campos diferentes: ${r.divergence.fields.join(", ") || "nenhum (só o hash de origem mudou)"}; imagens faltando: ${r.divergence.missingImages}; slug \`${r.divergence.slug}\` (${r.divergence.status}); ${r.sourceUrl}`).join("\n")}

${truncatedGalleries.length ? `## Galerias truncadas pelo parser

${truncatedGalleries.map((g) => `- ${g.title}: ${g.onSite} no site, ${g.kept} guardadas — ${g.url}`).join("\n")}
` : ""}
## Matérias (ordem cronológica)

${rows.map((r, i) => `### ${i + 1}. ${r.title ?? "(sem título)"}

- **Status:** ${r.status}
- **Data original (listagem, com hora real):** \`${r.publishedRawListing ?? "?"}\` — data normalizada: ${fmtDateOnly(r.publishedAt)}
- **Editoria legada / destino:** ${r.legacyCategory ?? "?"} → ${r.section ?? "?"}
- **URL de origem:** ${r.sourceUrl}
- **Situação no banco novo:** ${r.existingArticleId ? `já existe (articles.id=${r.existingArticleId})` : r.status === "elegível para importar" ? "não encontrada — candidata a nova matéria" : r.status}
- **Imagens identificadas:** ${r.images ?? 0}${r.coverUrl ? ` (capa: ${r.coverUrl})` : ""}
- **Inconsistências:** ${r.reasons?.length ? r.reasons.join("; ") : (r.httpStatus ? `HTTP ${r.httpStatus} ao buscar a página de detalhe` : "nenhuma")}
`).join("\n---\n\n")}
`;

  await writeFile(REPORT_MD, md, "utf8");
  const jsonPath = path.join(OUTPUT_DIR, `report-sync-recent-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(jsonPath, JSON.stringify({ summary, rows }, null, 2), "utf8");
  console.log(`\nRelatório humano: ${REPORT_MD}`);
  console.log(`Dados completos: ${jsonPath}`);
}

main().catch((error) => {
  console.error("Falha no report-sync-recent:", error);
  process.exitCode = 1;
});
