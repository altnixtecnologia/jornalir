import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFinanceTelegramMessage, competenceLabel, deliverFinanceTelegram, readFinanceTelegramConfig,
  type FinanceTelegramFacts, type FinanceTelegramStore,
} from "../src/lib/notifications/financeTelegram";

const facts = (over: Partial<FinanceTelegramFacts> = {}): FinanceTelegramFacts => ({
  clientName: "Funerária Teste", competencyDate: "2026-10-01", services: ["Painel LED"], amount: 150, dueDate: "2026-11-10",
  paidAt: "2026-11-12T15:30:00Z", paymentMethod: "PIX", remaining: null, receivableId: "11111111-1111-4111-8111-111111111111",
  effectiveAt: null, link: "https://controle.altnix.com.br/sistema/financeiro/contas-a-receber/1", ...over,
});

test("config: desligado por padrão e só liga com flag, token e destino", () => {
  assert.equal(readFinanceTelegramConfig({}).enabled, false);
  assert.equal(readFinanceTelegramConfig({ FINANCE_TELEGRAM_ENABLED: "true" }).enabled, false);
  assert.equal(readFinanceTelegramConfig({ FINANCE_TELEGRAM_ENABLED: "true", FINANCE_TELEGRAM_BOT_TOKEN: "t" }).enabled, false);
  assert.equal(readFinanceTelegramConfig({ FINANCE_TELEGRAM_ENABLED: "false", FINANCE_TELEGRAM_BOT_TOKEN: "t", FINANCE_TELEGRAM_CHAT_ID: "c" }).enabled, false);
  assert.equal(readFinanceTelegramConfig({ FINANCE_TELEGRAM_ENABLED: "true", FINANCE_TELEGRAM_BOT_TOKEN: "t", FINANCE_TELEGRAM_CHAT_ID: "c" }).enabled, true);
});

test("competência vem do dado registrado; sem ela, diz que não está cadastrada (nunca usa vencimento/pagamento)", () => {
  assert.equal(competenceLabel("2026-10-01"), "10/2026");
  assert.equal(competenceLabel(null), "não cadastrada");
  const text = buildFinanceTelegramMessage("payment_paid", facts({ competencyDate: null, dueDate: "2026-11-10", paidAt: "2026-11-12T15:30:00Z" }));
  assert.match(text, /Competência: não cadastrada/);
  assert.doesNotMatch(text, /Competência: 11\/2026/);
});

test("pagamento parcial mostra saldo restante; integral não", () => {
  const partial = buildFinanceTelegramMessage("payment_partial", facts({ amount: 50, remaining: 100 }));
  assert.match(partial, /Pagamento parcial confirmado/);
  assert.match(partial, /Saldo restante: R\$\s?100,00/);
  assert.match(partial, /Forma de pagamento: PIX/);
  assert.match(partial, /Pagamento confirmado em: /);
  const paid = buildFinanceTelegramMessage("payment_paid", facts());
  assert.match(paid, /integralmente confirmado/);
  assert.doesNotMatch(paid, /Saldo restante/);
  assert.match(paid, /Registro: https:\/\/controle\.altnix\.com\.br\/sistema\/financeiro\/contas-a-receber\/1/);
});

test("vencido mostra vencimento e valor em aberto; suspensão/restabelecimento não inventam competência nem valor", () => {
  const overdue = buildFinanceTelegramMessage("overdue", facts({ paidAt: null, paymentMethod: null }));
  assert.match(overdue, /Pagamento vencido/);
  assert.match(overdue, /Vencimento: 10\/11\/2026/);
  assert.match(overdue, /Valor em aberto:/);
  assert.doesNotMatch(overdue, /Forma de pagamento|Pagamento confirmado em/);
  for (const event of ["service_suspended", "service_restored"] as const) {
    const text = buildFinanceTelegramMessage(event, facts({ competencyDate: null, amount: null, dueDate: null, paidAt: null, paymentMethod: null, effectiveAt: "2026-11-20T12:00:00Z" }));
    assert.doesNotMatch(text, /Competência|Valor|Vencimento/);
    assert.match(text, /Serviço: Painel LED/);
    assert.match(text, /Efetivado em: /);
  }
});

test("sem serviço registrado: não inventa o serviço", () => {
  assert.match(buildFinanceTelegramMessage("overdue", facts({ services: [] })), /Serviço: Serviço não identificado/);
});

function memoryStore(): { store: FinanceTelegramStore; rows: Map<string, string> } {
  const rows = new Map<string, string>();
  return {
    rows,
    store: {
      async claim(row) { if (rows.has(row.eventKey)) return false; rows.set(row.eventKey, "sending"); return true; },
      async finish(key, status) { rows.set(key, status); },
    },
  };
}
const enabled = { enabled: true, token: "TOKEN", chatId: "CHAT" };
const okFetch = (calls: string[]): typeof fetch => (async (url: unknown, init?: RequestInit) => {
  calls.push(String(url) + "|" + String(init?.body));
  return new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }), { status: 200 });
}) as typeof fetch;

test("entrega: desativado não envia; duplicado não reenvia; sucesso registra", async () => {
  const calls: string[] = [];
  const { store, rows } = memoryStore();
  const base = { store, event: "payment_paid" as const, eventKey: "payment:abc", entityType: "payment_charge", entityId: "x", text: "oi", fetchImpl: okFetch(calls) };
  assert.equal(await deliverFinanceTelegram({ ...base, config: { enabled: false, token: "", chatId: "" } }), "disabled");
  assert.equal(calls.length, 0);
  assert.equal(await deliverFinanceTelegram({ ...base, config: enabled }), "sent");
  assert.equal(await deliverFinanceTelegram({ ...base, config: enabled }), "duplicate");
  assert.equal(calls.length, 1);
  assert.match(calls[0], /api\.telegram\.org\/botTOKEN\/sendMessage/);
  assert.equal(rows.get("payment:abc"), "sent");
});

test("entrega: 4xx é falha definitiva; 5xx/timeout é incerto; nunca lança", async () => {
  const failing = (status: number): typeof fetch => (async () => new Response("{}", { status })) as typeof fetch;
  const run = async (fetchImpl: typeof fetch, key: string) => {
    const { store } = memoryStore();
    return deliverFinanceTelegram({ config: enabled, store, event: "overdue", eventKey: key, entityType: "receivable", entityId: "x", text: "t", fetchImpl });
  };
  assert.equal(await run(failing(400), "a"), "failed");
  assert.equal(await run(failing(502), "b"), "uncertain");
  assert.equal(await run((async () => { throw new Error("rede"); }) as typeof fetch, "c"), "uncertain");
  const brokenStore: FinanceTelegramStore = { async claim() { throw new Error("db"); }, async finish() {} };
  assert.equal(await deliverFinanceTelegram({ config: enabled, store: brokenStore, event: "overdue", eventKey: "d", entityType: "receivable", entityId: "x", text: "t" }), "failed");
});
