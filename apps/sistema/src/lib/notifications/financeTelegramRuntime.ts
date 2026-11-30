import "server-only";

import { createSupabaseAdminClient } from "../supabase/admin";
import {
  buildFinanceTelegramMessage, buildPartialBalanceDigest, deliverFinanceTelegram, financeTelegramLink, partialRemindersEnabled,
  PARTIAL_REMINDER_INTERVAL_DAYS, readFinanceTelegramConfig,
  type FinanceTelegramConfig, type FinanceTelegramEvent, type FinanceTelegramFacts, type FinanceTelegramOutcome, type FinanceTelegramStore,
  type PartialBalanceFact,
} from "./financeTelegram";

type Admin = ReturnType<typeof createSupabaseAdminClient>;

export function financeTelegramStore(admin: Admin): FinanceTelegramStore {
  return {
    async claim(row) {
      const { data, error } = await admin.rpc("finance_telegram_claim", {
        p_event_key: row.eventKey, p_event_type: row.event, p_entity_type: row.entityType, p_entity_id: row.entityId,
      });
      if (error) throw new Error(error.message);
      return data === true;
    },
    async finish(eventKey, status, providerMessageId, error) {
      const { error: updateError } = await admin.from("finance_telegram_dispatches")
        .update({ status, provider_message_id: providerMessageId, error_message: error, finished_at: new Date().toISOString() })
        .eq("event_key", eventKey);
      // Se o envio ocorreu e o registro falhou, NÃO reenviar: a reserva já impede nova tentativa.
      if (updateError) throw new Error(updateError.message);
    },
  };
}

async function receivableServices(admin: Admin, receivableId: string): Promise<string[]> {
  const { data } = await admin.from("receivable_service_allocations")
    .select("commercial_contract_services(service_title)").eq("receivable_id", receivableId).limit(50);
  const titles = new Set<string>();
  for (const row of data ?? []) {
    const service = row.commercial_contract_services as unknown as { service_title?: string } | { service_title?: string }[] | null;
    const title = (Array.isArray(service) ? service[0] : service)?.service_title;
    if (title) titles.add(String(title).slice(0, 120));
  }
  return [...titles];
}

/**
 * Pagamento confirmado pelo webhook oficial do Asaas (após a baixa local). Parcial x integral vem do saldo
 * REAL do título depois da baixa. Título de teste classificado e duplicados não notificam. Nunca lança.
 */
export async function notifyFinancePaymentConfirmed(admin: Admin, input: {
  chargeId: string; receivableId: string; amount: number; paymentMethodLabel: string;
}, env: Record<string, string | undefined> = process.env): Promise<FinanceTelegramOutcome> {
  const config = readFinanceTelegramConfig(env);
  if (!config.enabled) return "disabled";
  try {
    const { data: view } = await admin.from("receivables_with_balance")
      .select("id,client_id,status,balance,due_date").eq("id", input.receivableId).maybeSingle();
    const { data: base } = await admin.from("receivables")
      .select("competency_date,report_excluded_at").eq("id", input.receivableId).maybeSingle();
    if (!view || !base || base.report_excluded_at) return "disabled";
    const { data: client } = await admin.from("clients")
      .select("kind,full_name,company_name,trade_name").eq("id", view.client_id).maybeSingle();
    const remaining = Number(view.balance);
    const paidInFull = view.status === "paid" || remaining <= 0;
    const event: FinanceTelegramEvent = paidInFull ? "payment_paid" : "payment_partial";
    const facts: FinanceTelegramFacts = {
      clientName: (client?.kind === "individual" ? client.full_name : client?.trade_name || client?.company_name) || "Cliente",
      competencyDate: (base.competency_date as string | null) ?? null,
      services: await receivableServices(admin, input.receivableId),
      amount: input.amount, dueDate: (view.due_date as string | null) ?? null,
      paidAt: new Date().toISOString(), paymentMethod: input.paymentMethodLabel,
      remaining: paidInFull ? null : remaining, receivableId: input.receivableId, effectiveAt: null,
      link: financeTelegramLink("receivable", input.receivableId),
    };
    return await deliverFinanceTelegram({
      config, store: financeTelegramStore(admin), event, eventKey: "payment:" + input.chargeId,
      entityType: "payment_charge", entityId: input.chargeId, text: buildFinanceTelegramMessage(event, facts),
    });
  } catch {
    return "failed";
  }
}

export interface PartialReminderCycleResult { status: "disabled" | "ok" | "error"; claimed?: number; telegram?: FinanceTelegramOutcome }

/**
 * Lembretes internos de saldo parcial vencido (a cada 15 dias desde o último recebimento ou o vencimento, o que for
 * posterior). Executado DENTRO da rotina diária existente (sem novo cron). A reserva no banco é atômica e já grava UM
 * aviso agrupado no sininho; o Telegram financeiro (se ligado) recebe UMA mensagem agrupada. Nunca envia WhatsApp ao
 * cliente. Desligado por padrão (FINANCE_PARTIAL_REMINDERS_ENABLED) e nunca altera o resultado financeiro.
 */
