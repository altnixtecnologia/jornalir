import "server-only";
import { WhatsappProviderError, classifyMetaRefusal } from "../notifications/whatsappErrors";

export interface WhatsappBillingTemplateInput {
  toPhone: string;
  clientName: string;
  reference: string;
  amountLabel: string;
  dueDateLabel: string;
  paymentUrl: string;
}

export interface WhatsappBillingTemplateResult {
  providerMessageId?: string;
}

function token(): string | undefined {
  return (process.env.WHATSAPP_ACCESS_TOKEN ?? process.env.WHATSAPP_TOKEN ?? "").trim() || undefined;
}

function phoneNumberId(): string | undefined {
  return (process.env.WHATSAPP_PHONE_NUMBER_ID ?? "").trim() || undefined;
}

export function isWhatsappCloudConfigured(): boolean {
  return Boolean(token() && phoneNumberId());
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return "55" + digits;
  return digits;
}

async function sendTemplate(
  toPhone: string,
  template: string,
  variables: string[],
): Promise<WhatsappBillingTemplateResult> {
  const accessToken = token();
  const numberId = phoneNumberId();
  if (!accessToken || !numberId) throw new Error("WhatsApp Cloud API não configurada.");

  const version = (process.env.WHATSAPP_API_VERSION ?? "v21.0").trim();
  const language = (process.env.WHATSAPP_BILLING_LANGUAGE ?? "pt_BR").trim();
  const to = normalizePhone(toPhone);
  if (!to) throw new Error("Cliente sem WhatsApp válido.");

  let response: Response;
  try {
    response = await fetch("https://graph.facebook.com/" + version + "/" + numberId + "/messages", {
      method: "POST",
      cache: "no-store",
      // Sem resposta em 15 s: resultado ambíguo (a Meta pode ter aceitado); nunca reenviar às cegas.
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: language },
          components: variables.length
            ? [
                {
                  type: "body",
                  parameters: variables.map((text) => ({ type: "text", text })),
                },
              ]
            : undefined,
        },
      }),
    });
  } catch {
    throw new WhatsappProviderError("Sem resposta conclusiva da Meta (rede ou tempo esgotado). Verifique o envio antes de repetir.", "ambiguous");
  }

  const raw = await response.text();
  let body: Record<string, any> = {};
  if (raw) {
    try {
      body = JSON.parse(raw) as Record<string, any>;
    } catch {
      body = { message: raw.slice(0, 500) };
    }
  }
  if (!response.ok) {
    const meta = body?.error as { code?: number; message?: string; title?: string } | undefined;
    const detail = meta?.message || meta?.title || body?.message || "erro desconhecido";
    throw new WhatsappProviderError(
      "WhatsApp/Meta retornou " +
        response.status +
        (meta?.code ? " (Meta " + meta.code + ")" : "") +
        ": " +
        detail,
      classifyMetaRefusal(response.status, meta?.code),
      response.status,
      meta?.code !== undefined ? String(meta.code) : undefined,
    );
  }

  const providerMessageId = body?.messages?.[0]?.id;
  if (typeof providerMessageId !== "string" || !providerMessageId.trim()) {
    throw new WhatsappProviderError("A Meta não confirmou um identificador de mensagem. Verifique o envio no WhatsApp Manager antes de tentar novamente.", "ambiguous", response.status);
  }
  return { providerMessageId };
}

/** Envio de um template JÁ APROVADO pelo nome (despacho durável). Nunca texto livre. */
export async function sendWhatsappNamedTemplate(toPhone: string, template: string, variables: string[]): Promise<WhatsappBillingTemplateResult> {
  if (!template.trim()) throw new Error("Template não configurado.");
  return sendTemplate(toPhone, template.trim(), variables);
}

export async function sendWhatsappBillingTemplate(
  input: WhatsappBillingTemplateInput,
): Promise<WhatsappBillingTemplateResult> {
  const template = (process.env.WHATSAPP_BILLING_TEMPLATE ?? "fatura_disponivel").trim();
  return sendTemplate(input.toPhone, template, [
    input.clientName,
    input.reference,
    input.amountLabel,
    input.dueDateLabel,
    input.paymentUrl,
  ]);
}

