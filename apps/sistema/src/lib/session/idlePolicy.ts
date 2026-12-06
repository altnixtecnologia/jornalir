/**
 * Encerramento por inatividade do IR Controle (06/12/2026) — regras puras, testáveis sem navegador.
 *
 * - Limite: 15 min sem interação HUMANA, compartilhado por todas as abas da mesma sessão no navegador.
 * - Só conta como atividade: tecla, clique/toque, roda do mouse e movimento do ponteiro. Consultas automáticas,
 *   notificações, Realtime, renovação de token e sincronizações NÃO contam (nunca chamam `markActivity`).
 * - O instante da última atividade fica no `localStorage` (uma chave, gravada no máximo a cada 15 s por aba, com
 *   gravação final ao fim da rajada), para valer entre abas, após suspensão do computador e com o app em segundo
 *   plano: a decisão sempre usa o relógio (`Date.now()`), nunca a contagem de um temporizador.
 * - Nenhuma consulta ao servidor, polling ou heartbeat.
 */
export const IDLE_LIMIT_MS = 15 * 60_000;
export const IDLE_WARNING_MS = 60_000;
export const ACTIVITY_WRITE_THROTTLE_MS = 15_000;
export const ACTIVITY_STORAGE_KEY = "ir-controle-atividade-v1";
export const SESSION_CHANNEL_NAME = "ir-controle-sessao-v1";

export type IdlePhase = "active" | "warning" | "expired";

export interface IdleDecision {
  phase: IdlePhase;
  /** Milissegundos até a próxima mudança de fase (aviso ou encerramento). 0 quando já expirou. */
  nextCheckInMs: number;
  /** Milissegundos restantes até o encerramento. */
  remainingMs: number;
}

/** Fase atual a partir da última atividade conhecida (de qualquer aba). Relógio para trás conta como atividade agora. */
export function idleDecision(nowMs: number, lastActivityMs: number, limitMs = IDLE_LIMIT_MS, warningMs = IDLE_WARNING_MS): IdleDecision {
  const elapsed = Math.max(0, nowMs - lastActivityMs);
  const remainingMs = Math.max(0, limitMs - elapsed);
  if (remainingMs === 0) return { phase: "expired", nextCheckInMs: 0, remainingMs: 0 };
  if (remainingMs <= warningMs) return { phase: "warning", nextCheckInMs: remainingMs, remainingMs };
  return { phase: "active", nextCheckInMs: remainingMs - warningMs, remainingMs };
}

export interface StoredActivity {
  /** Usuário da sessão (o valor de outro usuário nunca vale para este). */
  u: string;
  /** Instante da última atividade humana (ms). */
  t: number;
}

export function parseStoredActivity(raw: string | null | undefined, userId: string): number | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredActivity>;
    if (value?.u !== userId || typeof value.t !== "number" || !Number.isFinite(value.t)) return null;
    return value.t;
  } catch {
    return null;
  }
}

export function serializeStoredActivity(userId: string, at: number): string {
  return JSON.stringify({ u: userId, t: Math.floor(at) } satisfies StoredActivity);
}

/** A atividade mais recente entre a memória desta aba e o valor compartilhado. */
export function latestActivity(local: number, stored: number | null): number {
  return stored !== null && stored > local ? stored : local;
}

/** Mensagens entre abas (BroadcastChannel). Nunca carregam token, e-mail ou dado da tela. */
export type SessionMessage =
  | { t: "ending"; reason: SessionEndReason; u: string }
  | { t: "ended"; reason: SessionEndReason; u: string }
  | { t: "continue"; u: string; at: number };

export type SessionEndReason = "inatividade" | "saida";

export function isSessionMessage(value: unknown): value is SessionMessage {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  if (typeof m.u !== "string") return false;
  if (m.t === "continue") return typeof m.at === "number";
  return (m.t === "ending" || m.t === "ended") && (m.reason === "inatividade" || m.reason === "saida");
}

/** "14:59" → texto do aviso. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s} s`;
}