export async function runPartialBalanceReminderCycle(admin: Admin, now: Date, env: Record<string, string | undefined> = process.env): Promise<PartialReminderCycleResult> {
  if (!partialRemindersEnabled(env)) return { status: "disabled" };
  try {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
    const { data, error } = await admin.rpc("finance_partial_balance_reminders_claim", {
      p_today: today, p_interval: PARTIAL_REMINDER_INTERVAL_DAYS, p_limit: 100,
    });
    if (error) return { status: "error" };
    const rows = ((data ?? []) as Array<{ receivable_id: string; client_name: string; reference: string; original_amount: number | string;
      received_total: number | string; balance: number | string; due_date: string; last_receipt_date: string }>)
      .map((row): PartialBalanceFact => ({
        receivableId: row.receivable_id, clientName: row.client_name, reference: row.reference,
        originalAmount: Number(row.original_amount), receivedTotal: Number(row.received_total), balance: Number(row.balance),
        dueDate: row.due_date, lastReceiptDate: row.last_receipt_date,
      }));
    if (!rows.length) return { status: "ok", claimed: 0 };
    const config = readFinanceTelegramConfig(env);
    const telegram = await deliverFinanceTelegram({
      config, store: financeTelegramStore(admin), event: "partial_balance_reminder",
      eventKey: "partial_digest:" + today + ":" + rows.map((row) => row.receivableId).sort().join(",").slice(0, 150),
      entityType: "reminder_digest", entityId: rows[0].receivableId, text: buildPartialBalanceDigest(rows),
    });
    return { status: "ok", claimed: rows.length, telegram };
  } catch {
    return { status: "error" };
  }
}

export interface FinanceTelegramCycleResult { status: "disabled" | "ok" | "error"; overdue?: Record<string, number>; services?: Record<string, number> }

function tally(target: Record<string, number>, outcome: FinanceTelegramOutcome): void { target[outcome] = (target[outcome] ?? 0) + 1; }

/**
 * Vencimentos, suspensão e restabelecimento: executado DENTRO da rotina diária existente (sem novo cron).
 * Desligado por padrão; uma falha aqui nunca altera o resultado financeiro.
 */
export async function runFinanceTelegramCycle(admin: Admin, now: Date, env: Record<string, string | undefined> = process.env): Promise<FinanceTelegramCycleResult> {
  const config: FinanceTelegramConfig = readFinanceTelegramConfig(env);
  if (!config.enabled) return { status: "disabled" };
  const store = financeTelegramStore(admin);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  const overdue: Record<string, number> = {};
  const services: Record<string, number> = {};
  try {
    const { data: overdueRows, error: overdueError } = await admin.rpc("finance_telegram_overdue_candidates", { p_today: today, p_limit: 50 });
    if (overdueError) throw new Error(overdueError.message);
    for (const row of (overdueRows ?? []) as Array<{ receivable_id: string; client_name: string; competency_date: string | null; due_date: string; amount: number | string; services: string[] }>) {
      const facts: FinanceTelegramFacts = {
        clientName: row.client_name, competencyDate: row.competency_date, services: row.services ?? [],
        amount: Number(row.amount), dueDate: row.due_date, paidAt: null, paymentMethod: null, remaining: null,
        receivableId: row.receivable_id, effectiveAt: null, link: financeTelegramLink("receivable", row.receivable_id),
      };
      tally(overdue, await deliverFinanceTelegram({
        config, store, event: "overdue", eventKey: "overdue:" + row.receivable_id, entityType: "receivable", entityId: row.receivable_id,
        text: buildFinanceTelegramMessage("overdue", facts),
      }));
    }
    // Apenas transições recentes (48 h): o histórico anterior à ativação nunca é reenviado.
    const since = new Date(now.getTime() - 48 * 3600_000).toISOString();
    const { data: serviceRows, error: serviceError } = await admin.rpc("finance_telegram_service_candidates", { p_since: since, p_limit: 50 });
    if (serviceError) throw new Error(serviceError.message);
    for (const row of (serviceRows ?? []) as Array<{ event_type: "service_suspended" | "service_restored"; event_id: string; client_name: string; service_title: string; event_at: string }>) {
      const facts: FinanceTelegramFacts = {
        clientName: row.client_name, competencyDate: null, services: [row.service_title], amount: null, dueDate: null,
        paidAt: null, paymentMethod: null, remaining: null, receivableId: null, effectiveAt: row.event_at,
        link: "https://controle.altnix.com.br/sistema/financeiro/contas-a-receber",
      };
      tally(services, await deliverFinanceTelegram({
        config, store, event: row.event_type, eventKey: "service:" + row.event_id, entityType: "service_outbox", entityId: row.event_id,
        text: buildFinanceTelegramMessage(row.event_type, facts),
      }));
    }
    return { status: "ok", overdue, services };
  } catch {
    return { status: "error", overdue, services };
  }
}
