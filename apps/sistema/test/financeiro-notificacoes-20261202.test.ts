// Decisões de 30/11/2026: tolerância de 3 dias, avisos por WhatsApp (véspera da suspensão, assinaturas), Pix desatualizado
// após recebimento parcial e lembretes internos de saldo parcial a cada 15 dias. Somente testes locais, sem envio real.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildBillingMessage, LATE_PAYMENT_DISCLAIMER as CORE_DISCLAIMER } from "@ir/core";
import { staleChargeState } from "../src/lib/financeiro/staleCharge";
import { evaluateBillingSend } from "../src/lib/notifications/billingSendGuard";
import {
  buildTemplateParams, LATE_PAYMENT_DISCLAIMER, readNotificationConfig, TEMPLATE_DEFINITIONS,
} from "../src/lib/notifications/whatsappTemplates";
import { planDispatchRows, runCustomerNotificationCycle, type Rpc } from "../src/lib/notifications/notificationDispatcher";
import { buildPartialBalanceDigest, partialRemindersEnabled, PARTIAL_REMINDER_INTERVAL_DAYS } from "../src/lib/notifications/financeTelegram";
import { runPartialBalanceReminderCycle } from "../src/lib/notifications/financeTelegramRuntime";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("supabase/migrations/20261202110000_finance_notifications_tolerance_partial_reminders.sql");

// ------------------------------------------------------------------ Pix desatualizado após recebimento parcial
test("Pix pendente maior que o saldo (ex.: R$ 150 após R$ 50 em dinheiro e R$ 30 em Pix direto) não é oferecido", () => {
  assert.equal(staleChargeState({ chargeAmount: 150, receivableStatus: "partially_paid", balance: 70 }), "exceeds_balance");
  assert.equal(staleChargeState({ chargeAmount: 70, receivableStatus: "partially_paid", balance: 70 }), "ok", "Pix novo com o saldo");
  assert.equal(staleChargeState({ chargeAmount: 40, receivableStatus: "partially_paid", balance: 70 }), "ok", "Pix parcial informado pelo operador");
  assert.equal(staleChargeState({ chargeAmount: 70, receivableStatus: "paid", balance: 0 }), "settled");
  assert.equal(staleChargeState({ chargeAmount: 70.004, receivableStatus: "open", balance: 70 }), "ok", "comparação em centavos");
  const base = { kind: "billing" as const, recentLogs: [], now: Date.parse("2026-12-01T12:00:00Z") };
  const charge = { status: "pending", amount: 150, provider: "asaas", providerChargeId: "pay_1", publicToken: "tok" };
  const stale = evaluateBillingSend({ ...base, receivable: { status: "partially_paid", balance: 70, excludedFromReports: false }, charges: [charge] });
  assert.equal(stale.ok, false);
  assert.match((stale as { error: string }).error, /maior que o saldo atual/);
  const fresh = evaluateBillingSend({ ...base, receivable: { status: "partially_paid", balance: 70, excludedFromReports: false }, charges: [{ ...charge, amount: 70 }] });
  assert.equal(fresh.ok, true);
});

// ------------------------------------------------------------------ frase obrigatória nas mensagens de atraso
test("toda mensagem de atraso traz a frase obrigatória; lembrete antes do vencimento não", () => {
  const sentence = "Caso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem.";
  assert.equal(LATE_PAYMENT_DISCLAIMER, sentence);
  assert.equal(CORE_DISCLAIMER, sentence);
  assert.ok(TEMPLATE_DEFINITIONS.overdue.body.includes(sentence));
  assert.ok(TEMPLATE_DEFINITIONS.suspension_notice.body.includes(sentence));
  assert.ok(!TEMPLATE_DEFINITIONS.due_soon.body.includes(sentence));
  const receivable = { sourceType: "subscription" as const, description: "Assinatura dezembro", dueDate: "2026-12-10" };
  assert.ok(buildBillingMessage({ clientFirstName: "Ana", receivable, amount: 70, today: "2026-12-11" }).endsWith(sentence), "manual em atraso");
  assert.ok(!buildBillingMessage({ clientFirstName: "Ana", receivable, amount: 70, today: "2026-12-10" }).includes(sentence), "no dia do vencimento não é atraso");
  assert.ok(!buildBillingMessage({ clientFirstName: "Ana", receivable, amount: 70 }).includes(sentence));
});

