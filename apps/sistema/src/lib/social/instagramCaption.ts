/**
 * Legenda automática do Instagram (03/12/2026) a partir dos dados ORIGINAIS da matéria: título em caixa alta, subtítulo
 * (se houver) e texto. Texto simples (sem Markdown/HTML, sem endereços — links não são clicáveis na legenda).
 * Limite oficial: 2.200 caracteres. Se passar, corta por parágrafos inteiros; se nem o primeiro parágrafo couber, por
 * frases inteiras. Nunca inventa texto: só acrescenta a indicação fixa de continuação no portal.
 */
export const INSTAGRAM_CAPTION_MAX = 2200;
export const INSTAGRAM_CONTINUATION = "Continue lendo no portal Informativo Regional.";

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", quot: "\"", apos: "'", lt: "<", gt: ">", "#39": "'" };

function decode(text: string): string {
  return text.replace(/&(nbsp|amp|quot|apos|lt|gt|#39);/gi, (_, name: string) => ENTITIES[name.toLowerCase()] ?? " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}

/** Parágrafos de texto simples (aceita corpo em Markdown ou HTML legado). */
export function plainParagraphs(body: string | null | undefined): string[] {
  const text = decode((body ?? "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|li|blockquote)\s*>/gi, "\n\n")
    .replace(/<\/?(a|b|strong|em|i|u|span|mark|small|sup|sub)\b[^>]*>/gi, "") // tags de texto: sem espaço extra
    .replace(/<[^>]*>/g, " "))
    .replace(/\r\n?/g, "\n")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // imagens em Markdown
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1") // [texto](link) -> texto
    .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, (_, a?: string, b?: string) => a ?? b ?? "")
    .replace(/(^|\s)\*([^*\s][^*\n]*)\*(?=\s|$|[.,;:!?])/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/https?:\/\/\S+/g, "");
  return text.split(/\n\s*\n+/)
    .map((paragraph) => paragraph.replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").trim())
    .filter((paragraph) => paragraph.length > 0);
}

function sentences(paragraph: string): string[] {
  return paragraph.match(/[^.!?…]+(?:[.!?…]+["'”»)]*|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [paragraph];
}

export interface InstagramCaption { caption: string; truncated: boolean; length: number }

export function buildInstagramCaption(input: { title: string; subtitle?: string | null; body?: string | null }, max = INSTAGRAM_CAPTION_MAX): InstagramCaption {
  const title = plainParagraphs(input.title).join(" ").toLocaleUpperCase("pt-BR");
  const subtitle = plainParagraphs(input.subtitle).join(" ");
  const head = [title, subtitle].filter(Boolean);
  const body = plainParagraphs(input.body);
  const full = [...head, ...body].join("\n\n");
  if (full.length <= max) return { caption: full, truncated: false, length: full.length };

  const suffix = "\n\n" + INSTAGRAM_CONTINUATION;
  const budget = max - suffix.length;
  const parts: string[] = [];
  const size = (list: string[]) => list.join("\n\n").length;
  for (const block of [...head, ...body]) {
    if (size([...parts, block]) <= budget) { parts.push(block); continue; }
    // Bloco não cabe inteiro: aproveita frases completas dele (só se ainda não houver corpo suficiente).
    const kept: string[] = [];
    for (const sentence of sentences(block)) {
      const candidate = [...kept, sentence].join(" ");
      if (size([...parts, candidate]) > budget) break;
      kept.push(sentence);
    }
    if (kept.length) parts.push(kept.join(" "));
    break;
  }
  // Caso extremo (título sozinho maior que o limite): corta no último espaço, sem inventar.
  let caption = parts.join("\n\n");
  if (!caption) caption = (head[0] ?? "").slice(0, budget).replace(/\s+\S*$/, "");
  caption += suffix;
  return { caption, truncated: true, length: caption.length };
}
