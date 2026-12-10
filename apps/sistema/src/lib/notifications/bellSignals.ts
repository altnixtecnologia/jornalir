/**
 * Campainha experimental (04/12/2026) — lógica pura dos avisos privados do sininho (sem React, sem rede).
 *
 * Os avisos chegam por Broadcast privado do banco (migration 20261212100000) e só dizem O QUE mudou (ids e
 * transição); nunca trazem conteúdo. Este módulo:
 * - valida o formato (cliente nunca confia no payload);
 * - descarta duplicados (mesmo aviso por reconexão ou por dois caminhos) e transições antigas da mesma linha;
 * - mantém os conjuntos exatos de não lidos/não atendidos quando a contagem completa trouxe os ids (até
 *   BELL_EXACT_LIMIT), o que torna repetição e corrida com a recontagem inofensivas; acima disso, usa contagem com
 *   deltas e o contador nunca fica negativo;
 * - pede recontagem quando o aviso é "recount" (lote grande) ou inválido.
 * A contagem completa de segurança (5 min) continua corrigindo qualquer divergência.
 */

export type BellSignalMode = "postgres_changes" | "broadcast";
export const BELL_EXACT_LIMIT = 500;
export const BELL_RECENT_IDS = 200;
export const BELL_CHANNEL_MAX_FAILURES = 3;
export const BELL_COALESCE_MS = 1_000;
export const BELL_TOAST_FETCH_MAX = 3;

export const BELL_PILOT_STORAGE_KEY = "ir:bell-signal-mode";
/** Até quando este navegador fica no modo D1/D2 depois de uma recusa/desligamento (ms desde epoch). */
export const BELL_FALLBACK_STORAGE_KEY = "ir:bell-fallback-until";
export const BELL_FALLBACK_AFTER_REFUSAL_MS = 30 * 60_000;
export const BELL_FALLBACK_AFTER_CONTROL_OFF_MS = 6 * 60 * 60_000;
/** Recontagem disparada por aviso/reconexão: espalhada em 1–4 s para N navegadores não consultarem no mesmo instante. */
export const BELL_RECOUNT_JITTER_MS = 3_000;

export function fallbackActive(rawUntil: string | null, now = Date.now()): boolean {
  const until = Number(rawUntil);
  return Number.isFinite(until) && until > now;
}

/**
 * Modo do sininho (NEXT_PUBLIC_BELL_SIGNAL_MODE):
 * - ausente/qualquer outro valor → funcionamento atual (D1/D2) para todos — é o desligamento emergencial e ignora
 *   qualquer opção local;
 * - `pilot` → só navegadores com `localStorage["ir:bell-signal-mode"] = "broadcast"` usam a campainha (piloto);
 * - `broadcast` → todos usam a campainha.
 * A opção local não dá acesso a nada: canais e dados continuam autorizados pelo RLS no servidor.
 */
export function resolveBellSignalMode(env: string | undefined, localOverride?: string | null): BellSignalMode {
  if (env === "broadcast") return "broadcast";
  if (env === "pilot" && localOverride === "broadcast") return "broadcast";
  return "postgres_changes";
}

