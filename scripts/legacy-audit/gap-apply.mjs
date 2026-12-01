#!/usr/bin/env node
// Aplicação CONTROLADA do inventário completo (gap-inventory-latest.json) — 01/12/2026.
//
// Só executa os casos seguros já classificados pelo inventário; dúvidas e possíveis duplicidades nunca são tocadas.
//   novas      (A) matéria inexistente no destino → importCandidate (RPC atômica legacy_import_article), status
//                  "published" — política das importações históricas do legado (decisão do proprietário, 18/10/2026).
//                  notification_mode fica no padrão 'none' (o gatilho de push ignora) e nenhum destaque é criado.
//   semfotos   (C) matéria do legado sem nenhuma foto, mas com fotos na origem → acrescenta as fotos.
//   incompletas(D) matéria do legado com parte das fotos → acrescenta SÓ as faltantes (modo addOnly: capa, ordem,
//                  legendas e créditos escolhidos pela equipe ficam como estão).
//   pdf / manual   matéria já existente (capturada do PDF ou cadastrada à mão) que corresponde com segurança à do site
//                  antigo → registra a origem (impede futura duplicação) e, SÓ se ela não tiver nenhuma foto, acrescenta
//                  as fotos da origem. Título, subtítulo, texto, estado, edição e datas ficam intactos.
//
// Sem --commit: simulação (não grava nada). Com --commit: grava, em lotes (--limit), com:
//   - progresso em output/gap-apply-progress.ndjson (reexecução pula o que já foi concluído);
//   - idempotência do banco (fontes únicas por provider; mídia reaproveitada por URL de origem);
//   - registro de cada alteração (IDs e campos) em output/gap-apply-changes-<data>.ndjson;
//   - falhas de imagem em output/gap-apply-image-exceptions.ndjson (podem ser retomadas).
//
// Uso: node --env-file=<.env.local> scripts/legacy-audit/gap-apply.mjs --only=novas,semfotos,incompletas,pdf,manual
//      [--limit=50] [--commit] [--rps=2]
import { appendFile, readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRateLimiter } from "./lib/http.mjs";
import { parseListingItems, parseArticlePage } from "./lib/parse.mjs";
import { PROVIDER, sourceHash, normalizeUrl } from "./lib/identity.mjs";
import { CATEGORY_TO_SECTION_SLUG } from "./lib/batches.mjs";
import { parseBrDateTime, toPublishedAtIso } from "./lib/dates.mjs";
import { dedupeByIdentity, candidateKey, collectImageRefs } from "./lib/pipeline.mjs";
import { supabaseAdmin, resolveGeralLocalityId, importCandidate, reconcileArticleImages } from "./lib/importer.mjs";
import { publishLinkedPdfArticle } from "./lib/publish-linked.mjs";

const HERE = fileURLToPath(new URL("./", import.meta.url));
const OUT_ROOT = path.join(HERE, "output");
const LISTING_CACHE = path.join(OUT_ROOT, "gap-cache", "listing");
const DETAIL_CACHE = path.join(OUT_ROOT, "gap-cache", "detail");
const PROGRESS_FILE = path.join(OUT_ROOT, "gap-apply-progress.ndjson");
const IMAGE_EXCEPTIONS = path.join(OUT_ROOT, "gap-apply-image-exceptions.ndjson");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const COMMIT = Boolean(args.commit);
const ONLY = new Set(String(args.only || "").split(",").filter(Boolean));
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const RPS = args.rps ? Number(args.rps) : 2;
const INVENTORY = typeof args.inventory === "string" ? args.inventory : path.join(OUT_ROOT, "gap-inventory-latest.json");
const STAMP = new Date().toISOString().replace(/[:.]/g, "-");
const CHANGES_FILE = path.join(OUT_ROOT, `gap-apply-changes-${STAMP}.ndjson`);
const safeName = (s) => s.replace(/[^a-z0-9_-]+/gi, "_");
const log = (...m) => console.log(...m);

if (ONLY.size === 0) {
  console.error("Informe --only=novas,semfotos,incompletas,pdf,manual,publicar-pdf (um ou mais).");
  process.exit(2);
}

