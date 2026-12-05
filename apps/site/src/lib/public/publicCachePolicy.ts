/**
 * Política de cache do portal público (Módulo 1 — cache inteligente, 03/12/2026). Arquivo sem dependências do Next para
 * ser compartilhado por servidor, rota de invalidação e testes.
 *
 * Três níveis:
 *   1. Servidor/CDN: leituras públicas guardadas no Data Cache do Next (compartilhado entre instâncias na Vercel) e
 *      páginas em ISR (HTML no CDN). Cada leitura tem TAGS para invalidação por evento e uma EXPIRAÇÃO DE SEGURANÇA, que
 *      atualiza o conteúdo mesmo que o aviso do sistema falhe ou não exista (publicação programada pelo pg_cron, janelas
 *      de destaque e de patrocinadores que vencem sozinhas).
 *   2. Dispositivo: navegação (editorias + "Assine") guardada no navegador com validade curta; arquivos estáticos e
 *      versionados pelo cache HTTP e pelo Service Worker (somente arquivos, nunca HTML/dados editoriais).
 *   3. Nada é guardado fora das views públicas `public_*` (nenhum dado privado, sessão ou token passa por aqui).
 */
export const PUBLIC_CACHE_TAGS = {
  articles: "pub:articles",
  sections: "pub:sections",
  localities: "pub:localities",
  ads: "pub:ads",
  offer: "pub:offer",
  editions: "pub:editions",
} as const;

export type PublicCacheTag = (typeof PUBLIC_CACHE_TAGS)[keyof typeof PUBLIC_CACHE_TAGS];

/** Expiração de segurança (segundos). */
export const PUBLIC_CACHE_TTL = {
  /** Matérias, home, listagens: publicação programada (pg_cron) e janelas de destaque dependem só do relógio. */
  editorial: 60,
  /** Editorias e localidades: mudam raramente e sempre pelo sistema (aviso). */
  taxonomy: 3600,
  /** Patrocinadores e "Assine": janelas de validade podem vencer sozinhas. */
  ads: 300,
  offer: 300,
  /**
   * Jornal Online (04/12/2026): o sistema avisa ("edition") ao incluir, alterar, liberar ou retirar edições. A liberação
   * por data/hora (available_at) é conferida a cada requisição, fora do cache; a expiração cobre aviso perdido.
   */
  editions: 300,
  /** Pasta histórica do Google Drive (somente leitura, quase nunca muda). */
  editionsDrive: 3600,
} as const;

/** Eventos aceitos do sistema administrativo e as tags que cada um invalida (lista fechada). */
export const PUBLIC_CACHE_EVENTS: Record<string, readonly PublicCacheTag[]> = {
  /** Publicar, editar, despublicar, arquivar, programar, trocar fotos/capa, destaques. */
  article: [PUBLIC_CACHE_TAGS.articles],
  placement: [PUBLIC_CACHE_TAGS.articles],
  media: [PUBLIC_CACHE_TAGS.articles],
  /** Nome/slug/ativação da editoria aparece no menu, no rodapé e nos cartões das matérias. */
  section: [PUBLIC_CACHE_TAGS.sections, PUBLIC_CACHE_TAGS.articles],
  locality: [PUBLIC_CACHE_TAGS.localities, PUBLIC_CACHE_TAGS.articles],
  ads: [PUBLIC_CACHE_TAGS.ads],
  offer: [PUBLIC_CACHE_TAGS.offer],
  edition: [PUBLIC_CACHE_TAGS.editions],
};

export type PublicCacheEvent = keyof typeof PUBLIC_CACHE_EVENTS;

/** Valida a lista recebida e devolve as tags (sem repetição) ou o motivo da recusa. */
export function tagsForEvents(events: unknown): { ok: true; tags: PublicCacheTag[]; events: string[] } | { ok: false; error: string } {
  if (!Array.isArray(events) || events.length === 0 || events.length > 10) return { ok: false, error: "Lista de eventos inválida." };
  const tags = new Set<PublicCacheTag>();
  for (const event of events) {
    if (typeof event !== "string" || !Object.prototype.hasOwnProperty.call(PUBLIC_CACHE_EVENTS, event)) return { ok: false, error: "Evento não permitido." };
    for (const tag of PUBLIC_CACHE_EVENTS[event]) tags.add(tag);
  }
  return { ok: true, tags: [...tags], events: [...new Set(events as string[])] };
}
