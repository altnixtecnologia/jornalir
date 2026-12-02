/**
 * Texto da publicação nas redes: texto simples, sem Markdown (o Facebook não interpreta asteriscos, cerquilhas etc.).
 * O texto é do operador e independe da matéria; aqui só se sugere o texto inicial e se apontam marcações incompatíveis.
 */

export const SOCIAL_MESSAGE_MAX = 5000;

function plain(value: string | undefined | null): string {
  return (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t ]+/g, " ")
    .trim();
}

/** Texto inicial a partir do título e do resumo (subtítulo). Sem o endereço: o link vai no cartão. */
export function suggestSocialMessage(input: { title: string; subtitle?: string | null }): string {
  const title = plain(input.title);
  const subtitle = plain(input.subtitle);
  return removeMarkdownMarks([title, subtitle].filter(Boolean).join("\n\n"));
}

/** Mesma regra do portal para og:description (subtítulo ou início do corpo, 190 caracteres). */
export function socialCardDescription(subtitle: string | undefined | null, body: string): string {
  const text = plain(subtitle || body).replace(/\s+/g, " ").trim();
  return text.slice(0, 190) || "Notícias e informações do Informativo Regional.";
}

const MARKDOWN_PATTERNS: RegExp[] = [
  /\*\*[^*\n]+\*\*/, // **negrito**
  /__[^_\n]+__/, // __negrito__
  /(^|\s)\*[^*\s][^*\n]*\*(?=\s|$|[.,;:!?])/, // *itálico*
  /^#{1,6}\s/m, // # título
  /\[[^\]\n]+\]\([^)\s]+\)/, // [texto](link)
  /`[^`\n]+`/, // `código`
];

export function hasMarkdownMarks(message: string): boolean {
  return MARKDOWN_PATTERNS.some((pattern) => pattern.test(message));
}

/** Remove marcações Markdown mantendo o texto (usado na sugestão e no botão "Remover marcações"). */
export function removeMarkdownMarks(message: string): string {
  return message
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, "$1 $2")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/(^|\s)\*([^*\s][^*\n]*)\*(?=\s|$|[.,;:!?])/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/`([^`\n]+)`/g, "$1");
}

/** Normaliza quebras de linha e espaços nas pontas; não altera o conteúdo escrito. */
export function normalizeSocialMessage(message: string): string {
  return message.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function validateSocialMessage(message: string): string | null {
  const normalized = normalizeSocialMessage(message);
  if (!normalized) return "Escreva o texto da publicação.";
  if (normalized.length > SOCIAL_MESSAGE_MAX) return `O texto passou de ${SOCIAL_MESSAGE_MAX.toLocaleString("pt-BR")} caracteres.`;
  return null;
}