// ------------------------------------------------------------------ WhatsApp automático
const ENV = {
  VERCEL_ENV: "production", WHATSAPP_AUTOMATIC_FINANCE_ENABLED: "true", JORNALIR_NOTIFICATION_TEST_CLASSIFICATION_DONE: "true",
  WHATSAPP_FINANCE_NOTIFICATIONS_SINCE: "2026-12-01", WHATSAPP_TEMPLATE_DUE_SOON: "lembrete_vencimento_ir",
  WHATSAPP_TEMPLATE_OVERDUE: "cobranca_em_atraso_ir", WHATSAPP_TEMPLATE_SUSPENSION_NOTICE: "aviso_suspensao_ir",
} as Record<string, string>;

test("configuração: lembrete 2 dias antes; assinaturas com chave própria desligada por padrão; 1º atraso no dia seguinte", () => {
  const c = readNotificationConfig(ENV);
  assert.equal(c.dueSoonDays, 2);
  assert.equal(c.subscriptionsEnabled, false);
  assert.equal(c.subscriptionOverdueAfterDays, 1);
  assert.equal(c.templates.suspension_notice, "aviso_suspensao_ir");
  assert.equal(readNotificationConfig({ ...ENV, WHATSAPP_SUBSCRIPTION_NOTIFICATIONS_ENABLED: "true" }).subscriptionsEnabled, true);
  assert.equal(readNotificationConfig({}).templates.suspension_notice, null, "sem template aprovado o aviso não existe");
});

test("aviso da véspera: vencimento 10, tolerância 3 -> aviso no dia 13 com suspensão prevista para 14", () => {
  const params = buildTemplateParams("suspension_notice", { name: "Loja X", reference: "Painel LED dez/26", amount: 300, dueDate: "2026-12-10", suspensionDate: "2026-12-14" });
  assert.equal(params.length, 5);
  assert.deepEqual([params[3], params[4]], ["10/12/2026", "14/12/2026"]);
  const config = readNotificationConfig(ENV);
  const rows = planDispatchRows([{
    event_type: "suspension_notice", entity_type: "receivable", entity_id: "11111111-1111-4111-8111-111111111111",
    occurrence: "suspension_notice:2026-12-10", client_id: "22222222-2222-4222-8222-222222222222", client_name: "Loja X",
    whatsapp: "(48) 99111-2222", reference: "Painel LED dez/26", amount: 300, due_date: "2026-12-10", event_date: "2026-12-14",
  }], config);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].template_name, "aviso_suspensao_ir");
  assert.equal(rows[0].params[4], "14/12/2026");
  // SQL: vencimento + tolerância efetiva = hoje, avaliação atual ainda "grace" e serviço não suspenso; data da suspensão = hoje + 1.
  assert.match(MIGRATION, /where e\.due_date \+ s\.grace = p_today/);
  assert.match(MIGRATION, /x\.ev ->> 'state' = 'grace' and \(x\.ev ->> 'oldestDue'\)::date = e\.due_date/);
  assert.match(MIGRATION, /<> 'suspended'/);
  assert.match(MIGRATION, /n\.balance, n\.due_date, p_today \+ 1/);
  // atraso genérico não se repete para título de serviço com suspensão automática
  assert.match(MIGRATION, /and not exists \(select 1 from auto_service s where s\.receivable_id = e\.id\)/);
});

test("assinatura: lembrete e só o 1º aviso de atraso por ocorrência de inadimplência (sem repetição mensal)", () => {
  assert.match(MIGRATION, /select b\.\* from base b where coalesce\(p_include_subscriptions, false\) and b\.source_type = 'subscription'/);
  assert.match(MIGRATION, /from \(select \* from advertising union all select \* from subscription\) e/);
  assert.match(MIGRATION, /'overdue:first'/);
  assert.match(MIGRATION, /and not exists \(select 1 from subscription o\n\s+where o\.client_id = e\.client_id and o\.subscription_id is not distinct from e\.subscription_id\n\s+and o\.due_date < e\.due_date\)/);
  assert.match(MIGRATION, /d\.event_type = 'overdue' and d\.entity_id = e\.id and d\.client_id = e\.client_id\)/);
});

