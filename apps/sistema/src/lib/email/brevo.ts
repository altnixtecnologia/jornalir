// ADAPTADOR BREVO (e-mail transacional) do Jornal IR Controle — 2026-12-12. Copia independente (sem infra compartilhada com o Informativo). Server-side, fetch nativo, sem SDK.
// Contrato oficial: POST https://api.brevo.com/v3/smtp/email, header `api-key`.
// Regras: sem fallback para o Resend suspenso; credencial ausente = falha controlada (nunca envio
// simulado); timeout/queda = resultado AMBIGUO (nao reenviar automaticamente); a resposta 201 so
// significa "aceito pelo Brevo", nunca "entregue". Nunca registra credenciais nem conteudo.
export const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
export const BREVO_DEFAULT_TIMEOUT_MS = 10_000;
export const BREVO_MAX_RECIPIENTS = 50;
// Limite oficial do Brevo para e-mail transacional: 20 MB no total (conteudo + anexos) —
// https://help.brevo.com/hc/pt/articles/4402811730962. Base64 infla ~33% (MIME ~37%), entao o total de
// anexos BRUTOS padrao e 12 MiB (~16,5 MB codificados + corpo, abaixo de 20 MB). Configuravel por
// BREVO_MAX_ATTACHMENTS_BYTES (limitado a 1..14 MiB). Anexo individual pode usar todo o total.
export const BREVO_DEFAULT_ATTACHMENTS_BYTES = 12 * 1024 * 1024;
export const BREVO_MIN_ATTACHMENTS_BYTES = 1 * 1024 * 1024;
export const BREVO_MAX_CONFIGURABLE_ATTACHMENTS_BYTES = 14 * 1024 * 1024;
/** Teto da mensagem codificada (anexos em base64 + HTML + texto + envelope JSON), abaixo dos 20 MB oficiais. */
export const BREVO_MAX_ENCODED_MESSAGE_BYTES = 19_000_000;
const ENVELOPE_OVERHEAD_BYTES = 16 * 1024;
export function brevoAttachmentsLimit(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.BREVO_MAX_ATTACHMENTS_BYTES);
  if (!Number.isFinite(n) || n <= 0) return BREVO_DEFAULT_ATTACHMENTS_BYTES;
  return Math.min(BREVO_MAX_CONFIGURABLE_ATTACHMENTS_BYTES, Math.max(BREVO_MIN_ATTACHMENTS_BYTES, Math.floor(n)));
}
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  "pdf", "xml", "txt", "csv", "png", "jpg", "jpeg", "gif", "zip", "doc", "docx", "xls", "xlsx", "ics", "html", "htm",
]);

export type BrevoAddress = { email: string; name?: string };
export type BrevoAttachmentInput = { name: string; content: Uint8Array | Buffer | string; /* string = base64 pronto */ };
export type TransactionalEmail = {
  sender: BrevoAddress;
  to: BrevoAddress[];
  subject: string;
  htmlContent?: string;
  textContent?: string;
  replyTo?: BrevoAddress;
  attachment?: BrevoAttachmentInput[];
  tags?: string[];
  headers?: Record<string, string>;
  /** Anonimiza abertura/clique por destinatario (documentado: contactPixelTrackingConsent=false). */
  anonymizeTracking?: boolean;
};

export type BrevoFailureKind =
  | "not_configured"   // sem BREVO_API_KEY: falha controlada
  | "invalid_input"    // remetente/destinatario/anexo invalidos (nao chegou a chamar o Brevo)
  | "auth"             // 401/403: credencial recusada (nao repetir)
  | "rate_limited"     // 429: aguardar (respeitar retryAfterSeconds)
  | "temporary"        // 5xx: pode repetir com backoff limitado
  | "rejected"         // 400/422 etc.: payload recusado (nao repetir igual)
  | "ambiguous";       // timeout/queda de rede: o Brevo PODE ter aceitado; nao reenviar automaticamente
export type BrevoSendResult =
  | { ok: true; messageId: string; status: number }
  | { ok: false; kind: BrevoFailureKind; status?: number; code?: string; retryAfterSeconds?: number; retryable: boolean };

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const HEADER_UNSAFE = /[\r\n]/;

export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value) && !HEADER_UNSAFE.test(value);
}
function cleanName(name: unknown): string | undefined {
  if (typeof name !== "string") return undefined;
  const t = name.replace(/[\r\n<>"]/g, " ").trim().slice(0, 70);
  return t || undefined;
}

/** "Altnix Nome <a@b.com>" | "a@b.com" -> { name?, email } (remetente existente normalizado p/ sender). */
export function parseSender(raw: string | undefined | null, fallbackName?: string): BrevoAddress | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const m = /^(?:"?([^"<]*?)"?\s*)?<([^<>]+)>$/.exec(text);
  const email = (m ? m[2] : text).trim().toLowerCase();
  if (!isValidEmail(email)) return null;
  const name = cleanName(m?.[1]) ?? cleanName(fallbackName);
  return name ? { email, name } : { email };
}

export function attachmentExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

export type BuiltBrevoPayload = Record<string, unknown>;

