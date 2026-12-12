import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeMessageId } from "../email/brevo";

/**
 * Recebimento dos eventos do BREVO (confirmacao de entrega da NFS-e). Substitui, para NOVOS envios, o
 * handler do Resend (preservado so como historico). Responsabilidade UNICA: atualizar tentativas de e-mail
 * JA existentes de nfse_delivery_attempts com provider='brevo', localizadas pelo message-id devolvido no
 * envio. Nunca envia e-mail, nunca emite/consulta nota. Eventos de outros sistemas (SMTP do Supabase Auth,
 * campanhas, outros fluxos) nao casam com nenhum message-id e sao reconhecidos sem alterar nada.
 * Autenticacao: Authorization: Bearer <BREVO_WEBHOOK_SECRET> (comparacao em tempo constante); o segredo nunca
 * vai em query string. Idempotencia duravel: UPDATE condicional atomico pelo estado atual (maquina so avanca).
 */
export type BrevoWebhookStatus = "delivered" | "bounced" | "failed";
type Rule = {
  status: BrevoWebhookStatus; allowedFrom: string[]; summary: string;
  field: "delivered_at" | "failed_at" | "complained_at"; once?: boolean;
};
const DELIVERED: Rule = { status: "delivered", allowedFrom: ["accepted"], summary: "Entrega confirmada pelo provedor.", field: "delivered_at" };
const BOUNCED: Rule = { status: "bounced", allowedFrom: ["accepted", "delivered"], summary: "Provedor informou devolução, bloqueio ou endereço inválido.", field: "failed_at" };
const FAILED: Rule = { status: "failed", allowedFrom: ["accepted"], summary: "Provedor informou falha no envio da mensagem.", field: "failed_at" };
const COMPLAINED: Rule = { status: "bounced", allowedFrom: ["accepted", "delivered", "failed", "bounced"], summary: "Destinatário marcou a mensagem como spam (reclamação).", field: "complained_at", once: true };

/** Aceita os nomes do payload recebido (hard_bounce) e os do cadastro do webhook (hardBounce). */
const RULES: Record<string, Rule> = {
  delivered: DELIVERED,
  hardbounce: BOUNCED, blocked: BOUNCED, invalid: BOUNCED, invalidemail: BOUNCED,
  error: FAILED,
  spam: COMPLAINED, complaint: COMPLAINED,
};
// request/sent, deferred, softbounce (temporario), opened, click, unsubscribed etc.: reconhecidos sem agir.

const MAX_BODY = 100_000;
const MAX_EVENTS = 50;
const IN_FLIGHT_WINDOW_MS = 10 * 60 * 1000;

export interface BrevoWebhookInput {
  rawBody: string;
  authorization: string | null;
  secret: string | undefined;
  /** Só é chamado DEPOIS da autenticação. */
  getAdmin: () => SupabaseClient;
  nowMs?: number;
}
export interface BrevoWebhookResult { status: number; body: Record<string, unknown> }

export function bearerMatches(header: string | null, secret: string): boolean {
  const m = /^Bearer ([^\s]+)$/.exec(header ?? "");
  if (!m || !secret) return false;
  const a = createHash("sha256").update(m[1]).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}
export function brevoEventKey(event: unknown): string {
  return typeof event === "string" ? event.toLowerCase().replace(/[^a-z]/g, "") : "";
}
function eventTimeIso(p: Record<string, unknown>, nowMs: number): string {
  const sec = typeof p.ts_event === "number" ? p.ts_event * 1000 : typeof p.ts === "number" ? p.ts * 1000 : null;
  const ms = sec ?? (typeof p.ts_epoch === "number" ? p.ts_epoch : null);
  if (ms !== null && Number.isFinite(ms) && ms <= nowMs + 300_000 && ms > Date.UTC(2020, 0, 1)) return new Date(ms).toISOString();
  return new Date(nowMs).toISOString();
}
function isMissingRelation(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message ?? "");
}

