// Aviso de solicitações comerciais do portal público ao grupo "Agenda e Pauta" (bot da agenda).
// Roda dentro da rota que o pg_cron existente já chama; sem novo cron, webhook ou polling.
// Cada aviso corresponde a uma solicitação gravada (gatilho no banco) e é reivindicado de forma atômica.

export const SITE_REQUEST_LINK = "https://controle.altnix.com.br/sistema/publicidade/solicitacoes";

export interface SiteRequestRow {
  request_id: string; request_type: string; name: string; company: string | null; city: string | null; source: string | null; created_at: string;
}

const TYPE_LABEL: Record<string, string> = {
  subscription: "Assinatura do jornal",
  advertising: "Interesse em publicidade / solicitação de serviços",
  mixed: "Contratação combinada (assinatura e publicidade)",
};
const SOURCE_LABEL: Record<string, string> = { site: "Portal público (site)" };

/** Desligado por padrão: exige o bot da agenda configurado E SITE_REQUEST_TELEGRAM_ENABLED=true. */
export function readSiteRequestTelegramConfig(env: Record<string, string | undefined>): { enabled: boolean; token: string; chatId: string } {
  const token = (env.AGENDA_TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (env.AGENDA_TELEGRAM_GROUP_CHAT_ID ?? "").trim();
  return { enabled: env.SITE_REQUEST_TELEGRAM_ENABLED === "true" && token.length > 0 && chatId.length > 0, token, chatId };
}

export function buildSiteRequestMessage(row: SiteRequestRow): string {
  const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(row.created_at));
  const client = row.name + (row.company ? " (" + row.company + ")" : "");
  return [
    "📰 Jornal IR | Nova solicitação do site",
    "Tipo: " + (TYPE_LABEL[row.request_type] ?? "Solicitação do site"),
    "Cliente: " + client,
    row.city ? "Cidade: " + row.city : null,
    "Origem: " + (SOURCE_LABEL[row.source ?? "site"] ?? "Portal público"),
    "Recebida em: " + when,
    "Abrir: " + SITE_REQUEST_LINK,
  ].filter((line): line is string => line !== null).join("\n");
}

export interface SiteRequestStore {
  claim(limit: number): Promise<SiteRequestRow[]>;
  finish(requestId: string, status: "sent" | "failed" | "uncertain", providerId: string | null, error: string | null): Promise<void>;
}

/** Nunca lança; 4xx = falha definitiva (até 3 tentativas), 5xx/timeout = incerto (jamais reenviado às cegas). */
export async function flushSiteRequestTelegram(
  config: { enabled: boolean; token: string; chatId: string }, store: SiteRequestStore, fetchImpl: typeof fetch = fetch,
): Promise<{ status: "disabled" | "ok" | "error"; sent: number; failed: number; uncertain: number }> {
  const result = { status: "ok" as "disabled" | "ok" | "error", sent: 0, failed: 0, uncertain: 0 };
  if (!config.enabled) return { ...result, status: "disabled" };
  try {
    for (const row of await store.claim(10)) {
      let state: "sent" | "failed" | "uncertain" = "failed";
      let providerId: string | null = null;
      let error: string | null = null;
      try {
        const response = await fetchImpl("https://api.telegram.org/bot" + config.token + "/sendMessage", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: config.chatId, text: buildSiteRequestMessage(row), disable_web_page_preview: true }),
          cache: "no-store", signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
          state = response.status >= 500 || response.status === 429 ? "uncertain" : "failed";
          error = "Telegram HTTP " + response.status;
        } else {
          const body = await response.json().catch(() => null) as { ok?: boolean; result?: { message_id?: number } } | null;
          if (body?.ok && Number.isInteger(body.result?.message_id)) { state = "sent"; providerId = String(body.result?.message_id); }
          else { state = "uncertain"; error = "Telegram não confirmou identificador da mensagem."; }
        }
      } catch {
        state = "uncertain"; error = "Resposta do Telegram não confirmada.";
      }
      await store.finish(row.request_id, state, providerId, error);
      result[state === "sent" ? "sent" : state === "failed" ? "failed" : "uncertain"] += 1;
    }
    return result;
  } catch {
    return { ...result, status: "error" };
  }
}
