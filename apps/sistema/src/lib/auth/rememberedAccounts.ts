/**
 * Contas lembradas neste computador (06/12/2026) — escolha de conta como no GitHub/Supabase.
 *
 * - Guarda SOMENTE e-mail, nome de exibição e a data do último uso, no `localStorage` deste navegador, e só quando o
 *   usuário deixa "Lembrar minha conta" marcado. Nunca senha, token, papel, permissões ou qualquer dado do painel.
 * - A senha fica a cargo do gerenciador do navegador (Chrome, Edge, Firefox), se o usuário quiser: o formulário usa
 *   `autocomplete="username"`/`"current-password"`. O IR Controle não guarda nem lê senhas.
 * - "Esquecer conta neste computador" remove a entrada. Sem servidor envolvido.
 */
export const REMEMBERED_ACCOUNTS_KEY = "ir-controle-contas-v1";
export const REMEMBERED_ACCOUNTS_MAX = 5;

export interface RememberedAccount {
  email: string;
  name: string;
  lastUsedAt: number;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function sanitize(value: unknown): RememberedAccount | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.email !== "string" || !EMAIL.test(item.email) || item.email.length > 254) return null;
  const name = typeof item.name === "string" ? item.name.trim().slice(0, 80) : "";
  const lastUsedAt = typeof item.lastUsedAt === "number" && Number.isFinite(item.lastUsedAt) ? item.lastUsedAt : 0;
  return { email: normalizeEmail(item.email), name, lastUsedAt };
}

/** Mais recente primeiro; entradas inválidas ou repetidas são descartadas. */
export function listRememberedAccounts(store: KeyValueStore | null | undefined): RememberedAccount[] {
  if (!store) return [];
  let raw: string | null = null;
  try { raw = store.getItem(REMEMBERED_ACCOUNTS_KEY); } catch { return []; }
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const result: RememberedAccount[] = [];
  for (const entry of parsed) {
    const account = sanitize(entry);
    if (!account || seen.has(account.email)) continue;
    seen.add(account.email);
    result.push(account);
  }
  return result.sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, REMEMBERED_ACCOUNTS_MAX);
}

function save(store: KeyValueStore, accounts: RememberedAccount[]): void {
  try {
    if (accounts.length === 0) store.removeItem(REMEMBERED_ACCOUNTS_KEY);
    else store.setItem(REMEMBERED_ACCOUNTS_KEY, JSON.stringify(accounts.slice(0, REMEMBERED_ACCOUNTS_MAX)));
  } catch { /* armazenamento bloqueado (navegação privada): lembrar é opcional */ }
}

export function rememberAccount(store: KeyValueStore | null | undefined, account: { email: string; name: string }, nowMs: number): RememberedAccount[] {
  if (!store) return [];
  const entry = sanitize({ email: account.email, name: account.name, lastUsedAt: nowMs });
  if (!entry) return listRememberedAccounts(store);
  const next = [entry, ...listRememberedAccounts(store).filter((item) => item.email !== entry.email)];
  save(store, next);
  return listRememberedAccounts(store);
}

export function forgetAccount(store: KeyValueStore | null | undefined, email: string): RememberedAccount[] {
  if (!store) return [];
  const target = normalizeEmail(email);
  const next = listRememberedAccounts(store).filter((item) => item.email !== target);
  save(store, next);
  return next;
}

export function browserStore(): KeyValueStore | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
