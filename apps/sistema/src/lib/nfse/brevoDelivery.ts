import "server-only";
import { fiscalRecipient } from "./deliveryPolicy";
import { parseSender, sendBrevoEmail, type BrevoSendResult } from "../email/brevo";

/**
 * Entrega fiscal por e-mail via BREVO (substitui o Resend, suspenso em 2026-12). Mantem o contrato
 * consumido por deliveryWorker: erros tipados e `{ providerMessageId }`.
 * - Sem fallback para outro provedor; credencial ausente = rejeicao controlada (nunca envio simulado).
 * - O Brevo nao tem Idempotency-Key documentado: a deduplicacao e DURAVEL no banco (tentativa
 *   'processing' nunca e reenviada automaticamente; indice unico por nota/canal).
 * - Aceite HTTP (201) NAO e entrega: a confirmacao vem do webhook /api/webhooks/brevo-email.
 */
export class EmailOutcomeUncertainError extends Error {}
export class EmailRejectedByProviderError extends Error {}

export interface FiscalEmailAttachment {
  filename: string;
  contentType: "application/pdf" | "application/xml";
  bytes: Buffer;
}
export interface FiscalEmailInput {
  attemptId: string;
  to: string;
  noteNumber: string;
  attachments: FiscalEmailAttachment[];
  /** Opcional: assunto fixo (ex.: e-mail de TESTE). Sem ele, usa o assunto padrão da NFS-e. */
  subject?: string;
  /** Opcional: texto fixo (ex.: e-mail de TESTE). Sem ele, usa o texto padrão da NFS-e. */
  text?: string;
}
export const NFSE_EMAIL_PROVIDER = "brevo";
const NFSE_SENDER_NAME = "Jornal Informativo Regional - NFS-e";
export function nfseSender() {
  return parseSender(process.env.NFSE_EMAIL_FROM, NFSE_SENDER_NAME);
}
export function isNfseEmailConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim() && nfseSender());
}

export function mapBrevoFailure(result: Extract<BrevoSendResult, { ok: false }>): Error {
  // Nunca inclui resposta bruta, e-mail ou credencial. 429/5xx/timeout: resultado inconclusivo (sem reenvio automatico).
  switch (result.kind) {
    case "rate_limited": case "temporary": case "ambiguous":
      return new EmailOutcomeUncertainError(
        result.kind === "ambiguous"
          ? "Conexão com provedor inconclusiva. Verifique antes de reenviar."
          : `Provedor retornou HTTP ${result.status ?? "?"}; verificar tentativa.`);
    case "auth":
      return new EmailRejectedByProviderError("Credencial do provedor de e-mail recusada.");
    case "not_configured":
      return new EmailRejectedByProviderError("Serviço de e-mail fiscal não configurado.");
    case "invalid_input":
      return new EmailRejectedByProviderError("Mensagem fiscal inválida (remetente, destinatário ou anexo).");
    default:
      return new EmailRejectedByProviderError(`Provedor recusou envio (HTTP ${result.status ?? "?"}).`);
  }
}

export async function sendFiscalEmail(input: FiscalEmailInput): Promise<{ providerMessageId: string }> {
  if (!isNfseEmailConfigured()) throw new EmailRejectedByProviderError("Serviço de e-mail fiscal não configurado.");
  if (!fiscalRecipient({ email: input.to })) throw new EmailRejectedByProviderError("Destinatário fiscal inválido.");
  if (!input.attachments.some((a) => a.contentType === "application/pdf") ||
      !input.attachments.some((a) => a.contentType === "application/xml")) {
    throw new EmailRejectedByProviderError("PDF e XML originais são obrigatórios para envio da NFS-e.");
  }
  const sender = nfseSender()!;
  const number = input.noteNumber.replace(/[\r\n]/g, " ").slice(0, 80);
  const result = await sendBrevoEmail({
    sender,
    to: [{ email: input.to }],
    subject: input.subject?.replace(/[\r\n]/g, " ").slice(0, 200) || `NFS-e nº ${number} — Jornal Informativo Regional`,
    textContent: input.text?.slice(0, 2000) || `Segue sua Nota Fiscal de Serviços Eletrônica nº ${number}. Anexamos o DANFSe (PDF) e a NFS-e original (XML). Caso necessite de auxílio, entre em contato com o Jornal Informativo Regional.`,
    attachment: input.attachments.map((a) => ({ name: a.filename, content: a.bytes })),
    tags: ["nfse"],
    anonymizeTracking: true,
  }, { timeoutMs: 20_000 });
  if (!result.ok) throw mapBrevoFailure(result);
  if (!result.messageId) throw new EmailOutcomeUncertainError("Retorno sem identificação do e-mail; consultar provedor.");
  return { providerMessageId: result.messageId };
}