export function bellTopics(userId: string): { shared: string; personal: string } {
  return { shared: "staff-bell", personal: `staff-user:${userId}` };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type DeltaKind = "n+" | "n-" | "r+" | "r-";
export interface DeltaChange { k: DeltaKind; rid: string }
export type ParsedSignal =
  | { type: "delta"; id: string; at: number; changes: DeltaChange[] }
  | { type: "recount"; id: string; scope: "notifications" | "requests" | "all" }
  | { type: "invites"; id: string; events: string[]; more: boolean }
  | { type: "control"; id: string; enabled: boolean }
  | { type: "invalid" };

/** Valida o payload do Broadcast. Qualquer coisa fora do contrato v1 vira "invalid" (o chamador reconta). */
export function parseBellSignal(event: string, payload: unknown): ParsedSignal {
  if (!payload || typeof payload !== "object") return { type: "invalid" };
  const p = payload as Record<string, unknown>;
  if (p.v !== 1 || typeof p.id !== "string" || !p.id) return { type: "invalid" };
  if (event === "delta") {
    if (!Array.isArray(p.changes) || p.changes.length === 0 || p.changes.length > 50 || typeof p.at !== "number") return { type: "invalid" };
    const changes: DeltaChange[] = [];
    for (const c of p.changes as unknown[]) {
      const item = c as Record<string, unknown> | null;
      if (!item || !["n+", "n-", "r+", "r-"].includes(item.k as string) || typeof item.rid !== "string" || !UUID.test(item.rid)) return { type: "invalid" };
      changes.push({ k: item.k as DeltaKind, rid: item.rid });
    }
    return { type: "delta", id: p.id, at: p.at, changes };
  }
  if (event === "recount") {
    const scope = p.scope === "notifications" || p.scope === "requests" ? p.scope : "all";
    return { type: "recount", id: p.id, scope };
  }
  if (event === "invites") {
    const events = Array.isArray(p.events) ? (p.events as unknown[]).filter((e): e is string => typeof e === "string" && UUID.test(e)).slice(0, 50) : [];
    return { type: "invites", id: p.id, events, more: p.more === true };
  }
  if (event === "control" && typeof p.enabled === "boolean") return { type: "control", id: p.id, enabled: p.enabled };
  return { type: "invalid" };
}

/** Últimos N ids vistos (FIFO). */
export class RecentIds {
  private readonly order: string[] = [];
  private readonly set = new Set<string>();
  constructor(private readonly max = BELL_RECENT_IDS) {}
  /** true se é novo (e registra); false se repetido. */
  remember(id: string): boolean {
    if (this.set.has(id)) return false;
    this.set.add(id);
    this.order.push(id);
    while (this.order.length > this.max) this.set.delete(this.order.shift()!);
    return true;
  }
}

/** Contador de uma categoria (avisos ou solicitações). */
class Bucket {
  private exact: Set<string> | null = null;
  private approx = 0;
  /** horário (relógio do banco) da última transição aplicada por linha — descarta transição antiga fora de ordem. */
  private readonly lastAt = new Map<string, { at: number; on: boolean }>();

  reset(count: number, ids: string[] | null): void {
    this.lastAt.clear();
    if (ids && count <= BELL_EXACT_LIMIT && ids.length === count) { this.exact = new Set(ids); this.approx = 0; }
    else { this.exact = null; this.approx = Math.max(0, count); }
  }
  /** Aplica a transição; devolve true se o estado da linha realmente mudou. */
  apply(rid: string, on: boolean, at: number): boolean {
    const prev = this.lastAt.get(rid);
    if (prev && prev.at > at) return false; // transição mais antiga que a já aplicada
    if (this.lastAt.size > 2_000) this.lastAt.clear();
    this.lastAt.set(rid, { at, on });
    if (this.exact) {
      const had = this.exact.has(rid);
      if (on) this.exact.add(rid); else this.exact.delete(rid);
      return had !== on;
    }
    if (prev && prev.on === on) return false; // mesma transição repetida
    const before = this.approx;
    this.approx = Math.max(0, this.approx + (on ? 1 : -1));
    return this.approx !== before || on;
  }
  get count(): number { return this.exact ? this.exact.size : this.approx; }
  get isExact(): boolean { return this.exact !== null; }
}

export interface ApplyResult {
  changed: boolean;
  duplicate: boolean;
  recount: "notifications" | "requests" | "all" | null;
  invites: boolean;
  /** desligamento emergencial recebido: voltar ao modo D1/D2. */
  disable: boolean;
  /** avisos administrativos novos (para o aviso visual; o conteúdo é lido sob RLS). */
  newNotificationIds: string[];
}

export class BellSignalState {
  readonly notifications = new Bucket();
  readonly requests = new Bucket();
  own = 0;
  private readonly seen = new RecentIds();

  total(): number { return this.notifications.count + this.requests.count + this.own; }

  /** `replay`: reaplicação após uma recontagem (o aviso já foi registrado como visto). */
  apply(signal: ParsedSignal, options: { replay?: boolean } = {}): ApplyResult {
    const base: ApplyResult = { changed: false, duplicate: false, recount: null, invites: false, disable: false, newNotificationIds: [] };
    if (signal.type === "invalid") return { ...base, recount: "all" };
    if (!options.replay && !this.seen.remember(signal.id)) return { ...base, duplicate: true };
    if (signal.type === "recount") return { ...base, recount: signal.scope };
    if (signal.type === "invites") return { ...base, invites: true };
    if (signal.type === "control") return { ...base, disable: !signal.enabled };
    const before = this.total();
    for (const c of signal.changes) {
      const bucket = c.k[0] === "n" ? this.notifications : this.requests;
      const changed = bucket.apply(c.rid, c.k[1] === "+", signal.at);
      if (changed && c.k === "n+" && !options.replay) base.newNotificationIds.push(c.rid);
    }
    return { ...base, changed: this.total() !== before };
  }
}

/** Saúde do canal: após N falhas seguidas, desiste até a próxima oportunidade (volta à consulta de 30 s). */
export class ChannelHealth {
  private failures = 0;
  constructor(private readonly max = BELL_CHANNEL_MAX_FAILURES) {}
  ok(): void { this.failures = 0; }
  /** true = desistir agora. */
  fail(): boolean { this.failures += 1; return this.failures >= this.max; }
  reset(): void { this.failures = 0; }
}

/** Agrupa chamadas próximas em uma só (ex.: vários avisos de convite em 1 s → 1 recontagem). */
export function createCoalescer(fn: () => void, ms = BELL_COALESCE_MS, jitterMs = 0, random: () => number = Math.random): { schedule(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    schedule() { if (timer) return; timer = setTimeout(() => { timer = undefined; fn(); }, ms + Math.floor(random() * jitterMs)); },
    cancel() { if (timer) clearTimeout(timer); timer = undefined; },
  };
}
