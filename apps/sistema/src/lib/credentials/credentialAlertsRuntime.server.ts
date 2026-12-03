import "server-only";

import { createSupabaseAdminClient, hasServiceRoleKey } from "../supabase/admin";
import {
  deliverCredentialAlerts,
  readCredentialAlertsTelegramConfig,
  scrubSecrets,
  type CredentialAlertDue,
  type CredentialAlertReport,
  type CredentialAlertStore,
} from "./credentialAlerts";

type Admin = ReturnType<typeof createSupabaseAdminClient>;

/** Data civil de Brasília (AAAA-MM-DD), igual a public.integration_credentials_today(). */
export function credentialAlertsToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function credentialAlertStore(admin: Admin): CredentialAlertStore {
  return {
    async due(today) {
      const { data, error } = await admin.rpc("integration_credential_alerts_due", { p_today: today });
      if (error) throw new Error("Falha ao consultar avisos de credenciais.");
      return (data ?? []) as CredentialAlertDue[];
    },
    async claim(alert) {
      const { data, error } = await admin.rpc("integration_credential_alert_claim", {
        p_credential_id: alert.credential_id, p_kind: alert.kind, p_period_key: alert.period_key,
      });
      if (error) throw new Error("Falha ao reservar o aviso de credencial.");
      return data === true;
    },
    async finish(alert, status, messageId, error) {
      const { error: finishError } = await admin.rpc("integration_credential_alert_finish", {
        p_credential_id: alert.credential_id, p_kind: alert.kind, p_period_key: alert.period_key,
        p_status: status, p_message_id: messageId, p_error: error,
      });
      // Enviado e não registrado: a reserva ("sending") já impede reenvio.
      if (finishError) throw new Error("Falha ao registrar o aviso de credencial.");
    },
  };
}

/** Rotina diária (acionada pelo pg_cron só quando há aviso pendente). */
export async function runCredentialAlerts(env: Record<string, string | undefined> = process.env): Promise<
  { status: "ok"; report: CredentialAlertReport } | { status: "not_configured"; reason: string }
> {
  if (!hasServiceRoleKey()) return { status: "not_configured", reason: "Banco sem credencial de serviço neste ambiente." };
  const config = readCredentialAlertsTelegramConfig(env);
  if (!config.enabled) return { status: "not_configured", reason: "Aviso pelo Telegram desligado (CREDENTIAL_ALERTS_TELEGRAM_ENABLED)." };
  const admin = createSupabaseAdminClient();
  const report = await deliverCredentialAlerts({ config, store: credentialAlertStore(admin), today: credentialAlertsToday() });
  return { status: "ok", report };
}

/**
 * Uma operação normal de compartilhamento recebeu da Meta recusa de autorização/permissão. Marca a credencial como
 * invalidada (uma vez até a renovação) e avisa na hora, pela mesma reserva única. Nunca lança: não pode afetar o
 * compartilhamento. Sem a chave do Telegram, a marcação fica registrada e a rotina diária envia depois de ligada.
 */
export async function reportCredentialRejected(input: {
  provider: "facebook" | "instagram"; accountRef: string; reason: string; secrets?: string[];
}, env: Record<string, string | undefined> = process.env): Promise<void> {
  try {
    if (!hasServiceRoleKey()) return;
    const admin = createSupabaseAdminClient();
    const reason = scrubSecrets(input.reason, input.secrets ?? []).slice(0, 300);
    const { data, error } = await admin.rpc("mark_integration_credential_invalidated", {
      p_provider: input.provider, p_account_ref: input.accountRef, p_reason: reason,
    });
    const marked = (data ?? []) as Array<{ credential_id: string; account_label: string; period_key: string }>;
    if (error || !marked.length) return;
    const config = readCredentialAlertsTelegramConfig(env);
    const alert: CredentialAlertDue = {
      credential_id: marked[0].credential_id, provider: input.provider, account_label: marked[0].account_label, kind: "invalidated",
      period_key: marked[0].period_key, effective_expires_on: null, data_access_precision: "approximate", expiry_source: null,
      invalidated_reason: reason,
    };
    await deliverCredentialAlerts({ config, store: credentialAlertStore(admin), today: credentialAlertsToday(), alerts: [alert] });
  } catch {
    // Nunca interromper o compartilhamento por causa do aviso.
  }
}