/** Candidatas reconstruídas das listagens em cache (mesma identidade/primária do inventário; sem rede). */
async function loadCandidatesFromCache() {
  const files = new Set(await readdir(LISTING_CACHE));
  const items = [];
  for (const category of Object.keys(CATEGORY_TO_SECTION_SLUG)) {
    // Todas as páginas desta categoria presentes no cache (o inventário da janela guarda só as últimas).
    const prefix = `${safeName(category)}-`;
    const isPage = (name) => name.startsWith(prefix) && /^\d+\.html$/.test(name.slice(prefix.length));
    for (const file of [...files].filter(isPage)) {
      items.push(...parseListingItems(await readFile(path.join(LISTING_CACHE, file), "utf8"), category));
    }
  }
  const byKey = new Map();
  for (const c of dedupeByIdentity(items)) {
    const parsed = parseBrDateTime(c.primary.listingDateRaw);
    byKey.set(candidateKey(c), { ...c, publishedIso: parsed && !parsed.isBug ? parsed.dateIso : null });
  }
  return byKey;
}

async function detailFor(key) {
  const file = path.join(DETAIL_CACHE, `${safeName(key)}.html`);
  if (!existsSync(file)) return null;
  const c = { url: null };
  const html = await readFile(file, "utf8");
  return { html, parse: (url) => parseArticlePage(html, url ?? c.url) };
}

async function loadProgress() {
  const done = new Set();
  if (!existsSync(PROGRESS_FILE)) return done;
  for (const line of (await readFile(PROGRESS_FILE, "utf8")).split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    // Vale o ÚLTIMO registro de cada item (uma linha {ok:false, reaberto} permite refazer um item específico).
    if (row.ok) done.add(`${row.group}|${row.key}`);
    else done.delete(`${row.group}|${row.key}`);
  }
  return done;
}

