/**
 * Agendamento nas redes sociais (05/12/2026) — regras puras, iguais às do banco (20261210100000).
 *
 * - "Agora" ou "Em data e horário" por rede. O horário precisa estar entre 2 min e 60 dias à frente e nunca antes da
 *   publicação programada da matéria; se a matéria ainda não estiver no ar na hora, o compartilhamento espera.
 * - Editar = pedir de novo para a mesma matéria: o banco atualiza o MESMO pedido enquanto ele não começou.
 * - Antecipar e cancelar valem só para pedido programado que ainda não começou.
 * - Consumo: um pedido programado para depois NÃO é acompanhado pela tela (nenhuma leitura periódica) e não aciona a
 *   Vercel; quem o dispara na hora é o vigia do banco (SQL a cada minuto, só enquanto existir pedido ativo).
 * - Meta: legenda e seleção de fotos ficam gravadas no pedido; contêineres (validade ~24 h) e quadros temporários são
 *   criados só na hora da publicação.
 */
import type { SocialPublicationRow } from "./socialTypes";

export const SOCIAL_SCHEDULE_MIN_LEAD_MS = 2 * 60_000;
export const SOCIAL_SCHEDULE_MAX_DAYS = 60;

export type SocialWhen = "manual" | "scheduled";

/** Valida o horário escolhido (ISO). Devolve a mensagem de erro ou null. */
export function validateSocialSchedule(
  iso: string | null | undefined,
  nowMs: number,
  articleScheduledAt?: string | null,
): string | null {
  const at = Date.parse(iso ?? "");
  if (!Number.isFinite(at)) return "Informe a data e a hora do compartilhamento.";
  if (at < nowMs + SOCIAL_SCHEDULE_MIN_LEAD_MS) return "Escolha uma data e hora futuras para o compartilhamento.";
  if (at > nowMs + SOCIAL_SCHEDULE_MAX_DAYS * 24 * 60 * 60_000) return `Programe o compartilhamento para no máximo ${SOCIAL_SCHEDULE_MAX_DAYS} dias.`;
  const articleAt = Date.parse(articleScheduledAt ?? "");
  if (Number.isFinite(articleAt) && at < articleAt) return "O compartilhamento não pode ser programado para antes da publicação da matéria.";
  return null;
}

type RowState = Pick<SocialPublicationRow, "status" | "mode" | "scheduled_for">;

/** Programado e ainda não chegou a hora. */
export function isScheduledForLater(row: RowState | null | undefined, nowMs: number): boolean {
  if (!row || row.status !== "scheduled" || row.mode !== "scheduled" || !row.scheduled_for) return false;
  const at = Date.parse(row.scheduled_for);
  return Number.isFinite(at) && at > nowMs;
}

/** Pode editar, antecipar ou cancelar (o banco confere de novo, inclusive se já começou). */
export function canChangeScheduled(row: RowState | null | undefined): boolean {
  return Boolean(row && row.status === "scheduled" && row.mode === "scheduled");
}

/**
 * A tela só acompanha (lendo a linha a cada 3 s, no máximo ~5 min) o que deve terminar em instantes: em processamento
 * ou na fila para agora. Programado para depois: nenhuma leitura.
 */
export function shouldWatchSocialRow(row: RowState | null | undefined, nowMs: number): boolean {
  if (!row) return false;
  if (row.status === "processing") return true;
  return row.status === "scheduled" && !isScheduledForLater(row, nowMs);
}
