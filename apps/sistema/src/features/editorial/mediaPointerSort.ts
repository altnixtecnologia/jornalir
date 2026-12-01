/**
 * Lógica pura da ordenação das imagens por arraste do card inteiro (mouse e toque).
 * A gravação da ordem continua em `reorderArticleMedia`; aqui só se decide
 * o que inicia o arraste e onde a imagem será solta.
 */

/** Controles interativos que NUNCA iniciam o arraste (a alça ⋮⋮ é exceção, tratada à parte). */
export const MEDIA_SORT_INTERACTIVE_SELECTOR =
  'button, input, textarea, select, a, label, summary, [contenteditable=""], [contenteditable="true"], [role="button"]';

export const MEDIA_SORT_MOUSE_THRESHOLD_PX = 5;
export const MEDIA_SORT_TOUCH_HOLD_MS = 280;
export const MEDIA_SORT_TOUCH_CANCEL_PX = 9;

interface ClosestLike { closest(selector: string): unknown }

/** True quando o alvo do clique está dentro de botão, campo ou outro controle. A alça de arraste é aceita. */
export function isSortBlockedTarget(target: ClosestLike | null | undefined): boolean {
  if (!target || typeof target.closest !== "function") return false;
  if (target.closest(".article-media-drag-handle")) return false;
  return Boolean(target.closest(MEDIA_SORT_INTERACTIVE_SELECTOR));
}

/**
 * Elemento usado para decidir se o arraste pode começar. No toque, o navegador ajusta o alvo do evento para o
 * controle clicável mais próximo do dedo; por isso vale o elemento sob o CENTRO do toque (quando existir).
 */
export function sortStartElement<T>(isTouch: boolean, eventTarget: T, elementAtPoint: T | null): T {
  return isTouch && elementAtPoint ? elementAtPoint : eventTarget;
}

interface ContainsLike { contains(other: unknown): boolean }

/**
 * Depois de soltar uma imagem, o navegador pode gerar um clique residual (ex.: na estrela onde o dedo começou). Só esse
 * clique — DENTRO da lista de imagens — é descartado. Cliques em qualquer outra área (Voltar, cabeçalho, confirmações)
 * seguem normalmente. Causa comprovada em 01/12/2026: quando o navegador não gera o clique residual (lista reordenada
 * sob o ponteiro, toque com movimento), o descarte global engolia o próximo clique do usuário, inclusive o do Voltar.
 */
export function isResidualSortClick(target: unknown, list: ContainsLike | null | undefined): boolean {
  return Boolean(list && target && list.contains(target));
}

export function sortPlacement(clientY: number, rect: { top: number; height: number }): "before" | "after" {
  return clientY > rect.top + rect.height / 2 ? "after" : "before";
}

/** Deslocamento de rolagem automática quando o ponteiro chega perto da borda da janela. */
export function sortAutoScrollDelta(clientY: number, viewportHeight: number, edge = 70, step = 16): number {
  if (clientY < edge) return -step;
  if (clientY > viewportHeight - edge) return step;
  return 0;
}

/** Posição de destino sem efeito (soltar sobre si mesmo ou na posição em que já está). */
export function isNoopSort(orderedIds: string[], draggedId: string, targetId: string, placement: "before" | "after"): boolean {
  if (draggedId === targetId) return true;
  const from = orderedIds.indexOf(draggedId);
  const to = orderedIds.indexOf(targetId);
  if (from === -1 || to === -1) return true;
  return placement === "before" ? from === to - 1 : from === to + 1;
}
