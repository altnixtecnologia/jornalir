// Altnix Analyzer - cliente de envio para IR Controle, Portal e Platform (mesmo arquivo nos tres projetos).
// DESLIGADO por padrao: sem ANALYZER_INGEST_URL / ANALYZER_SYSTEM / ANALYZER_INGEST_SECRET nada e enviado e nada e consultado.
// Garantias: nunca lanca; timeout curto; sem retry (descarta); dedupe local somando ocorrencias; teto por minuto;
// sem recursao; saneamento de segredos/dados pessoais ANTES de sair do projeto; assinatura HMAC com timestamp.
import { createHmac } from "crypto";

type Severity = "info" | "low" | "medium" | "high";
export type RemoteIncident = { module: string; operation: string; severity: Severity; errorCode?: string; message?: unknown; context?: Record<string, unknown> };

const TIMEOUT_MS = 2_000, DEDUPE_MS = 900_000, DEDUPE_MAX_MS = 3_600_000, MAX_PER_MIN = 30, OK_THROTTLE_MS = 6 * 3_600_000, PAUSE_MS = 900_000, MAX_TRACKED = 300;
let sending = false, minuteStart = 0, minuteCount = 0, pausedUntil = 0;   // pausedUntil: hub respondeu 429/503 (orcamento global ou indisponivel)
const recent = new Map<string, { at: number; pending: number; window: number }>();
const routineLast = new Map<string, { at: number; ok: boolean }>();

