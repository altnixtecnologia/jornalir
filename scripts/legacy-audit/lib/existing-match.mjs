// Correspondência entre uma matéria do site legado e as matérias JÁ cadastradas no sistema novo que NÃO vieram do
// legado: capturadas dos PDFs das edições (origin='pdf') e cadastradas à mão (origin='manual') — 01/12/2026.
//
// Prioridade do proprietário: uma matéria do site antigo que corresponde com segurança a uma matéria do PDF NÃO vira
// uma segunda matéria; a do PDF é preservada (ID, edição, texto revisado, estado) e só recebe o que falta (fotografias)
// e o registro da origem. Por isso a decisão aqui é CONSERVADORA:
//   - "confirmed" só com evidência forte de que é a MESMA matéria (título equivalente E conteúdo em comum; ou título
//     parecido E conteúdo quase igual) dentro da janela de datas;
//   - "doubtful" quando há só parte dos sinais (vai para revisão humana, nunca é importada nem complementada);
//   - null quando não há relação plausível.
// Mesmo assunto com nomes/números diferentes (outro jogo, outra reunião) não passa no sinal de conteúdo.
import { normalizeTitle } from "./integrity.mjs";

const HTML_TAG = /<[^>]+>/g;
const NON_WORD = /[^a-z0-9]+/g;
const MIN_SIGNIFICANT_WORDS = 6;

/** Janela de datas por origem: manual = data de cadastro (até 4 dias, critério já usado no sync); PDF = data da edição
 * impressa (semanal: a matéria costuma sair no site até ~1 semana antes ou depois da edição). */
export const DATE_WINDOW_DAYS = { manual: 4, pdf: 10 };

export function plainText(html) {
  return (html || "").replace(HTML_TAG, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function fold(text) {
  return (text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function significantWords(text) {
  return new Set(fold(text).split(NON_WORD).filter((w) => w.length >= 5));
}

function titleTokens(title) {
  return new Set(normalizeTitle(title).split(/\s+/).filter((w) => w.length >= 3));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function overlapOver(base, other) {
  if (base.size < MIN_SIGNIFICANT_WORDS || !other.size) return 0;
  let shared = 0;
  for (const w of base) if (other.has(w)) shared += 1;
  return shared / base.size;
}

function daysBetween(isoA, isoB) {
  return Math.abs(new Date(`${isoA}T00:00:00Z`).getTime() - new Date(`${isoB}T00:00:00Z`).getTime()) / 86400000;
}

/**
 * Data de referência de uma matéria não-legada: data da EDIÇÃO impressa > publicação > cadastro. A edição vem antes
 * porque a equipe pode publicar a matéria do PDF dias depois (caso real: edição 05/11, publicada pela equipe em 16/11,
 * site antigo 04/11 — pela data de publicação ficava fora da janela e a duplicidade passava despercebida).
 */
export function referenceDateIso(row) {
  return (row.edition_date || row.published_at || row.created_at || "").slice(0, 10);
}

/** Prepara as matérias não-legadas (uma consulta só, feita pelo chamador) para comparação repetida. */
export function prepareExisting(rows) {
  return rows.map((row) => ({
    id: row.id,
    origin: row.origin,
    status: row.status,
    title: row.title,
    slug: row.slug,
    dateIso: referenceDateIso(row),
    normalizedTitle: normalizeTitle(row.title),
    titleTokens: titleTokens(row.title),
    words: significantWords(plainText(row.body)),
    mediaCount: row.mediaCount ?? 0,
    hasLegacySource: Boolean(row.hasLegacySource),
    editionNumber: row.edition_number ?? null,
  }));
}

/**
 * Melhor correspondência de UMA matéria do legado contra as não-legadas preparadas.
 * Retorna { verdict: "confirmed" | "doubtful", existing, signals } ou null.
 */
export function matchLegacyAgainstExisting({ title, dateIso, bodyText }, existing) {
  if (!dateIso || !existing?.length) return null;
  const nt = normalizeTitle(title);
  const tt = titleTokens(title);
  const words = significantWords(bodyText || "");
  let best = null;
  for (const row of existing) {
    if (!row.dateIso) continue;
    const window = DATE_WINDOW_DAYS[row.origin] ?? 4;
    if (daysBetween(dateIso, row.dateIso) > window) continue;
    const titleEquivalent = Boolean(nt && row.normalizedTitle) && (nt === row.normalizedTitle || nt.includes(row.normalizedTitle) || row.normalizedTitle.includes(nt));
    const titleSimilarity = jaccard(tt, row.titleTokens);
    // Conteúdo: proporção das palavras significativas da matéria EXISTENTE presentes no legado (critério já usado
    // pela guarda das manuais) e, no sentido inverso, um mínimo — um texto curto não "cabe" num longo de outro assunto.
    const overlap = overlapOver(row.words, words);
    const reverse = overlapOver(words, row.words);
    const contentMatches = overlap >= 0.5 && reverse >= 0.3;
    const enoughWords = row.words.size >= 15 && words.size >= 15;
    // Texto praticamente idêntico nos dois sentidos (≥ 90%, textos não triviais) é a MESMA matéria, mesmo com o título
    // reescrito na captura do PDF — não é "mesmo assunto" (01/12/2026, casos reais: títulos encurtados na edição).
    const identicalText = overlap >= 0.9 && reverse >= 0.9 && enoughWords;
    const confirmed = (titleEquivalent && contentMatches) || (titleSimilarity >= 0.5 && overlap >= 0.75 && reverse >= 0.5 && enoughWords) || identicalText;
    const doubtful = !confirmed && (titleEquivalent || titleSimilarity >= 0.5 || overlap >= 0.5);
    if (!confirmed && !doubtful) continue;
    const score = (confirmed ? 10 : 0) + overlap + titleSimilarity;
    if (!best || score > best.score) {
      best = {
        score,
        verdict: confirmed ? "confirmed" : "doubtful",
        existing: row,
        signals: {
          titleEquivalent,
          identicalText,
          titleSimilarity: Number(titleSimilarity.toFixed(2)),
          contentOverlap: Number(overlap.toFixed(2)),
          reverseOverlap: Number(reverse.toFixed(2)),
          dateDistanceDays: daysBetween(dateIso, row.dateIso),
        },
      };
    }
  }
  if (!best) return null;
  const { score, ...result } = best;
  return result;
}

/** Repetição na própria origem: mesmo título normalizado E texto ≥ 90% idêntico nos dois sentidos. */
export function isSameText(aTitle, aBody, bTitle, bBody) {
  const ta = normalizeTitle(aTitle), tb = normalizeTitle(bTitle);
  if (!ta || !tb || !(ta === tb || ta.includes(tb) || tb.includes(ta))) return false;
  const wa = significantWords(plainText(aBody)), wb = significantWords(plainText(bBody));
  if (wa.size < 15 || wb.size < 15) return false;
  return overlapOver(wa, wb) >= 0.9 && overlapOver(wb, wa) >= 0.9;
}
