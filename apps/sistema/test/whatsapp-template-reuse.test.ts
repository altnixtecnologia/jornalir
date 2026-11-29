import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readNotificationConfig, reuseProfileFor } from "../src/lib/notifications/whatsappTemplates";
import { planDispatchRows, type FinanceCandidate } from "../src/lib/notifications/notificationDispatcher";

// Reuso do modelo JÁ APROVADO `fatura_disponivel` (5 variáveis) para "nova obrigação".
const env = {
  VERCEL_ENV: "production", WHATSAPP_AUTOMATIC_FINANCE_ENABLED: "true", JORNALIR_NOTIFICATION_TEST_CLASSIFICATION_DONE: "true",
  WHATSAPP_FINANCE_NOTIFICATIONS_SINCE: "2026-12-01", WHATSAPP_TEMPLATE_NEW_OBLIGATION: "fatura_disponivel",
} as Record<string, string>;

const cand = (over: Partial<FinanceCandidate> = {}): FinanceCandidate => ({
  event_type: "new_obligation", entity_type: "receivable", entity_id: randomUUID(), occurrence: "created", client_id: randomUUID(),
  client_name: "Padaria Central Ltda", whatsapp: "48991112222", reference: "Agosto/2026", amount: 150, due_date: "2026-08-20", event_date: null, ...over,
});

test("nova obrigação com fatura_disponivel envia as 5 variáveis na ordem do modelo aprovado", () => {
  const cfg = readNotificationConfig(env);
  assert.equal(cfg.templates.new_obligation, "fatura_disponivel");
  const [row] = planDispatchRows([cand()], cfg);
  assert.equal(row.status, "pending");
  assert.equal(row.template_name, "fatura_disponivel");
  assert.equal(row.params.length, 5);
  assert.equal(row.params[0], "Padaria");
  assert.equal(row.params[1], "Agosto/2026");
  assert.match(row.params[2], /150,00/);
  assert.equal(row.params[3], "20/08/2026");
  assert.equal(row.params[4], "https://cliente.altnix.com.br");
});

test("só a combinação semanticamente exata tem perfil de reuso; lembrete/atraso/recibo seguem exigindo modelos novos", () => {
  assert.ok(reuseProfileFor("new_obligation", "fatura_disponivel"));
  assert.equal(reuseProfileFor("due_soon", "lembrete_vencimento"), null); // texto aprovado: "vence hoje"
  assert.equal(reuseProfileFor("overdue", "aviso_atraso"), null); // texto aprovado afirma suspensão
  assert.equal(reuseProfileFor("receipt_available", "pagamento_confirmado"), null); // confirma pagamento, não entrega recibo
  // com o nome proposto original o comportamento anterior (4 variáveis) permanece
  const cfg = readNotificationConfig({ ...env, WHATSAPP_TEMPLATE_NEW_OBLIGATION: "nova_cobranca_ir" });
  const [row] = planDispatchRows([cand()], cfg);
  assert.equal(row.params.length, 4);
});

test("sem WhatsApp válido continua sem envio e sem troca de telefone, também no reuso", () => {
  const cfg = readNotificationConfig(env);
  const [row] = planDispatchRows([cand({ whatsapp: null })], cfg);
  assert.equal(row.status, "skipped");
  assert.equal(row.to_phone, null);
});
