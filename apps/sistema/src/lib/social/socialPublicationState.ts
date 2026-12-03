import type { SocialPublicationRow } from "./socialTypes";

/** Situações exibidas na listagem e no editor (o pedido pedia exatamente estas cinco). */
export type SocialShareDisplayState = "not_shared" | "scheduled" | "pending" | "shared" | "failed";

export const SOCIAL_DISPLAY_LABELS: Record<SocialShareDisplayState, string> = {
  not_shared: "Não compartilhada",
  scheduled: "Programada",
  pending: "Aguardando processamento",
  shared: "Compartilhada",
  failed: "Falha",
};

export interface SocialArticleState {
  status: string;
  publishedAt?: string | null;
}

/**
 * "Programada" enquanto espera a matéria entrar no ar ou a hora escolhida; "Aguardando processamento" quando já venceu
 * (ou está sendo enviada). Incerta conta como Falha, com o detalhe "situação incerta" no texto auxiliar.
 */
export function socialDisplayState(
  row: Pick<SocialPublicationRow, "status" | "scheduled_for" | "next_attempt_at"> | null | undefined,
  article: SocialArticleState,
  now: Date = new Date(),
): SocialShareDisplayState {
  if (!row || row.status === "cancelled") return "not_shared";
  if (row.status === "published") return "shared";
  if (row.status === "failed" || row.status === "uncertain") return "failed";
  if (row.status === "processing") return "pending";
  const live = article.status === "published" && (!article.publishedAt || Date.parse(article.publishedAt) <= now.getTime());
  const timeReached = !row.scheduled_for || Date.parse(row.scheduled_for) <= now.getTime();
  const notWaitingRetry = !row.next_attempt_at || Date.parse(row.next_attempt_at) <= now.getTime();
  return live && timeReached && notWaitingRetry ? "pending" : "scheduled";
}

/** Linha mais relevante por matéria: um pedido ativo vence; senão o mais recente (já vem ordenado por created_at desc). */
export function latestSocialByArticle<T extends Pick<SocialPublicationRow, "article_id" | "status">>(rows: T[]): Map<string, T> {
  const result = new Map<string, T>();
  for (const row of rows) {
    const current = result.get(row.article_id);
    const active = (status: string): boolean => status === "scheduled" || status === "processing" || status === "uncertain";
    if (!current || (active(row.status) && !active(current.status))) result.set(row.article_id, row);
  }
  return result;
}

const TZ = "America/Sao_Paulo";
/** DD/MM/AAAA HH:MMh, horário de Brasília (ex.: 03/12/2026 14:35h). */
export function formatSocialDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}h`;
}

/**
 * Resumo discreto exibido abaixo do botão de cada rede (03/12/2026): situação do pedido mais recente e a última postagem
 * BEM-SUCEDIDA (data/hora e quem pediu). Usa só o histórico já carregado; quem pediu é o requested_by gravado no pedido
 * (sem nome atribuído quando o perfil não existir mais).
 */
export function socialPublishSummary(history: Array<SocialPublicationRow & { requested_by_name?: string | null }>): {
  latestStatus: SocialPublicationRow["status"] | null;
  lastSharedAt: string | null;
  lastSharedBy: string | null;
  lastSharedUrl: string | null;
} {
  const latest = history[0] ?? null;
  const shared = history.find((row) => row.status === "published") ?? null;
  return {
    latestStatus: latest?.status ?? null,
    lastSharedAt: shared ? formatSocialDateTime(shared.shared_at ?? shared.updated_at) : null,
    lastSharedBy: shared ? shared.requested_by_name ?? null : null,
    lastSharedUrl: shared?.external_url ?? null,
  };
}

/** Texto auxiliar curto da situação (tooltip da listagem e cabeçalho do editor). */
export function socialStateDetail(
  row: SocialPublicationRow | null | undefined,
  state: SocialShareDisplayState,
  article: SocialArticleState,
): string {
  if (!row || state === "not_shared") return "Ainda não compartilhada no Facebook.";
  if (state === "shared") return `Compartilhada em ${formatSocialDateTime(row.shared_at)}.`;
  if (row.status === "uncertain") return "Situação incerta: confira a Página antes de tentar novamente.";
  if (state === "failed") return row.last_error ?? "O compartilhamento falhou.";
  if (state === "pending") return "Aguardando o envio ao Facebook.";
  if (row.next_attempt_at && article.status === "published") return `Nova tentativa a partir de ${formatSocialDateTime(row.next_attempt_at)}.`;
  if (row.mode === "on_publish") return "Será compartilhada quando a matéria entrar no ar.";
  if (row.scheduled_for) {
    return article.status === "published"
      ? `Programada para ${formatSocialDateTime(row.scheduled_for)}.`
      : `Programada para ${formatSocialDateTime(row.scheduled_for)} (somente depois de a matéria entrar no ar).`;
  }
  return article.status === "published" ? "Aguardando o envio ao Facebook." : "Aguardando a publicação da matéria.";
}
