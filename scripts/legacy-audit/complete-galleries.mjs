#!/usr/bin/env node
// Completa galerias de matérias JÁ IMPORTADAS do legado que ficaram cortadas pelo antigo limite de 20 fotos do parser
// (04/12/2026). Alvo explícito por external_id — nunca varre o acervo. Reaproveita reconcileArticleImages em modo
// addOnly (lib/importer.mjs): vínculos existentes (capa, ordem, legenda, crédito) intocados; só acrescenta as fotos que
// faltam, depois das existentes, na ordem original; nunca toca título/corpo/data/status da matéria.
// Exige que as faltantes sejam exatamente o FINAL da galeria original (senão a ordem não seria preservada) — aborta.
//
// Uso:
//   node --env-file=.env.local scripts/legacy-audit/complete-galleries.mjs --ids=15490801,15490873          (simulação)
//   node --env-file=.env.local scripts/legacy-audit/complete-galleries.mjs --ids=15490801,15490873 --commit
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchText, createRateLimiter } from "./lib/http.mjs";
import { parseArticlePage } from "./lib/parse.mjs";
import { collectImageRefs } from "./lib/pipeline.mjs";
import { normalizeUrl, PROVIDER } from "./lib/identity.mjs";
import { supabaseAdmin, reconcileArticleImages } from "./lib/importer.mjs";

const OUTPUT_DIR = path.join(fileURLToPath(new URL("./", import.meta.url)), "output");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const COMMIT = Boolean(args.commit);
const IDS = String(args.ids ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Índices (na lista de origem) que ainda não estão vinculados; ok só se forem um sufixo contíguo. */
export function missingTail(refs, linkedUrls) {
  const missing = refs.map((r, i) => (linkedUrls.has(normalizeUrl(r.src)) ? null : i)).filter((i) => i !== null);
  const isTail = missing.every((idx, k) => idx === refs.length - missing.length + k);
  return { missing, isTail };
}

async function main() {
  if (IDS.length === 0) throw new Error("Informe --ids=<external_id,...>");
  await mkdir(OUTPUT_DIR, { recursive: true });
  const sb = supabaseAdmin();
  const throttle = createRateLimiter(4);
  const log = (...m) => console.log(...m);
  log(`== complete-galleries (commit=${COMMIT}) ==`);

  for (const externalId of IDS) {
    const { data: src, error } = await sb.from("article_external_sources")
      .select("article_id, source_url, articles(slug, title, subtitle, body, status, published_at)")
      .eq("provider", PROVIDER).eq("external_id", externalId).single();
    if (error) throw error;
    const page = await fetchText(src.source_url);
    if (!page.ok) { log(`  [erro] ${src.source_url} HTTP ${page.status}`); continue; }
    const refs = collectImageRefs(parseArticlePage(page.text, src.source_url));

    const { data: links, error: lErr } = await sb.from("article_media")
      .select("role, sort_order, media_assets(origin_source_url)").eq("article_id", src.article_id);
    if (lErr) throw lErr;
    const linkedUrls = new Set(links.map((l) => l.media_assets?.origin_source_url).filter(Boolean));
    const { missing, isTail } = missingTail(refs, linkedUrls);
    log(`  ${externalId} "${src.articles.title.slice(0, 60)}": origem ${refs.length}, vinculadas ${links.length}, faltando ${missing.length} (final contíguo: ${isTail})`);
    if (!isTail) { log("    [abortado] faltantes não são o final da galeria — ordem não seria preservada"); continue; }
    if (!COMMIT || missing.length === 0) continue;

    const outcome = await reconcileArticleImages(sb, src.article_id, refs, {
      articleSlug: src.articles.slug, throttle, log, dryRun: false, addOnly: true,
      imageExceptionsFile: path.join(OUTPUT_DIR, "complete-galleries-image-exceptions.ndjson"),
    });
    log(`    acrescentadas ${outcome.added.length} (novas no R2 ${outcome.uploaded}, reaproveitadas ${outcome.reused}, já vinculadas ${outcome.alreadyLinked}, falhas ${outcome.failed})`);

    const { data: after } = await sb.from("articles").select("slug, title, subtitle, body, status, published_at").eq("id", src.article_id).single();
    const unchanged = ["slug", "title", "subtitle", "body", "status", "published_at"].every((k) => after[k] === src.articles[k]);
    log(`    campos da matéria inalterados: ${unchanged}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error("Falha no complete-galleries:", e); process.exitCode = 1; });
}
