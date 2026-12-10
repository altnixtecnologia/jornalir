/**
 * Agenda e Pauta TV por Broadcast privado (06/12/2026, migration 20261214100000) — extensão da campainha.
 *
 * Um único ponto que abre a sincronização da Agenda/Pauta para um componente:
 * - modo atual (`postgres_changes` nas tabelas que o componente já assinava) — padrão para todos;
 * - modo experimental (`broadcast`): canal PRIVADO `staff-agenda`, autorizado por RLS (mesma regra de leitura da
 *   Agenda/Pauta). O aviso só diz "algo mudou"; o componente faz o que já fazia ao receber um evento (recarregar
 *   sob o RLS, com os limites dele).
 * Volta sozinho ao modo atual, no mesmo componente e sem recarregar a página, quando:
 * - o canal é recusado 3 vezes seguidas (desligado, sem permissão, migration ausente, limite) → fica 30 min no modo atual;
 * - chega o aviso "control" desligado (desligamento emergencial no banco) → fica 6 h no modo atual.
 * Ao voltar, a assinatura antiga emite SUBSCRIBED e o componente reconcilia como já faz numa reconexão.
 *
 * Ativação (independente da campainha e da publicação do login):
 *   NEXT_PUBLIC_AGENDA_SIGNAL_MODE ausente/outro valor → todos no modo atual (é também o desligamento sem banco);
 *   `pilot` → só navegadores com localStorage["ir:agenda-signal-mode"] = "broadcast";
 *   `broadcast` → todos.
 * A opção local não dá acesso a nada: a entrada no canal é decidida pelo RLS no servidor.
 * TV pareada (dispositivo, sem login) não usa este módulo.
 */
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { ChannelHealth, fallbackActive } from "./bellSignals";

export type AgendaSignalMode = "postgres_changes" | "broadcast";
export const AGENDA_SIGNAL_TOPIC = "staff-agenda";
export const AGENDA_PILOT_STORAGE_KEY = "ir:agenda-signal-mode";
export const AGENDA_FALLBACK_STORAGE_KEY = "ir:agenda-fallback-until";
export const AGENDA_FALLBACK_AFTER_REFUSAL_MS = 30 * 60_000;
export const AGENDA_FALLBACK_AFTER_CONTROL_OFF_MS = 6 * 60 * 60_000;

/** Tabelas que a Agenda assina no modo atual (a Pauta TV usa as 7 primeiras). */
export const AGENDA_SYNC_TABLES = [
  "agenda_events", "agenda_event_assignees", "weekly_pauta_items", "pauta_week_overrides",
  "event_coverages", "event_coverage_members", "event_coverage_member_transfers", "event_coverage_transfers",
] as const;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function resolveAgendaSignalMode(env: string | undefined, localOverride: string | null, fallbackUntil: string | null, now = Date.now()): AgendaSignalMode {
  if (fallbackActive(fallbackUntil, now)) return "postgres_changes";
  if (env === "broadcast") return "broadcast";
  if (env === "pilot" && localOverride === "broadcast") return "broadcast";
  return "postgres_changes";
}

export type AgendaSignal = { type: "changed" } | { type: "control"; enabled: boolean };

/** Valida o aviso. Formato desconhecido vira "changed" (recarregar sob RLS é sempre seguro). */
export function parseAgendaSignal(event: string, payload: unknown): AgendaSignal {
  const p = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  if (event === "control" && p.v === 1 && typeof p.enabled === "boolean") return { type: "control", enabled: p.enabled };
  return { type: "changed" };
}

function browserStore(): KeyValueStore | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}
function read(store: KeyValueStore | null, key: string): string | null {
  try { return store?.getItem(key) ?? null; } catch { return null; }
}

export interface AgendaSyncOptions {
  /** Nome do canal no modo atual (o mesmo de antes, para não mudar o comportamento). */
  legacyName: string;
  legacyTables: readonly string[];
  /** Algo mudou (qualquer modo): o componente decide quando recarregar. */
  onChange: () => void;
  /** Status do canal ativo (SUBSCRIBED, CHANNEL_ERROR, TIMED_OUT, CLOSED). */
  onStatus: (status: string) => void;
  /** Para testes; no navegador vem da variável pública e do localStorage. */
  mode?: AgendaSignalMode;
  store?: KeyValueStore | null;
  now?: () => number;
}

export interface AgendaSync {
  mode(): AgendaSignalMode;
  stop(): void;
}

export function openAgendaSync(client: SupabaseClient, options: AgendaSyncOptions): AgendaSync {
  const store = options.store === undefined ? browserStore() : options.store;
  const now = options.now ?? Date.now;
  let mode: AgendaSignalMode = options.mode ?? resolveAgendaSignalMode(
    process.env.NEXT_PUBLIC_AGENDA_SIGNAL_MODE, read(store, AGENDA_PILOT_STORAGE_KEY), read(store, AGENDA_FALLBACK_STORAGE_KEY), now());
  let channel: RealtimeChannel | null = null;
  let stopped = false;
  const health = new ChannelHealth();

  function drop(): void {
    const old = channel;
    channel = null;
    if (old) void client.removeChannel(old);
  }

  function openLegacy(): void {
    mode = "postgres_changes";
    let next = client.channel(options.legacyName);
    for (const table of options.legacyTables) {
      next = next.on("postgres_changes" as never, { event: "*", schema: "public", table } as never, () => options.onChange());
    }
    channel = next.subscribe((status: string) => { if (!stopped) options.onStatus(status); });
  }

  function fallback(ms: number): void {
    try { store?.setItem(AGENDA_FALLBACK_STORAGE_KEY, String(now() + ms)); } catch { /* armazenamento bloqueado */ }
    drop();
    if (!stopped) openLegacy();
  }

  async function openBroadcast(): Promise<void> {
    // Canal privado exige o JWT atual no Realtime (o SDK renova depois).
    try { await client.realtime.setAuth(); } catch { /* a entrada falha e cai no modo atual */ }
    if (stopped || mode !== "broadcast") return;
    const mine = client
      .channel(AGENDA_SIGNAL_TOPIC, { config: { private: true } })
      .on("broadcast", { event: "*" }, (message: { event: string; payload: unknown }) => {
        if (stopped || channel !== mine) return;
        const signal = parseAgendaSignal(message.event, message.payload);
        if (signal.type === "control") {
          if (!signal.enabled) fallback(AGENDA_FALLBACK_AFTER_CONTROL_OFF_MS);
          return;
        }
        options.onChange();
      });
    channel = mine;
    mine.subscribe((status: string) => {
      if (stopped || channel !== mine) return;
      if (status === "SUBSCRIBED") health.ok();
      if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT") && health.fail()) {
        fallback(AGENDA_FALLBACK_AFTER_REFUSAL_MS);
        return;
      }
      options.onStatus(status);
    });
  }

  if (mode === "broadcast") void openBroadcast();
  else openLegacy();

  return {
    mode: () => mode,
    stop() {
      stopped = true;
      drop();
    },
  };
}
