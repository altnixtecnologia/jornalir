import type { SocialPublicationStatus } from "./socialTypes";

/**
 * Texto da situação de um pedido do Instagram em andamento, a partir do progresso gravado pelo worker em etapas
 * (social_publications.progress.counts). Sem progresso legível: texto genérico de fila/processamento.
 */
export interface InstagramLiveState {
  status: SocialPublicationStatus;
  progress?: { counts?: { stage?: string; total?: number; images?: number; containers?: number } | null } | null;
}

export function describeInstagramProgress(state: InstagramLiveState): string {
  const counts = state.progress?.counts ?? null;
  const total = Number(counts?.total) || 0;
  if (state.status === "scheduled") return counts ? "Continuando o compartilhamento (próxima etapa)…" : "Na fila para processamento…";
  if (state.status !== "processing") return "";
  switch (counts?.stage) {
    case "images": return `Preparando as imagens (${Number(counts.images) || 0} de ${total})…`;
    case "containers": return `Enviando as imagens à Meta (${Number(counts.containers) || 0} de ${total})…`;
    case "container": return total > 1 ? "Montando o carrossel na Meta…" : "Enviando a imagem à Meta…";
    case "waiting": return "Aguardando a Meta processar as imagens…";
    case "publishing": return "Publicando no Instagram…";
    default: return "Processando o compartilhamento…";
  }
}

export const INSTAGRAM_WATCH = {
  /** Intervalo entre leituras da situação, só enquanto há pedido ativo e a tela está aberta. */
  intervalMs: 3000,
  /** Limite de leituras por acompanhamento (~5 min); depois disso, apenas aviso para atualizar a página. */
  maxChecks: 100,
} as const;
