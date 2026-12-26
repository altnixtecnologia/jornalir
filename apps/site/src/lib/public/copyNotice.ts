/** Aviso de cópia (26/12/2026): lógica pura, testável sem navegador. */
export const COPY_NOTICE_STORAGE_KEY = "ir:copy-notice-ack";
/** Depois de confirmar, não pergunta de novo por este tempo (mesmo navegador). */
export const COPY_NOTICE_SNOOZE_MS = 6 * 60 * 60 * 1000;

/** O aviso só vale para trechos copiados de dentro da matéria, nunca de menu, rodapé ou campos de busca. */
export function isInsideCopyScope(node: Node | null, selector = "[data-copy-notice]"): boolean {
  let current: Node | null = node;
  while (current) {
    if (current.nodeType === 1 && (current as Element).matches?.(selector)) return true;
    current = current.parentNode;
  }
  return false;
}

export function shouldShowCopyNotice(lastAckMs: number | null, nowMs: number, snoozeMs = COPY_NOTICE_SNOOZE_MS): boolean {
  if (lastAckMs === null || !Number.isFinite(lastAckMs)) return true;
  return nowMs - lastAckMs >= snoozeMs || lastAckMs > nowMs;
}
