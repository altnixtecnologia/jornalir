#!/usr/bin/env node
// Conferência SOMENTE LEITURA: matérias importadas do site antigo numa execução × matérias capturadas dos PDFs
// (01/12/2026). Procura duplicidades que o título sozinho não revela (o impresso costuma usar outro título).
//
// Sinais por par (só pares dentro da janela de datas da edição):
//   - similaridade do título; coincidência do texto (palavras significativas, nos dois sentidos);
//   - pessoas e entidades: nomes próprios (sequências com inicial maiúscula) em comum;
//   - números: valores, datas, placares e quantidades em comum;
//   - localidade: municípios da região citados em comum;
//   - distância entre a data do site e a da edição impressa.
// Nada é alterado: o resultado é uma lista de candidatos com as evidências, para decisão do proprietário.
//
// Uso: node --env-file=<.env.local> scripts/legacy-audit/review-new-vs-pdf.mjs [--since=2026-12-01T00:00:00Z]
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { supabaseAdmin } from "./lib/importer.mjs";
import { PROVIDER } from "./lib/identity.mjs";
import { normalizeTitle } from "./lib/integrity.mjs";
import { plainText, significantWords } from "./lib/existing-match.mjs";

const OUT = fileURLToPath(new URL("./output/", import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, "").split("="); return [k, v ?? true]; }));
const SINCE = typeof args.since === "string" ? args.since : "2026-12-01T00:00:00Z";
const WINDOW_DAYS = 10;
const TOWNS = ["sao joao do sul", "santa rosa do sul", "passo de torres", "praia grande", "torres", "mampituba", "morrinhos do sul",
  "sombrio", "balneario gaivota", "jacinto machado", "ermo", "timbe do sul", "turvo", "ararangua", "tres cachoeiras", "dom pedro de alcantara", "terra de areia"];

const fold = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const STOP = new Set(["A", "O", "As", "Os", "Em", "No", "Na", "De", "Do", "Da", "E", "Para", "Com", "Por", "Segundo", "Durante", "Neste", "Nesta", "Foto", "Fotos", "Divulgação"]);

/** Nomes próprios: sequências de palavras com inicial maiúscula (com "de/da/do/dos/das" no meio), fora do início de frase. */
export function properNames(text) {
  const names = new Set();
  const re = /(?:^|[^.!?]\s)((?:[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,}(?:\s+(?:de|da|do|dos|das|e)\s+|\s+)?)+)/g;
  for (const m of (text || "").matchAll(re)) {
    const name = m[1].trim().replace(/\s+(de|da|do|dos|das|e)$/i, "");
    if (name.split(/\s+/).length >= 2 && !STOP.has(name.split(" ")[0])) names.add(fold(name));
  }
  return names;
}

export function numbersIn(text) {
  return new Set([...(text || "").matchAll(/\b\d[\d.,]*\b/g)].map((m) => m[0].replace(/[.,]$/, "")).filter((n) => n.replace(/\D/g, "").length >= 2));
}

export function townsIn(text) {
  const t = fold(text);
  return new Set(TOWNS.filter((town) => new RegExp(`\\b${town}\\b`).test(t)));
}

function overlapOver(a, b) { if (!a.size) return 0; let s = 0; for (const x of a) if (b.has(x)) s += 1; return s / a.size; }
function shared(a, b) { return [...a].filter((x) => b.has(x)); }
function jaccard(a, b) { if (!a.size || !b.size) return 0; const s = shared(a, b).length; return s / (a.size + b.size - s); }
const titleTokens = (t) => new Set(normalizeTitle(t).split(/\s+/).filter((w) => w.length >= 3));
const days = (a, b) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86400000;

async function main() {
  const sb = supabaseAdmin();
  const { data: sources, error: sErr } = await sb.from("article_external_sources").select("article_id, source_url").eq("provider", PROVIDER).gte("imported_at", SINCE);
  if (sErr) throw sErr;
  const importedIds = sources.map((s) => s.article_id);
  const urlById = new Map(sources.map((s) => [s.article_id, s.source_url]));
  const imported = [];
  for (let i = 0; i < importedIds.length; i += 100) {
    const { data, error } = await sb.from("articles").select("id, origin, title, body, published_at").in("id", importedIds.slice(i, i + 100)).eq("origin", "legacy_site");
    if (error) throw error; imported.push(...data);
  }
  const { data: pdf, error: pErr } = await sb.from("articles").select("id, title, body, status, published_at, created_at, newspaper_page, newspaper_editions(edition_number, publication_date)").eq("origin", "pdf");
  if (pErr) throw pErr;
  const prep = (r) => { const text = plainText(r.body); return { words: significantWords(text), names: properNames(text), nums: numbersIn(text), towns: townsIn(`${r.title} ${text}`), tt: titleTokens(r.title) }; };
  const P = pdf.map((r) => ({ ...r, ...prep(r), refDate: r.newspaper_editions?.publication_date || r.published_at || r.created_at }));
  const candidates = [];
  for (const n of imported) {
    const N = prep(n);
    for (const p of P) {
      if (days(n.published_at, p.refDate) > WINDOW_DAYS) continue;
      const signals = {
        titulo: Number(jaccard(N.tt, p.tt).toFixed(2)),
        texto: Number(Math.min(overlapOver(p.words, N.words), overlapOver(N.words, p.words)).toFixed(2)),
        nomes: shared(N.names, p.names), numeros: shared(N.nums, p.nums), localidades: shared(N.towns, p.towns),
        dias: Number(days(n.published_at, p.refDate).toFixed(1)),
      };
      // Pré-filtro amplo (só para revisão): texto parecido OU vários nomes próprios em comum com título parecido.
      const strong = signals.texto >= 0.5 || (signals.nomes.length >= 2 && signals.titulo >= 0.3) || signals.titulo >= 0.6;
      if (strong) candidates.push({ nova: { id: n.id, title: n.title, url: urlById.get(n.id), publishedAt: n.published_at }, pdf: { id: p.id, title: p.title, status: p.status, edicao: p.newspaper_editions?.edition_number, pagina: p.newspaper_page }, signals });
    }
  }
  candidates.sort((a, b) => b.signals.texto - a.signals.texto);
  const file = path.join(OUT, "review-new-vs-pdf.json");
  await writeFile(file, JSON.stringify({ generatedAt: new Date().toISOString(), comparedNew: imported.length, comparedPdf: P.length, candidates }, null, 1));
  console.log(`Novas comparadas: ${imported.length} | matérias do PDF: ${P.length} | pares candidatos: ${candidates.length}`);
  for (const c of candidates) console.log(`texto=${c.signals.texto} título=${c.signals.titulo} dias=${c.signals.dias} nomes=${c.signals.nomes.length} números=${c.signals.numeros.length} locais=${c.signals.localidades.join("/")}\n  NOVA ${c.nova.id} ${c.nova.title.slice(0, 80)}\n  PDF  ${c.pdf.id} (ed${c.pdf.edicao} p${c.pdf.pagina}, ${c.pdf.status}) ${c.pdf.title.slice(0, 80)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
