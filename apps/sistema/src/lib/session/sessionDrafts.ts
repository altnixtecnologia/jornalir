/**
 * Rascunho de recuperação no encerramento da sessão (06/12/2026) — só para o editor de matérias.
 *
 * Quando a sessão termina (inatividade de 15 min ou "Sair") com alterações não salvas, o editor guarda os campos
 * EDITORIAIS da matéria no `sessionStorage` DESTA aba, antes do `signOut`. Ao entrar de novo, a mesma aba volta à
 * matéria (retorno `next`) e oferece "Recuperar" ou "Descartar". Nada é enviado ao servidor sem o usuário salvar.
 *
 * Segurança e escopo:
 * - `sessionStorage`: some ao fechar a aba; não é compartilhado com outras abas nem fica no computador.
 * - Chave por usuário + matéria; ao ler, rascunhos de OUTRO usuário nesta aba são apagados e nunca oferecidos.
 * - Validade de 12 h; tamanho máximo de 1,5 MB (texto do corpo); acima disso não guarda.
 * - Somente conteúdo editorial (título, linha fina, corpo, seção, localidade, agenda, mídia vinculada). Nenhum dado
 *   financeiro, de cliente, credencial ou token. O mecanismo não é genérico de propósito: cada formulário que quiser
 *   usá-lo precisa ser revisado.
 * - Não atrasa o encerramento: gravação síncrona e local, feita no evento de encerramento.
 */
export const SESSION_DRAFT_PREFIX = "ir-rascunho-v1:";
export const SESSION_DRAFT_TTL_MS = 12 * 60 * 60_000;
export const SESSION_DRAFT_MAX_CHARS = 1_500_000;
/** Evento disparado (síncrono) pelo encerramento da sessão, antes do signOut e da navegação. */
export const SESSION_ENDING_EVENT = "ir:sessao-encerrando";

export interface DraftStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export interface StoredDraft<T> {
  v: 1;
  u: string;
  scope: string;
  savedAt: number;
  /** `updatedAt` da matéria quando o rascunho foi guardado: se mudou depois, alguém salvou outra versão. */
  base: string | null;
  data: T;
}

export function draftKey(userId: string, scope: string): string {
  return SESSION_DRAFT_PREFIX + userId + ":" + scope;
}

export function saveSessionDraft<T>(store: DraftStore | null, userId: string, scope: string, data: T, base: string | null, nowMs: number): boolean {
  if (!store || !userId || !scope) return false;
  const value: StoredDraft<T> = { v: 1, u: userId, scope, savedAt: nowMs, base, data };
  let raw: string;
  try { raw = JSON.stringify(value); } catch { return false; }
  if (raw.length > SESSION_DRAFT_MAX_CHARS) return false;
  try { store.setItem(draftKey(userId, scope), raw); return true; } catch { return false; }
}

/** Apaga rascunhos de outros usuários e vencidos nesta aba. */
export function purgeForeignDrafts(store: DraftStore | null, userId: string, nowMs: number): void {
  if (!store) return;
  const remove: string[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (!key || !key.startsWith(SESSION_DRAFT_PREFIX)) continue;
      if (!key.startsWith(SESSION_DRAFT_PREFIX + userId + ":")) { remove.push(key); continue; }
      const parsed = parse(store.getItem(key));
      if (!parsed || nowMs - parsed.savedAt > SESSION_DRAFT_TTL_MS) remove.push(key);
    }
    for (const key of remove) store.removeItem(key);
  } catch { /* armazenamento indisponível */ }
}

function parse(raw: string | null): StoredDraft<unknown> | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredDraft<unknown>>;
    if (value?.v !== 1 || typeof value.u !== "string" || typeof value.scope !== "string" || typeof value.savedAt !== "number") return null;
    return value as StoredDraft<unknown>;
  } catch {
    return null;
  }
}

/** Rascunho válido deste usuário para esta matéria (ou null). Não apaga: quem decide é o usuário. */
export function readSessionDraft<T>(store: DraftStore | null, userId: string, scope: string, nowMs: number): StoredDraft<T> | null {
  if (!store || !userId) return null;
  purgeForeignDrafts(store, userId, nowMs);
  let raw: string | null = null;
  try { raw = store.getItem(draftKey(userId, scope)); } catch { return null; }
  const parsed = parse(raw);
  if (!parsed || parsed.u !== userId || parsed.scope !== scope) return null;
  if (nowMs - parsed.savedAt > SESSION_DRAFT_TTL_MS || nowMs < parsed.savedAt - 60_000) return null;
  return parsed as StoredDraft<T>;
}

export function clearSessionDraft(store: DraftStore | null, userId: string, scope: string): void {
  try { store?.removeItem(draftKey(userId, scope)); } catch { /* idem */ }
}

export function browserSessionStore(): DraftStore | null {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}