/** Valida e monta o corpo. Lanca Error('invalid_input:<motivo>') — nunca com dados pessoais. */
export function buildBrevoPayload(mail: TransactionalEmail): BuiltBrevoPayload {
  const fail = (reason: string): never => { throw new Error(`invalid_input:${reason}`); };
  if (!mail.sender || !isValidEmail(mail.sender.email)) fail("sender");
  if (!Array.isArray(mail.to) || mail.to.length === 0 || mail.to.length > BREVO_MAX_RECIPIENTS) fail("to");
  for (const r of mail.to) if (!isValidEmail(r?.email)) fail("to_email");
  const subject = String(mail.subject ?? "").trim();
  if (!subject || HEADER_UNSAFE.test(subject) || subject.length > 998) fail("subject");
  if (!mail.htmlContent && !mail.textContent) fail("content");
  if (mail.replyTo && !isValidEmail(mail.replyTo.email)) fail("reply_to");

  const body: BuiltBrevoPayload = {
    sender: { email: mail.sender.email, ...(cleanName(mail.sender.name) ? { name: cleanName(mail.sender.name) } : {}) },
    to: mail.to.map((r) => ({
      email: r.email,
      ...(cleanName(r.name) ? { name: cleanName(r.name) } : {}),
      ...(mail.anonymizeTracking ? { contactPixelTrackingConsent: false } : {}),
    })),
    subject,
  };
  if (mail.htmlContent) body.htmlContent = mail.htmlContent;
  if (mail.textContent) body.textContent = mail.textContent;
  if (mail.replyTo) body.replyTo = { email: mail.replyTo.email, ...(cleanName(mail.replyTo.name) ? { name: cleanName(mail.replyTo.name) } : {}) };
  if (mail.tags?.length) body.tags = mail.tags.map((t) => String(t).slice(0, 100)).slice(0, 10);
  if (mail.headers) {
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(mail.headers)) {
      if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || HEADER_UNSAFE.test(String(v))) fail("header");
      h[k] = String(v);
    }
    if (Object.keys(h).length) body.headers = h;
  }
  if (mail.attachment?.length) {
    const limit = brevoAttachmentsLimit();
    let total = 0;
    body.attachment = mail.attachment.map((a) => {
      const name = String(a?.name ?? "");
      if (!name || /[\\/\r\n]/.test(name) || !ALLOWED_ATTACHMENT_EXTENSIONS.has(attachmentExtension(name))) fail("attachment_name");
      const bytes = typeof a.content === "string" ? Buffer.byteLength(a.content, "base64") : a.content.byteLength;
      if (bytes <= 0 || bytes > limit) fail("attachment_size");
      total += bytes;
      if (total > limit) fail("attachment_total");
      return { name, content: typeof a.content === "string" ? a.content : Buffer.from(a.content).toString("base64") };
    });
  }
  const encoded = ((body.attachment as { content: string }[] | undefined) ?? []).reduce((n, a) => n + a.content.length, 0)
    + (mail.htmlContent?.length ?? 0) + (mail.textContent?.length ?? 0) + ENVELOPE_OVERHEAD_BYTES;
  if (encoded > BREVO_MAX_ENCODED_MESSAGE_BYTES) fail("message_size");
  return body;
}

/** Normaliza o messageId (o envio devolve "<id@dominio>"; webhooks trazem sem colchetes). */
export function normalizeMessageId(id: unknown): string {
  return String(id ?? "").trim().replace(/^<|>$/g, "").toLowerCase();
}

export type SendOptions = { apiKey?: string | null; timeoutMs?: number; fetchImpl?: typeof fetch };

export async function sendBrevoEmail(mail: TransactionalEmail, options: SendOptions = {}): Promise<BrevoSendResult> {
  const apiKey = (options.apiKey ?? process.env.BREVO_API_KEY ?? "").trim();
  if (!apiKey) return { ok: false, kind: "not_configured", retryable: false };
  let body: BuiltBrevoPayload;
  try { body = buildBrevoPayload(mail); } catch { return { ok: false, kind: "invalid_input", retryable: false }; }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? BREVO_DEFAULT_TIMEOUT_MS);
  try {
    const response = await (options.fetchImpl ?? fetch)(BREVO_SEND_URL, {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    const status = response.status;
    if (status === 201 || status === 202) {
      const data = await response.json().catch(() => ({} as { messageId?: unknown; messageIds?: unknown[] }));
      const messageId = normalizeMessageId(data?.messageId ?? (Array.isArray(data?.messageIds) ? data.messageIds[0] : ""));
      // aceito mas sem id correlacionavel: nao e falha de envio, mas o chamador deve tratar como "aceito sem id"
      return { ok: true, messageId, status };
    }
    const err = await response.json().catch(() => ({} as { code?: unknown }));
    const code = typeof err?.code === "string" ? err.code.slice(0, 60) : undefined;   // nunca repassa `message` (pode ter e-mail)
    if (status === 401 || status === 403) return { ok: false, kind: "auth", status, code, retryable: false };
    if (status === 429) {
      const ra = Number(response.headers.get("retry-after"));
      return { ok: false, kind: "rate_limited", status, code, retryAfterSeconds: Number.isFinite(ra) && ra > 0 ? Math.min(ra, 3600) : undefined, retryable: true };
    }
    if (status >= 500) return { ok: false, kind: "temporary", status, code, retryable: true };
    return { ok: false, kind: "rejected", status, code, retryable: false };
  } catch {
    // AbortError (timeout) ou falha de rede apos envio: o Brevo pode ter aceitado.
    return { ok: false, kind: "ambiguous", retryable: false };
  } finally {
    clearTimeout(timer);
  }
}