export function redact(input: unknown, max = 300): string {
  let t = typeof input === "string" ? input : input instanceof Error ? input.message : String(input ?? "");
  t = t.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, "Bearer [redigido]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[jwt]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{30,}\b/g, "[token-telegram]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[segredo?]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[cpf]").replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "[cnpj]")
    .replace(/(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}-?\d{4}\b/g, "[telefone]")
    .replace(/(https?:\/\/[^\s?#]+)\?[^\s]*/g, "$1")
    .replace(/(password|senha|token|secret|apikey|api_key|authorization)\s*[=:]\s*\S+/gi, "$1=[redigido]");
  return t.slice(0, max);
}
const label = (v: unknown, fb: string) => { const t = typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9_.:\/-]+/g, "-").slice(0, 80) : ""; return t || fb; };
const ALLOWED = new Set(["route", "method", "status", "http_status", "job", "provider", "attempt", "duration_ms", "deployment", "region"]);
function ctx(input: unknown) { const o: Record<string, string | number | boolean> = {}; if (input && typeof input === "object") for (const [k, v] of Object.entries(input)) { if (!ALLOWED.has(k)) continue; if (typeof v === "number" || typeof v === "boolean") o[k] = v; else if (typeof v === "string") o[k] = redact(v, 120); } return o; }

async function post(payload: Record<string, unknown>): Promise<boolean> {
  const url = process.env.ANALYZER_INGEST_URL, system = process.env.ANALYZER_SYSTEM, secret = process.env.ANALYZER_INGEST_SECRET;
  if (!url || !system || !secret || secret.length < 32) return false;
  const now = Date.now();
  if (now < pausedUntil) return false;
  if (now - minuteStart > 60_000) { minuteStart = now; minuteCount = 0; }
  if (minuteCount >= MAX_PER_MIN) return false;
  minuteCount += 1;
  const body = JSON.stringify(payload); const ts = String(Math.floor(now / 1000));
  const signature = createHmac("sha256", secret).update(ts + "." + body).digest("hex");
  try {
    const r = await fetch(url, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json", "x-analyzer-system": system, "x-analyzer-timestamp": ts, "x-analyzer-signature": signature }, body });
    if (r.status === 429 || r.status === 503) pausedUntil = Date.now() + PAUSE_MS;   // respeita o orcamento global do hub
    return r.ok;
  } catch { pausedUntil = Date.now() + 60_000; return false; }
}

export async function reportRemote(incident: RemoteIncident): Promise<void> {
  try {
    if (sending || !process.env.ANALYZER_INGEST_URL) return;
    const now = Date.now();
    const key = [label(incident.module, "geral"), label(incident.operation, "geral"), label(incident.errorCode, ""), incident.errorCode ? "" : redact(incident.message, 120).replace(/\d+/g, "<n>")].join("|");
    const seen = recent.get(key);
    if (seen && now - seen.at < seen.window) { seen.pending += 1; return; }
    if (recent.size >= MAX_TRACKED) recent.clear();
    const window = seen && now - seen.at < seen.window * 2 ? Math.min(seen.window * 2, DEDUPE_MAX_MS) : DEDUPE_MS;
    recent.set(key, { at: now, pending: 0, window });
    sending = true;
    await post({ kind: "incident", module: label(incident.module, "geral"), operation: label(incident.operation, "geral"), severity: incident.severity,
      errorCode: incident.errorCode ? label(incident.errorCode, "") : undefined, message: redact(incident.message ?? incident.errorCode ?? "erro"), context: ctx(incident.context), count: 1 + (seen?.pending ?? 0) });
  } catch { /* nunca propaga */ } finally { sending = false; }
}

export async function reportRemoteRoutine(routine: string, ok: boolean, code?: string, okEveryMs = OK_THROTTLE_MS): Promise<void> {
  try {
    if (!process.env.ANALYZER_INGEST_URL) return;
    const now = Date.now(); const last = routineLast.get(routine);
    if (ok && last?.ok && now - last.at < okEveryMs) return;
    if (!ok && last && !last.ok && now - last.at < DEDUPE_MAX_MS) return;
    routineLast.set(routine, { at: now, ok });
    await post({ kind: "routine", routine: label(routine, "rotina"), ok, code: code ? redact(code, 60) : undefined });
  } catch { /* nunca propaga */ }
}

export async function reportRemoteUsage(metric: string, value: number, limit?: number): Promise<void> {
  try { if (process.env.ANALYZER_INGEST_URL) await post({ kind: "usage", metric, value, ...(limit ? { limit } : {}) }); } catch { /* nunca propaga */ }
}

// 503 ESPERADO: funcionalidade intencionalmente desativada/nao autorizada (ex.: ponte financeira desligada).
// Nao e falha: nao gera incidente nem conta como rotina com erro. 503 de indisponibilidade real ("temporariamente
// indisponivel", erro de consulta) continua registrado. Le o corpo so em respostas 503 (clone; resposta intacta).
const EXPECTED_DISABLED = /n[aã]o ativad|desativad|n[aã]o autorizad|_disabled\b/i;
async function isExpectedDisabled(response: Response): Promise<boolean> {
  try {
    if (response.status !== 503) return false;
    const body = await response.clone().json().catch(() => null) as { error?: unknown; code?: unknown } | null;
    return EXPECTED_DISABLED.test(String(body?.error ?? "") + " " + String(body?.code ?? ""));
  } catch { return false; }
}

export type RemoteWrapOptions = { module: string; operation: string; routine?: string; okEveryMs?: number; authBearer?: boolean; reportAnyAuth?: boolean };
// Observa a resposta sem altera-la: 5xx/excecao => incidente; 401 com Bearer => credencial divergente; 2xx => rotina ok.
export function withRemoteAnalyzer<A extends unknown[], R extends Response>(opts: RemoteWrapOptions, handler: (request: any, ...rest: A) => Promise<R>): (request: any, ...rest: A) => Promise<R> {
  return async (request: any, ...rest: A) => {
    let response: R;
    try { response = await handler(request, ...rest); }
    catch (error) {
      await reportRemote({ module: opts.module, operation: opts.operation, severity: "high", errorCode: "unhandled_exception", message: error });
      if (opts.routine) await reportRemoteRoutine(opts.routine, false, "exception");
      throw error;
    }
    try {
      const s = response.status;
      if (s === 503 && await isExpectedDisabled(response)) { /* desativado de proposito: nao e falha */ }
      else if (s >= 500) { await reportRemote({ module: opts.module, operation: opts.operation, severity: "high", errorCode: "http_" + s, message: "Resposta " + s, context: { http_status: s } }); if (opts.routine) await reportRemoteRoutine(opts.routine, false, "http_" + s); }
      else if (s === 401 && opts.authBearer && request?.headers?.get?.("authorization")) { await reportRemote({ module: opts.module, operation: opts.operation, severity: "high", errorCode: "auth_bearer_rejected", message: "Credencial Bearer recusada (segredo divergente entre chamador e Vercel)", context: { http_status: 401 } }); if (opts.routine) await reportRemoteRoutine(opts.routine, false, "http_401"); }
      else if (s === 401 && opts.reportAnyAuth) await reportRemote({ module: opts.module, operation: opts.operation, severity: "medium", errorCode: "auth_rejected", message: "Autenticacao recusada", context: { http_status: 401 } });
      else if (s < 400 && opts.routine) await reportRemoteRoutine(opts.routine, true, undefined, opts.okEveryMs);
    } catch { /* observar nunca altera a resposta */ }
    return response;
  };
}
