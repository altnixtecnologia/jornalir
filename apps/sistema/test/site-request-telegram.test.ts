import assert from "node:assert/strict";
import test from "node:test";
import { buildSiteRequestMessage, flushSiteRequestTelegram, readSiteRequestTelegramConfig, type SiteRequestRow, type SiteRequestStore } from "../src/lib/notifications/siteRequestTelegram";

const row = (over: Partial<SiteRequestRow> = {}): SiteRequestRow => ({
  request_id: "r1", request_type: "mixed", name: "Maria", company: "Padaria Sol", city: "Santa Rosa do Sul", source: "site", created_at: "2026-11-20T15:05:00Z", ...over,
});

test("config: exige flag própria, token e grupo da agenda", () => {
  assert.equal(readSiteRequestTelegramConfig({}).enabled, false);
  assert.equal(readSiteRequestTelegramConfig({ AGENDA_TELEGRAM_BOT_TOKEN: "t", AGENDA_TELEGRAM_GROUP_CHAT_ID: "g" }).enabled, false);
  assert.equal(readSiteRequestTelegramConfig({ SITE_REQUEST_TELEGRAM_ENABLED: "true", AGENDA_TELEGRAM_BOT_TOKEN: "t", AGENDA_TELEGRAM_GROUP_CHAT_ID: "g" }).enabled, true);
});

test("mensagem traz tipo, cliente, origem, data/hora e link; não inventa campos ausentes", () => {
  const text = buildSiteRequestMessage(row());
  assert.match(text, /Contratação combinada/);
  assert.match(text, /Cliente: Maria \(Padaria Sol\)/);
  assert.match(text, /Origem: Portal público \(site\)/);
  assert.match(text, /Recebida em: 20\/11\/2026/);
  assert.match(text, /Abrir: https:\/\/controle\.altnix\.com\.br\/sistema\/publicidade\/solicitacoes/);
  const bare = buildSiteRequestMessage(row({ request_type: "subscription", company: null, city: null }));
  assert.match(bare, /Assinatura do jornal/);
  assert.doesNotMatch(bare, /Cidade:/);
  assert.match(bare, /Cliente: Maria\n/);
});

function store(rows: SiteRequestRow[]): { store: SiteRequestStore; done: Record<string, string> } {
  const done: Record<string, string> = {};
  let handed = false;
  return { done, store: { async claim() { if (handed) return []; handed = true; return rows; }, async finish(id, status) { done[id] = status; } } };
}
const config = { enabled: true, token: "T", chatId: "G" };

test("desligado não reivindica nem envia", async () => {
  let called = false;
  const s: SiteRequestStore = { async claim() { called = true; return []; }, async finish() {} };
  assert.equal((await flushSiteRequestTelegram({ enabled: false, token: "", chatId: "" }, s)).status, "disabled");
  assert.equal(called, false);
});

test("envia uma vez por solicitação reivindicada; 4xx falha, 5xx é incerto", async () => {
  const ok = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }), { status: 200 })) as typeof fetch;
  const a = store([row(), row({ request_id: "r2" })]);
  const result = await flushSiteRequestTelegram(config, a.store, ok);
  assert.deepEqual([result.sent, result.failed, result.uncertain], [2, 0, 0]);
  const b = store([row()]);
  await flushSiteRequestTelegram(config, b.store, (async () => new Response("{}", { status: 400 })) as typeof fetch);
  assert.equal(b.done.r1, "failed");
  const c = store([row()]);
  await flushSiteRequestTelegram(config, c.store, (async () => new Response("{}", { status: 503 })) as typeof fetch);
  assert.equal(c.done.r1, "uncertain");
});

test("falha do banco nunca lança", async () => {
  const broken: SiteRequestStore = { async claim() { throw new Error("db"); }, async finish() {} };
  assert.equal((await flushSiteRequestTelegram(config, broken)).status, "error");
});