export async function sendWhatsappPaymentConfirmedTemplate(input: {
  toPhone: string;
  clientName: string;
  reference: string;
  amountLabel: string;
  paymentMethodLabel: string;
  transactionId: string;
}): Promise<WhatsappBillingTemplateResult> {
  // Template criado na Meta em 13/10/2026.
  // Variáveis, na ordem aprovada:
  // {{1}} nome; {{2}} referência; {{3}} valor; {{4}} forma; {{5}} transação.
  const template = (process.env.WHATSAPP_PAYMENT_CONFIRMED_TEMPLATE ?? "confirmacao_pagamento_ir").trim();
  return sendTemplate(input.toPhone, template, [
    input.clientName,
    input.reference,
    input.amountLabel,
    input.paymentMethodLabel,
    input.transactionId,
  ]);
}

/** Template SEPARADO para avisos de vencimento de Assinaturas — nunca
 * reaproveita "pagamento_confirmado"/confirmacao_pagamento_ir (finalidade
 * diferente), pedido explícito do usuário em 18/10/2026. Exige aprovação
 * própria na Meta antes de habilitar, mesmo princípio do convite de
 * assinatura de contrato. */
export function isWhatsappDueReminderTemplateConfigured(): boolean {
  return isWhatsappCloudConfigured() && Boolean(process.env.WHATSAPP_DUE_REMINDER_TEMPLATE?.trim());
}

export async function sendWhatsappDueReminderTemplate(input: {
  toPhone: string;
  clientName: string;
  subscriptionLabel: string;
  dueMonthLabel: string;
}): Promise<WhatsappBillingTemplateResult> {
  const template = (process.env.WHATSAPP_DUE_REMINDER_TEMPLATE ?? "").trim();
  if (!template) throw new Error("Configure primeiro um template de aviso de vencimento aprovado na Meta.");
  // Template pt_BR a aprovar, na ordem: {{1}} nome do cliente;
  // {{2}} tipo de assinatura; {{3}} mês/ano de vencimento (nunca o dia —
  // pedido explícito do usuário, já que o dia-base pode mudar por feriado).
  return sendTemplate(input.toPhone, template, [
    input.clientName,
    input.subscriptionLabel,
    input.dueMonthLabel,
  ]);
}

/** Template separado, que deve ser aprovado pela Meta antes de habilitar. */
export function isWhatsappSignatureTemplateConfigured(): boolean {
  return isWhatsappCloudConfigured() && Boolean(process.env.WHATSAPP_SIGNATURE_INVITE_TEMPLATE?.trim());
}

export async function sendWhatsappSignatureInviteTemplate(input: {
  toPhone: string;
  signerName: string;
  contractNumber: string;
  invitationLink: string;
}): Promise<WhatsappBillingTemplateResult> {
  const template = (process.env.WHATSAPP_SIGNATURE_INVITE_TEMPLATE ?? "").trim();
  if (!template) throw new Error("Configure primeiro um template de convite de assinatura aprovado na Meta.");
  // Template pt_BR aprovado deve conter, na ordem:
  // {{1}} nome do signatário; {{2}} contrato; {{3}} link privado.
  return sendTemplate(input.toPhone, template, [
    input.signerName,
    input.contractNumber,
    input.invitationLink,
  ]);
}

/** Pré-cadastro (06/12/2026): template próprio, aprovado na Meta antes de habilitar (`pre_cadastro_link_ir`). */
export function isWhatsappPreRegistrationTemplateConfigured(): boolean {
  return isWhatsappCloudConfigured() && Boolean(process.env.WHATSAPP_TEMPLATE_PRE_REGISTRATION?.trim());
}

export async function sendWhatsappPreRegistrationTemplate(input: { toPhone: string; link: string }): Promise<WhatsappBillingTemplateResult> {
  const template = (process.env.WHATSAPP_TEMPLATE_PRE_REGISTRATION ?? "").trim();
  if (!template) throw new Error("Configure primeiro o template de pré-cadastro aprovado na Meta.");
  // Variável única, na ordem aprovada: {{1}} link individual. Sem nome: a identificação provisória é interna.
  return sendTemplate(input.toPhone, template, [input.link]);
}
