import {
  FinanceTelegramUncertainError,
  sendFinanceTelegramMessage,
  type FinanceTelegramConfig,
} from "../notifications/financeTelegram";

/**
 * Aviso de vencimento/invalidação de credenciais de integrações pelo Telegram (03/12/2026).
 *
 * Canal: o bot e o grupo administrativo JÁ existentes no sistema (AGENDA_TELEGRAM_BOT_TOKEN / AGENDA_TELEGRAM_GROUP_CHAT_ID,
 * os mesmos dos avisos de solicitações do portal). Nenhum bot novo, nenhum destinatário alterado. Desligado por padrão:
 * só envia com CREDENTIAL_ALERTS_TELEGRAM_ENABLED=true. O envio reaproveita sendFinanceTelegramMessage (mesma regra de
 * falha definitiva x incerta). Nenhuma mensagem contém token, segredo ou identificador interno da credencial.
 */
export type CredentialAlertKind = "expiring" | "invalidated";

export interface CredentialAlertDue {
  credential_id: string;
  provider: string;
  account_label: string;
  kind: CredentialAlertKind;
  period_key: string;
  effective_expires_on: string | null; // AAAA-MM-DD
  data_access_precision: "exact" | "approximate";
  expiry_source: "token" | "data_access" | null;
  invalidated_reason: string | null;
}

export function readCredentialAlertsTelegramConfig(env: Record<string, string | undefined>): FinanceTelegramConfig {
  const token = (env.AGENDA_TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (env.AGENDA_TELEGRAM_GROUP_CHAT_ID ?? "").trim();
  return { enabled: env.CREDENTIAL_ALERTS_TELEGRAM_ENABLED === "true" && token.length > 0 && chatId.length > 0, token, chatId };
}

const PROVIDER_LABEL: Record<string, string> = { facebook: "FACEBOOK", instagram: "INSTAGRAM" };
const dateBr = (iso: string): string => iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);

/** Dias civis entre duas datas AAAA-MM-DD (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
}

/** Remove qualquer coisa parecida com token/segredo antes de compor a mensagem (defesa em profundidade). */
export function scrubSecrets(text: string, secrets: string[] = []): string {
  let out = text;
  for (const secret of secrets) if (secret && secret.length >= 8) out = out.split(secret).join("[removido]");
  return out.replace(/\bEAA[A-Za-z0-9]{20,}\b/g, "[removido]").replace(/(access_token=)[^&\s]+/gi, "$1[removido]");
}

/** "à página X" / "ao perfil Y" (concordância conforme o rótulo cadastrado). */
export function accessTarget(label: string): string {
  if (/^Página\s+/i.test(label)) return "à " + label.replace(/^Página\s+/i, "página ");
  if (/^Perfil\s+/i.test(label)) return "ao " + label.replace(/^Perfil\s+/i, "perfil ");
  return "à conta " + label;
}

export function buildCredentialAlertMessage(alert: CredentialAlertDue, today: string): string {
  const network = PROVIDER_LABEL[alert.provider] ?? alert.provider.toUpperCase();
  const target = accessTarget(alert.account_label);
  if (alert.kind === "invalidated") {
    return [
      `🚫 ${network} — AUTORIZAÇÃO RECUSADA`,
      "",
      `A Meta recusou a autorização de acesso ${target} durante um compartilhamento.`,
      alert.invalidated_reason ? "Motivo informado: " + scrubSecrets(alert.invalidated_reason).slice(0, 200) : null,
      "",
      "Os compartilhamentos estão interrompidos até a renovação. Gere uma nova autorização e registre a renovação em Configurações › Credenciais.",
    ].filter((line): line is string => line !== null).join("\n");
  }
  const expires = alert.effective_expires_on ?? today;
  const remaining = daysBetween(today, expires);
  const what = alert.expiry_source === "token" ? "O token de acesso" : "A autorização de acesso";
  const approx = alert.data_access_precision === "approximate" && alert.expiry_source !== "token" ? " (data aproximada)" : "";
  const when = remaining >= 0 ? `vencerá em ${dateBr(expires)}${approx}` : `venceu em ${dateBr(expires)}${approx}`;
  const deadline = remaining > 1 ? `${remaining} dias` : remaining === 1 ? "1 dia" : remaining === 0 ? "vence hoje" : `vencida há ${-remaining} dia(s)`;
  return [
    `⚠️ ${network} — VENCIMENTO DE ACESSO`,
    "",
    `${what} ${target} ${when}.`,
    "",
    `Prazo restante: ${deadline}.`,
    "",
    "Renove a autorização para evitar interrupções nos compartilhamentos.",
  ].join("\n");
}

export interface CredentialAlertStore {
  due(today: string): Promise<CredentialAlertDue[]>;
  /** Reserva única ANTES do envio. false = já enviado/reservado (duplicado). */
  claim(alert: CredentialAlertDue): Promise<boolean>;
  finish(alert: CredentialAlertDue, status: "sent" | "failed" | "uncertain", messageId: string | null, error: string | null): Promise<void>;
}

export interface CredentialAlertReport { due: number; sent: number; failed: number; uncertain: number; duplicate: number; disabled: boolean }

/** Envia os avisos devidos. Nunca lança por falha de envio; cada aviso é reservado antes e concluído depois. */
export async function deliverCredentialAlerts(input: {
  config: FinanceTelegramConfig; store: CredentialAlertStore; today: string; fetchImpl?: typeof fetch; alerts?: CredentialAlertDue[];
}): Promise<CredentialAlertReport> {
  const report: CredentialAlertReport = { due: 0, sent: 0, failed: 0, uncertain: 0, duplicate: 0, disabled: !input.config.enabled };
  if (!input.config.enabled) return report;
  const alerts = input.alerts ?? await input.store.due(input.today);
  report.due = alerts.length;
  for (const alert of alerts) {
    if (!(await input.store.claim(alert))) { report.duplicate++; continue; }
    let status: "sent" | "failed" | "uncertain" = "failed";
    let messageId: string | null = null;
    let error: string | null = null;
    try {
      messageId = await sendFinanceTelegramMessage(input.config, buildCredentialAlertMessage(alert, input.today), input.fetchImpl);
      status = "sent";
    } catch (cause) {
      status = cause instanceof FinanceTelegramUncertainError ? "uncertain" : "failed";
      error = scrubSecrets(cause instanceof Error ? cause.message : "Falha de entrega.", [input.config.token]).slice(0, 300);
    }
    await input.store.finish(alert, status, messageId, error);
    report[status]++;
  }
  return report;
}

/** Erros da Meta que significam credencial recusada (não falha temporária). */
export function isCredentialRejection(errorKind: string | null | undefined): boolean {
  return errorKind === "auth" || errorKind === "permission";
}