async function record(file, row) { await appendFile(file, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n", "utf8"); }

async function main() {
  const { summary, results } = JSON.parse(await readFile(INVENTORY, "utf8"));
  const sb = supabaseAdmin();
  const host = new URL(process.env.SUPABASE_URL).host;
  if (host !== summary.destinationHost) throw new Error(`Destino diferente do inventário: ${host} x ${summary.destinationHost}`);
  log(`== gap-apply (${COMMIT ? "GRAVAÇÃO" : "simulação"}) — destino ${host}, grupos: ${[...ONLY].join(", ")}, limite ${LIMIT} ==`);

  const candidates = await loadCandidatesFromCache();
  const done = await loadProgress();
  const throttle = createRateLimiter(RPS);
  const localityId = COMMIT ? await resolveGeralLocalityId(sb) : null;
  const sectionCache = new Map();
  const totals = { processed: 0, skippedDone: 0, imported: 0, alreadyExisting: 0, sourcesLinked: 0, imagesUploaded: 0, imagesReused: 0, imagesAlreadyLinked: 0, imagesFailed: 0, photosSkippedHasMedia: 0, published: 0, alreadyPublished: 0, publishBlocked: 0, errors: 0 };

  // Regra definitiva (01/12/2026): matéria do PDF com correspondência confirmada é publicada com a data original do
  // site antigo, se não houver impedimento editorial (ver lib/publish-linked.mjs). Nunca publica outras matérias.
  const pending = [];
  async function tryPublish(group, key, articleId, url) {
    const out = await publishLinkedPdfArticle(sb, articleId, { dryRun: !COMMIT, sectionCache, localityId, log });
    if (out.published) {
      totals.published += 1;
      await record(CHANGES_FILE, { group, key, url, articleId, action: "publicada com a data original do site antigo", fields: out.fields, publishedAt: out.publishedAt });
      log(`  [publicada] ${articleId} em ${out.publishedAt} (${out.fields.join(", ")})`);
    } else if (out.alreadyPublished) {
      totals.alreadyPublished += 1;
    } else if (out.wouldPublish) {
      totals.published += 1;
      log(`  [simulação] publicaria ${articleId} em ${out.publishedAt} (${out.fields.join(", ")})`);
    } else {
      totals.publishBlocked += 1;
      pending.push({ articleId, url, blockers: out.blockers });
      log(`  [não publicada] ${articleId}: ${out.blockers.join("; ")}`);
    }
  }

  // Matérias do PDF JÁ vinculadas (execuções anteriores): consulta direta ao banco, sem inventário nem download.
  if (ONLY.has("publicar-pdf")) {
    const { data: linked, error } = await sb.from("article_external_sources").select("article_id, source_url, external_id")
      .eq("provider", PROVIDER).contains("raw_metadata", { linkedToExisting: "pdf" });
    if (error) throw error;
    log(`Matérias do PDF vinculadas ao site antigo: ${linked?.length ?? 0}`);
    for (const row of linked ?? []) {
      if (totals.processed >= LIMIT) break;
      totals.processed += 1;
      try { await tryPublish("publicar-pdf", `id:${row.external_id}`, row.article_id, row.source_url); }
      catch (e) { totals.errors += 1; log(`  [ERRO] publicar-pdf ${row.article_id}: ${String(e?.message || e)}`); }
    }
  }

  const work = [];
  if (ONLY.has("novas")) for (const r of results.A) work.push({ group: "novas", key: r.key, row: r });
  if (ONLY.has("semfotos")) for (const r of results.C) work.push({ group: "semfotos", key: r.key, row: r });
  if (ONLY.has("incompletas")) for (const r of results.D) work.push({ group: "incompletas", key: r.key, row: r });
  if (ONLY.has("pdf")) for (const r of results.pdfMatch) work.push({ group: "pdf", key: r.key, row: r });
  if (ONLY.has("manual")) for (const r of results.manualMatch) work.push({ group: "manual", key: r.key, row: r });

  // Slugs das matérias existentes a complementar: uma consulta só.
  const existingIds = [...new Set(work.map((w) => w.row.articleId || w.row.existingId).filter(Boolean))];
  const slugById = new Map();
  for (let i = 0; i < existingIds.length; i += 200) {
    const { data, error } = await sb.from("articles").select("id, slug").in("id", existingIds.slice(i, i + 200));
    if (error) throw error;
    for (const r of data ?? []) slugById.set(r.id, r.slug);
  }

  for (const item of work) {
    if (totals.processed >= LIMIT) break;
    if (done.has(`${item.group}|${item.key}`)) { totals.skippedDone += 1; continue; }
    const c = candidates.get(item.key);
    const cached = await detailFor(item.key);
    const detail = cached?.parse(c?.primary.url ?? item.row.url) ?? null;
    if (!c || !detail) {
      log(`  [pulada] ${item.group} ${item.row.url}: ${!c ? "não está nas listagens em cache" : "detalhe ausente no cache"}`);
      totals.errors += 1;
      continue;
    }
    totals.processed += 1;
    const refs = collectImageRefs(detail);
    try {
      if (item.group === "novas") {
        if (!COMMIT) { log(`  [simulação] importaria "${detail.title}" (${c.publishedIso}) com ${refs.length} foto(s)`); continue; }
        const stats = { imported: 0, skippedExisting: 0, uploadedImages: 0, reusedImages: 0, alreadyLinkedImages: 0, correctedImages: 0, failedImages: 0 };
        const out = await importCandidate(sb, c, detail, { sectionCache, localityId, throttle, log, dryRun: false, batchStats: stats, imageExceptionsFile: IMAGE_EXCEPTIONS, targetStatus: "published", callerLabel: "gap-apply" });
        totals.imported += stats.imported; totals.alreadyExisting += stats.skippedExisting;
        totals.imagesUploaded += stats.uploadedImages; totals.imagesReused += stats.reusedImages; totals.imagesAlreadyLinked += stats.alreadyLinkedImages; totals.imagesFailed += stats.failedImages;
        await record(CHANGES_FILE, { group: item.group, key: item.key, url: c.primary.url, articleId: out.articleId, action: out.status, fields: out.status === "imported" ? ["articles (nova)", "article_external_sources (nova)", "article_media"] : ["article_media"], images: { uploaded: stats.uploadedImages, reused: stats.reusedImages, failed: stats.failedImages } });
        await record(PROGRESS_FILE, { group: item.group, key: item.key, ok: stats.failedImages === 0, articleId: out.articleId });
        log(`  [${out.status}] ${out.articleId} "${detail.title}" fotos +${stats.uploadedImages + stats.reusedImages}${stats.failedImages ? ` (falhas ${stats.failedImages})` : ""}`);
        continue;
      }

      const articleId = item.row.articleId || item.row.existingId;
      const slug = slugById.get(articleId);
      if (!slug) throw new Error(`matéria ${articleId} não encontrada`);
      const changes = [];

      if (item.group === "pdf" || item.group === "manual") {
        // Registro da origem (impede uma segunda matéria): só se nem a matéria nem o id externo já tiverem fonte.
        const { data: bySource } = await sb.from("article_external_sources").select("id, article_id").eq("provider", PROVIDER)
          .or(c.identity.externalId ? `external_id.eq.${c.identity.externalId}` : `source_url.eq.${c.identity.normalizedUrl}`);
        const { data: byArticle } = await sb.from("article_external_sources").select("id").eq("provider", PROVIDER).eq("article_id", articleId);
        if ((bySource ?? []).length === 0 && (byArticle ?? []).length === 0) {
          const parsed = parseBrDateTime(detail.publishedRaw) ?? { dateIso: c.publishedIso, time: null, precision: "date_only" };
          const originalPublishedAt = toPublishedAtIso(parsed);
          if (COMMIT) {
            const { error } = await sb.from("article_external_sources").insert({
              article_id: articleId, provider: PROVIDER,
              external_id: c.identity.externalId, source_url: c.identity.normalizedUrl, source_slug: c.primary.slug,
              original_category: c.primary.category, original_subcategory: c.primary.category.startsWith("colunistas/") ? c.primary.category.split("/")[1] : null,
              original_author: detail.sourceLabel || null, original_published_at: originalPublishedAt, source_hash: sourceHash(c.primary, detail),
              raw_metadata: { linkedToExisting: item.group, matchSignals: item.row.signals, listingTitle: c.primary.title, listingDateRaw: c.primary.listingDateRaw, datePrecision: parsed.precision, linkedBy: "gap-apply 01/12/2026" },
            });
            if (error) throw error;
          }
          totals.sourcesLinked += 1;
          changes.push("article_external_sources (nova, vinculada à matéria existente)");
        }
        // Fotos escolhidas pela equipe = vínculos que NÃO vieram desta mesma origem. Havendo alguma, nada é acrescentado
        // (revisão editorial). As fotos já trazidas desta origem numa execução anterior não contam (permite retomar).
        const sourceUrls = new Set(refs.map((r) => normalizeUrl(r.src)));
        const { data: links, error: linksErr } = await sb.from("article_media").select("id, media_assets(origin_source_url)").eq("article_id", articleId);
        if (linksErr) throw linksErr;
        const count = (links ?? []).filter((l) => !sourceUrls.has(l.media_assets?.origin_source_url)).length;
        if (count > 0) {
          totals.photosSkippedHasMedia += 1;
          if (COMMIT) await record(CHANGES_FILE, { group: item.group, key: item.key, url: c.primary.url, articleId, action: "origem registrada; fotos NÃO alteradas (a matéria já tem fotos — revisão editorial)", fields: changes });
          if (COMMIT) await record(PROGRESS_FILE, { group: item.group, key: item.key, ok: true, articleId });
          log(`  [${COMMIT ? "ok" : "simulação"}] ${item.group} ${articleId}: origem ${changes.length ? "registrada" : "já registrada"}; já tem ${count} foto(s) — não alteradas`);
          if (item.group === "pdf" && COMMIT) await tryPublish(item.group, item.key, articleId, c.primary.url);
          continue;
        }
      }

      if (!COMMIT) { log(`  [simulação] ${item.group} ${articleId}: acrescentaria até ${refs.length} foto(s) (só as faltantes)`); continue; }
      const outcome = await reconcileArticleImages(sb, articleId, refs, { articleSlug: slug, throttle, log, dryRun: false, imageExceptionsFile: IMAGE_EXCEPTIONS, addOnly: true });
      totals.imagesUploaded += outcome.uploaded; totals.imagesReused += outcome.reused; totals.imagesAlreadyLinked += outcome.alreadyLinked; totals.imagesFailed += outcome.failed;
      if (outcome.added.length) changes.push(`article_media (+${outcome.added.length})`);
      await record(CHANGES_FILE, { group: item.group, key: item.key, url: c.primary.url, articleId, action: "complementada", fields: changes, added: outcome.added, failed: outcome.failed });
      await record(PROGRESS_FILE, { group: item.group, key: item.key, ok: outcome.failed === 0, articleId });
      log(`  [complementada] ${item.group} ${articleId}: +${outcome.added.length} foto(s)${outcome.failed ? ` (falhas ${outcome.failed})` : ""}`);
      if (item.group === "pdf" && outcome.failed === 0) await tryPublish(item.group, item.key, articleId, c.primary.url);
    } catch (error) {
      totals.errors += 1;
      if (COMMIT) await record(PROGRESS_FILE, { group: item.group, key: item.key, ok: false, error: String(error?.message || error) });
      log(`  [ERRO] ${item.group} ${item.row.url}: ${String(error?.message || error)}`);
    }
  }
  log(JSON.stringify(totals, null, 1));
  if (pending.length) {
    log("Não publicadas (revisão):");
    for (const p of pending) log(`  ${p.articleId} ${p.url ?? ""}: ${p.blockers.join("; ")}`);
  }
  if (COMMIT) log(`Alterações registradas em ${CHANGES_FILE}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
