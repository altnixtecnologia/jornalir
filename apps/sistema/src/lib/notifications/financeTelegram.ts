// Bot financeiro do Telegram (terceiro bot, exclusivamente financeiro).
// Nada aqui cria webhook, cron ou polling: os avisos são acionados pelo webhook oficial do Asaas (pagamentos
// confirmados) e pela rotina diária já existente (vencimentos, suspensão e restabelecimento).
// Mensagens são puras: só usam fatos recebidos; nada é presumido (competência ausente é dita como ausente).

export const FINANCE_TELEGRAM_EVENTS = ["overdue", "payment_partial", "payment_paid", "service_suspended", "service_restored", "partial_balance_reminder"] as const;
export type FinanceTelegramEvent = (typeof FINANCE_TELEGRAM_EVENTS)[number];

export const FINANCE_TELEGRAM_BASE_URL = "https://controle.altnix.com.br";

export interface FinanceTelegramConfig { enabled: boolean; token: string; chatId: string }

/** Desligado por padrão: exige FINANCE_TELEGRAM_ENABLED=true E token E destino. */
export function readFinanceTelegramConfig(env: Record<string, string | undefined>): FinanceTelegramConfig {
  const token = (env.FINANCE_TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId = (env.FINANCE_TELEGRAM_CHAT_ID ?? "").trim();
  return { enabled: env.FINANCE_TELEGRAM_ENABLED === "true" && token.length > 0 && chatId.length > 0, token, chatId };
}

export interface FinanceTelegramFacts {
  clientName: string;
  /** receivables.competency_date (AAAA-MM-DD) exatamente como cadastrada; nunca derivada de vencimento/pagamento. */
  competencyDate: string | null;
  services: string[];
  amount: number | null;
  dueDate: string | null;
  paidAt: string | null;       // ISO do momento em que o Jornal IR confirmou o pagamento
  paymentMethod: string | null;
  remaining: number | null;    // saldo restante (parcial)
  receivableId: string | null;
  /** Serviço suspenso/restabelecido: identificação do serviço e momento efetivo. */
  effectiveAt: string | null;
  link: string;
}

const brl = (value: number): string => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBr = (iso: string): string => iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4);
const dateTimeBr = (iso: string): string => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** Competência vem do dado financeiro registrado. Sem ela, diz isso claramente (não presume pelo vencimento). */
export function competenceLabel(competencyDate: string | null): string {
  return competencyDate && /^\d{4}-\d{2}-\d{2}/.test(competencyDate)
    ? competencyDate.slice(5, 7) + "/" + competencyDate.slice(0, 4)
    : "não cadastrada";
}

export function financeTelegramLink(entity: "receivable", id: string): string {
  return FINANCE_TELEGRAM_BASE_URL + "/sistema/financeiro/contas-a-receber/" + encodeURIComponent(id);
}

const TITLES: Record<FinanceTelegramEvent, string> = {
  overdue: "Pagamento vencido",
  payment_partial: "Pagamento parcial confirmado",
  payment_paid: "Pagamento integralmente confirmado",
  service_suspended: "Serviço suspenso por inadimplência",
  service_restored: "Serviço restabelecido após regularização",
  partial_balance_reminder: "Saldo parcial vencido sem quitação",
};

export function buildFinanceTelegramMessage(event: FinanceTelegramEvent, f: FinanceTelegramFacts): string {
  const lines: string[] = ["IR Controle · Financeiro", TITLES[event], "", "Cliente: " + f.clientName];
  if (event !== "service_suspended" && event !== "service_restored") lines.push("Competência: " + competenceLabel(f.competencyDate));
  lines.push("Serviço: " + (f.services.length ? f.services.join("; ") : "Serviço não identificado"));
  if (f.amount !== null && (event === "overdue" || event === "payment_paid" || event === "payment_partial")) {
    lines.push((event === "overdue" ? "Valor em aberto: " : "Valor pago: ") + brl(f.amount));
  }
  if (f.dueDate) lines.push("Vencimento: " + dateBr(f.dueDate));
  if ((event === "payment_paid" || event === "payment_partial") && f.paidAt) lines.push("Pagamento confirmado em: " + dateTimeBr(f.paidAt));
  if ((event === "payment_paid" || event === "payment_partial") && f.paymentMethod) lines.push("Forma de pagamento: " + f.paymentMethod);
  if (event === "payment_partial") lines.push("Saldo restante: " + (f.remaining !== null ? brl(f.remaining) : "não informado"));
  if ((event === "service_suspended" || event === "service_restored") && f.effectiveAt) lines.push("Efetivado em: " + dateTimeBr(f.effectiveAt));
  lines.push("", "Registro: " + f.link);
  return lines.join("\n");
}