test("ciclo usa a v2 com assinaturas e prazo do 1º atraso, sem enviar nada fora do ambiente de produção", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const rpc: Rpc = async (name, args) => { calls.push({ name, args }); return { data: name === "customer_notification_enqueue" ? 0 : [], error: null }; };
  const send = async () => { throw new Error("não pode enviar"); };
  const config = readNotificationConfig({ ...ENV, WHATSAPP_SUBSCRIPTION_NOTIFICATIONS_ENABLED: "true" });
  const result = await runCustomerNotificationCycle({ rpc, send, config, now: new Date("2026-12-13T12:00:00-03:00"), providerConfigured: true });
  assert.equal(result.status, "ok");
  const v2 = calls.find((c) => c.name === "customer_notification_finance_candidates_v2");
  assert.ok(v2);
  assert.equal(v2.args.p_today, "2026-12-13");
  assert.equal(v2.args.p_due_soon_days, 2);
  assert.equal(v2.args.p_include_subscriptions, true);
  assert.equal(v2.args.p_subscription_overdue_after, 1);
  const off = await runCustomerNotificationCycle({ rpc, send, config: readNotificationConfig({}), now: new Date(), providerConfigured: true });
  assert.equal(off.status, "disabled");
});

// ------------------------------------------------------------------ tolerância
test("tolerância efetiva: acordada na contratação (snapshot finalizado) e, sem ela, o padrão operacional; padrão vira 3 dias", () => {
  assert.match(MIGRATION, /alter column suspension_grace_days set default 3/);
  assert.match(MIGRATION, /where t\.package_id = b\.package_id and t\.confirmed_at is not null/);
  assert.match(MIGRATION, /p\.default_grace_days is not null\) then/, "sem padrão operacional configurado nada liga");
});

// ------------------------------------------------------------------ lembretes internos de saldo parcial
test("lembrete interno: agrupado, com cliente, referência, valor original, recebido, saldo e link; nunca WhatsApp ao cliente", () => {
  assert.equal(PARTIAL_REMINDER_INTERVAL_DAYS, 15);
  assert.equal(partialRemindersEnabled({}), false);
  const text = buildPartialBalanceDigest([
    { receivableId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", clientName: "Ana Souza", reference: "Assinatura dez/26", originalAmount: 150, receivedTotal: 80, balance: 70, dueDate: "2026-12-10", lastReceiptDate: "2026-12-12" },
    { receivableId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", clientName: "Bruno Lima", reference: "Assinatura dez/26", originalAmount: 60, receivedTotal: 20, balance: 40, dueDate: "2026-12-05", lastReceiptDate: "2026-12-05" },
  ]);
  assert.match(text, /2 cobranças com saldo parcial vencido/);
  for (const expected of ["Ana Souza", "Bruno Lima", "Valor original: R$ 150,00", "Total recebido: R$ 80,00", "Saldo devedor: R$ 70,00",
    "/sistema/financeiro/contas-a-receber/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "nenhuma mensagem foi enviada ao cliente"]) {
    assert.ok(text.replace(/ /g, " ").includes(expected), expected);
  }
  // SQL: contagem a partir do último recebimento (ou do vencimento, se posterior), reinicia com novo recebimento e para na quitação.
  assert.match(MIGRATION, /\(\(p_today - greatest\(x\.last_receipt, x\.due_date\)\) \/ p_interval\) as cyc/);
  assert.match(MIGRATION, /'partial_balance:' \|\| y\.id::text \|\| ':' \|\| y\.last_receipt::text \|\| ':' \|\| y\.cyc::text/);
  assert.match(MIGRATION, /v\.status = 'partially_paid' and v\.balance > 0 and v\.total_received > 0/);
  assert.match(MIGRATION, /r\.report_excluded_at is null/);
});

test("ciclo de lembretes: desligado por padrão; ligado reserva no banco e, sem Telegram configurado, fica só no sininho", async () => {
  let called = 0;
  const admin = { rpc: async () => { called += 1; return { data: [], error: null }; } } as never;
  assert.deepEqual(await runPartialBalanceReminderCycle(admin, new Date("2026-12-28T12:00:00-03:00"), {}), { status: "disabled" });
  assert.equal(called, 0);
  const rows = [{ receivable_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", client_name: "Ana", reference: "Assinatura", original_amount: "150.00",
    received_total: "80.00", balance: "70.00", due_date: "2026-12-10", last_receipt_date: "2026-12-12" }];
  const args: unknown[] = [];
  const enabledAdmin = { rpc: async (_name: string, a: unknown) => { args.push(a); return { data: rows, error: null }; } } as never;
  const result = await runPartialBalanceReminderCycle(enabledAdmin, new Date("2026-12-28T12:00:00-03:00"), { FINANCE_PARTIAL_REMINDERS_ENABLED: "true" });
  assert.deepEqual(result, { status: "ok", claimed: 1, telegram: "disabled" });
  assert.deepEqual(args[0], { p_today: "2026-12-28", p_interval: 15, p_limit: 100 });
});