async function applyEvent(p: Record<string, unknown>, rule: Rule, admin: SupabaseClient, nowMs: number): Promise<{ status: number; updated: number; error?: string }> {
  const messageId = normalizeMessageId(p["message-id"] ?? p.messageId);
  if (!messageId || messageId.length > 300) return { status: 200, updated: 0 };
  const update: Record<string, unknown> = { status: rule.status, response_summary: rule.summary, updated_at: new Date(nowMs).toISOString() };
  update[rule.field] = eventTimeIso(p, nowMs);
  let query = admin.from("nfse_delivery_attempts").update(update)
    .eq("channel", "email").eq("provider", "brevo").eq("provider_message_id", messageId)
    .in("status", rule.allowedFrom);
  if (rule.once) query = query.is(rule.field, null);
  const { data, error } = await query.select("id");
  if (error) {
    if (isMissingRelation(error)) return { status: 503, updated: 0, error: "Histórico de entrega ainda não disponível." };
    return { status: 500, updated: 0, error: "Falha ao registrar evento." };
  }
  if ((data ?? []).length > 0) return { status: 200, updated: data!.length };

  // 0 linhas: (a) repetido/fora de ordem (tentativa existe em estado igual/mais avancado) -> 200 sem alterar;
  // (b) chegou ANTES de o worker gravar o message-id -> 503 para o Brevo repetir (so se o destinatario coincide
  // com uma tentativa 'processing' recente); (c) message-id de outro sistema -> 200 sem alterar.
  const known = await admin.from("nfse_delivery_attempts").select("id")
    .eq("provider", "brevo").eq("provider_message_id", messageId).limit(1);
  if (known.error) return { status: 500, updated: 0, error: "Falha ao registrar evento." };
  if ((known.data ?? []).length > 0) return { status: 200, updated: 0 };
  const recipient = typeof p.email === "string" && p.email.length <= 320 ? p.email : null;
  if (!recipient) return { status: 200, updated: 0 };
  const since = new Date(nowMs - IN_FLIGHT_WINDOW_MS).toISOString();
  const inFlight = await admin.from("nfse_delivery_attempts").select("id")
    .eq("channel", "email").eq("status", "processing")
    .eq("recipient_snapshot", recipient).gte("processing_at", since).limit(1);
  if (inFlight.error) return { status: 500, updated: 0, error: "Falha ao registrar evento." };
  if ((inFlight.data ?? []).length > 0) return { status: 503, updated: 0, error: "Envio em registro; tente novamente." };
  return { status: 200, updated: 0 };
}

export async function handleBrevoWebhook(input: BrevoWebhookInput): Promise<BrevoWebhookResult> {
  if (!input.secret) return { status: 503, body: { error: "Recebimento não configurado." } };
  if (!bearerMatches(input.authorization, input.secret)) return { status: 401, body: { error: "Não autorizado." } };
  if (input.rawBody.length > MAX_BODY) return { status: 413, body: { error: "Corpo excede o limite." } };
  let parsed: unknown;
  try { parsed = JSON.parse(input.rawBody); } catch { return { status: 400, body: { error: "JSON inválido." } }; }
  const events = Array.isArray(parsed) ? parsed : [parsed];
  if (events.length === 0 || events.length > MAX_EVENTS) return { status: 400, body: { error: "Lote inválido." } };
  const nowMs = input.nowMs ?? Date.now();
  let updated = 0; let retry: BrevoWebhookResult | null = null;
  let admin: SupabaseClient | null = null;
  for (const item of events) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { status: 400, body: { error: "Evento inválido." } };
    const p = item as Record<string, unknown>;
    const rule = RULES[brevoEventKey(p.event)];
    if (!rule) continue;   // evento sem efeito (request, deferred, opened...) ou desconhecido
    admin ??= input.getAdmin();
    const r = await applyEvent(p, rule, admin, nowMs);
    if (r.status >= 500) retry = { status: r.status, body: { error: r.error ?? "Falha ao registrar evento.", retry: r.status === 503 } };
    updated += r.updated;
  }
  return retry ?? { status: 200, body: { received: true, updated } };
}