// --- Lembretes internos de saldo parcial vencido (a cada 15 dias; nunca geram WhatsApp ao cliente) ---------------------
export const PARTIAL_REMINDER_INTERVAL_DAYS = 15;

/** Chave própria (desligada por padrão). Sem ela, nem o sininho nem o Telegram recebem os lembretes. */
export function partialRemindersEnabled(env: Record<string, string | undefined>): boolean {
  return env.FINANCE_PARTIAL_REMINDERS_ENABLED === "true";
}

export interface PartialBalanceFact {
  receivableId: string; clientName: string; reference: string; originalAmount: number; receivedTotal: number;
  balance: number; dueDate: string; lastReceiptDate: string;
}

/** Uma única mensagem agrupada por ciclo (evita excesso de mensagens com vários clientes). */
export function buildPartialBalanceDigest(rows: PartialBalanceFact[]): string {
  const lines: string[] = ["IR Controle · Financeiro", rows.length === 1 ? "Saldo parcial vencido sem quitação" : rows.length + " cobranças com saldo parcial vencido", ""];
  rows.forEach((row, index) => {
    if (index > 0) lines.push("");
    lines.push("Cliente: " + row.clientName, "Referência: " + row.reference,
      "Valor original: " + brl(row.originalAmount), "Total recebido: " + brl(row.receivedTotal), "Saldo devedor: " + brl(row.balance),
      "Vencimento: " + dateBr(row.dueDate) + " · último recebimento: " + dateBr(row.lastReceiptDate),
      "Cobrança: " + financeTelegramLink("receivable", row.receivableId));
  });
  lines.push("", "Lembrete interno a cada " + PARTIAL_REMINDER_INTERVAL_DAYS + " dias enquanto houver saldo vencido; nenhuma mensagem foi enviada ao cliente.");
  return lines.join("\n");
}

/** Falha definitiva (sem reenvio às cegas só quando incerta). */
export class FinanceTelegramDefiniteError extends Error {}
export class FinanceTelegramUncertainError extends Error {}

export async function sendFinanceTelegramMessage(
  config: FinanceTelegramConfig, text: string, fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!config.enabled) throw new FinanceTelegramDefiniteError("Telegram financeiro desativado.");
  let response: Response;
  try {
    response = await fetchImpl("https://api.telegram.org/bot" + config.token + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: config.chatId, text, disable_web_page_preview: true }),
      cache: "no-store", signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new FinanceTelegramUncertainError("Resposta do Telegram não confirmada.");
  }
  if (!response.ok) {
    if (response.status >= 500 || response.status === 429) throw new FinanceTelegramUncertainError("Telegram HTTP " + response.status);
    throw new FinanceTelegramDefiniteError("Telegram HTTP " + response.status);
  }
  const result = await response.json().catch(() => null) as { ok?: boolean; result?: { message_id?: number } } | null;
  if (!result?.ok || !Number.isInteger(result.result?.message_id)) throw new FinanceTelegramUncertainError("Telegram não confirmou identificador da mensagem.");
  return String(result.result?.message_id);
}

export interface FinanceTelegramStore {
  /** Reserva única do evento ANTES do envio. false = já reservado/enviado (duplicado). */
  claim(row: { eventKey: string; event: FinanceTelegramEvent; entityType: string; entityId: string }): Promise<boolean>;
  finish(eventKey: string, status: "sent" | "failed" | "uncertain", providerMessageId: string | null, error: string | null): Promise<void>;
}

export type FinanceTelegramOutcome = "sent" | "failed" | "uncertain" | "duplicate" | "disabled";

/** Entrega idempotente. Nunca lança: o avisador não pode derrubar webhook nem rotina financeira. */
export async function deliverFinanceTelegram(input: {
  config: FinanceTelegramConfig; store: FinanceTelegramStore; event: FinanceTelegramEvent;
  eventKey: string; entityType: string; entityId: string; text: string; fetchImpl?: typeof fetch;
}): Promise<FinanceTelegramOutcome> {
  if (!input.config.enabled) return "disabled";
  try {
    if (!(await input.store.claim({ eventKey: input.eventKey, event: input.event, entityType: input.entityType, entityId: input.entityId }))) return "duplicate";
    let state: "sent" | "failed" | "uncertain" = "failed";
    let providerId: string | null = null;
    let error: string | null = null;
    try {
      providerId = await sendFinanceTelegramMessage(input.config, input.text, input.fetchImpl);
      state = "sent";
    } catch (cause) {
      state = cause instanceof FinanceTelegramUncertainError ? "uncertain" : "failed";
      error = cause instanceof Error ? cause.message.slice(0, 300) : "Falha de entrega.";
    }
    await input.store.finish(input.eventKey, state, providerId, error);
    return state;
  } catch {
    return "failed";
  }
}
