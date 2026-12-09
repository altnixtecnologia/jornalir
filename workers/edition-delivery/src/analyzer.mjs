// Altnix Analyzer no Worker de PDFs. DESLIGADO por padrao (sem ANALYZER_INGEST_URL/ANALYZER_INGEST_SECRET nao faz nada).
// Nunca atrasa a entrega (roda em ctx.waitUntil), nunca lanca, dedupe de 15 min por isolate, teto de 10 envios/min,
// sem retry e sem recursao (o envio ao Analyzer nao passa pelo proprio Worker). Nao envia URLs, chaves nem IDs de objetos.
const DEDUPE_MS = 900_000, DEDUPE_MAX_MS = 3_600_000, MAX_PER_MIN = 10, TIMEOUT_MS = 2_000, PAUSE_MS = 900_000;
let pausedUntil = 0;   // hub respondeu 429/503: pausa para respeitar o orcamento global
const recent = new Map();
let minuteStart = 0, minuteCount = 0;

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 503 ESPERADO: chave de entrega desligada de proposito (DELIVERY_ENABLED / ADMIN_DELIVERY_ENABLED != "true") nao e falha.
// Ja 503 de protecao/autorizacao indisponivel ou nao configurada continua registrado.
function killSwitchOff(pathname, env) {
  if (!env) return false;
  const key = pathname.startsWith("/admin/") ? env.ADMIN_DELIVERY_ENABLED : env.DELIVERY_ENABLED;
  return String(key ?? "false").toLowerCase() !== "true";
}

export function classify(status, pathname, env) {
  if (status === 503 && killSwitchOff(pathname, env)) return null;
  if (status >= 500) return { severity: "high", errorCode: "http_" + status, message: "Entrega de PDF respondeu " + status, operation: pathname.startsWith("/admin/") ? "pdf-admin" : "pdf-publico" };
  if ((status === 401 || status === 403) && pathname.startsWith("/admin/")) return { severity: "medium", errorCode: "admin_capability_rejected", message: "Capacidade administrativa recusada (segredo divergente entre IR Controle e Worker?)", operation: "pdf-admin" };
  return null;
}

export async function reportWorkerIssue(env, issue, now = Date.now()) {
  try {
    const url = env.ANALYZER_INGEST_URL, secret = env.ANALYZER_INGEST_SECRET;
    if (!url || !secret || secret.length < 32) return false;
    if (now < pausedUntil) return false;
    const seen = recent.get(issue.errorCode + issue.operation);
    if (seen && now - seen.at < seen.window) { seen.pending += 1; return false; }
    if (now - minuteStart > 60_000) { minuteStart = now; minuteCount = 0; }
    if (minuteCount >= MAX_PER_MIN) return false;
    minuteCount += 1;
    if (recent.size > 100) recent.clear();
    recent.set(issue.errorCode + issue.operation, { at: now, pending: 0, window: seen && now - seen.at < seen.window * 2 ? Math.min(seen.window * 2, DEDUPE_MAX_MS) : DEDUPE_MS });
    const body = JSON.stringify({ kind: "incident", module: "entrega-pdf", operation: issue.operation, severity: issue.severity, errorCode: issue.errorCode, message: issue.message, count: 1 + (seen?.pending ?? 0) });
    const ts = String(Math.floor(now / 1000));
    const res = await fetch(url, { method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json", "x-analyzer-system": "worker", "x-analyzer-timestamp": ts, "x-analyzer-signature": await hmacHex(secret, ts + "." + body) }, body });
    if (res.status === 429 || res.status === 503) pausedUntil = Date.now() + PAUSE_MS;
    return res.ok;
  } catch { pausedUntil = Date.now() + 60_000; return false; }
}

export function observe(request, env, ctx, response) {
  try {
    const issue = classify(response.status, new URL(request.url).pathname, env);
    if (issue) ctx?.waitUntil?.(reportWorkerIssue(env, issue));
  } catch { /* observar nunca altera a resposta */ }
  return response;
}
