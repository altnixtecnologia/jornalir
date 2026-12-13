import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  sendFiscalEmail, isNfseEmailConfigured, nfseSender,
  EmailOutcomeUncertainError, EmailRejectedByProviderError,
} from "../src/lib/nfse/brevoDelivery";
import { sendBrevoEmail, parseSender, normalizeMessageId } from "../src/lib/email/brevo";

// Simulacao 100% local: fetch substituido, credenciais ficticias, NADA sai da maquina.
const realFetch = globalThis.fetch;
const saved = { key: process.env.BREVO_API_KEY, from: process.env.NFSE_EMAIL_FROM };
type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
const ok = () => new Response(JSON.stringify({ messageId: "<202612120001.abc@smtp-relay.mailin.fr>" }), { status: 201 });
let reply: () => Promise<Response> = async () => ok();
beforeEach(() => {
  calls = []; reply = async () => ok();
  process.env.BREVO_API_KEY = "xkeysib-FAKE_KEY_FOR_SIMULATION_ONLY";
  process.env.NFSE_EMAIL_FROM = "Jornal Informativo Regional - NFS-e <nfse@altnix.com.br>";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(url), init: init ?? {} }); return reply(); }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (saved.key === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = saved.key;
  if (saved.from === undefined) delete process.env.NFSE_EMAIL_FROM; else process.env.NFSE_EMAIL_FROM = saved.from;
});
const pdf = Buffer.from("%PDF-1.4 ficticio\n%%EOF\n", "latin1");
const xml = Buffer.from('<?xml version="1.0"?><Teste>ficticio</Teste>', "utf8");
const input = (over: Record<string, unknown> = {}) => ({
  attemptId: "11111111-1111-4111-8111-111111111111", to: "autorizado@example.com", noteNumber: "123",
  attachments: [
    { filename: "DANFSe-123.pdf", contentType: "application/pdf" as const, bytes: pdf },
    { filename: "NFS-e-123.xml", contentType: "application/xml" as const, bytes: xml },
  ], ...over,
});
const rejects = (p: Promise<unknown>, type: new (...a: never[]) => Error) => assert.rejects(p, (e) => e instanceof type);

test("1/8 payload valido: endpoint, api-key, remetente normalizado, anexos PDF+XML em base64, sem Idempotency-Key", async () => {
  const out = await sendFiscalEmail(input());
  assert.equal(out.providerMessageId, "202612120001.abc@smtp-relay.mailin.fr");   // sem colchetes
  const { url, init } = calls[0]; assert.equal(calls.length, 1);
  assert.equal(url, "https://api.brevo.com/v3/smtp/email"); assert.equal(init.method, "POST");
  const h = init.headers as Record<string, string>;
  assert.equal(h["api-key"], "xkeysib-FAKE_KEY_FOR_SIMULATION_ONLY"); assert.equal(h["Content-Type"], "application/json"); assert.equal(h["Accept"], "application/json");
  assert.equal(h["Authorization"], undefined);
  const body = JSON.parse(String(init.body));
  assert.deepEqual(body.sender, { email: "nfse@altnix.com.br", name: "Jornal Informativo Regional - NFS-e" });
  assert.deepEqual(body.to, [{ email: "autorizado@example.com", contactPixelTrackingConsent: false }]);
  assert.match(body.subject, /NFS-e nº 123/);
  assert.equal(body.attachment.length, 2);
  const by = Object.fromEntries(body.attachment.map((a: { name: string }) => [a.name, a]));
  assert.ok(Buffer.from(by["DANFSe-123.pdf"].content, "base64").equals(pdf));
  assert.ok(Buffer.from(by["NFS-e-123.xml"].content, "base64").equals(xml));
  assert.doesNotMatch(String(init.body), /FAKE_KEY/); assert.doesNotMatch(String(init.body), /https?:\/\/[^"]*r2\./);
});
test("2 remetente invalido/ausente: nao configurado e rejeitado sem chamar o provedor", async () => {
  process.env.NFSE_EMAIL_FROM = "isto-nao-e-email";
  assert.equal(nfseSender(), null); assert.equal(isNfseEmailConfigured(), false);
  await rejects(sendFiscalEmail(input()), EmailRejectedByProviderError);
  process.env.NFSE_EMAIL_FROM = "nfse@altnix.com.br";
  assert.deepEqual(nfseSender(), { email: "nfse@altnix.com.br", name: "Jornal Informativo Regional - NFS-e" });
  assert.deepEqual(parseSender('"Nome" <A@B.com>'), { email: "a@b.com", name: "Nome" });
  assert.equal(calls.length, 0);
});
test("3 credencial ausente: falha controlada, nunca envio simulado", async () => {
  delete process.env.BREVO_API_KEY;
  assert.equal(isNfseEmailConfigured(), false);
  await rejects(sendFiscalEmail(input()), EmailRejectedByProviderError);
  assert.equal(calls.length, 0);
  const r = await sendBrevoEmail({ sender: { email: "a@b.com" }, to: [{ email: "c@d.com" }], subject: "s", textContent: "t" }, { apiKey: "" });
  assert.deepEqual(r, { ok: false, kind: "not_configured", retryable: false });
});
test("validacoes locais: sem PDF, sem XML, destinatario invalido/injetado => rejeita sem chamar o provedor", async () => {
  await rejects(sendFiscalEmail(input({ attachments: [{ filename: "a.xml", contentType: "application/xml", bytes: xml }] })), EmailRejectedByProviderError);
  await rejects(sendFiscalEmail(input({ attachments: [{ filename: "a.pdf", contentType: "application/pdf", bytes: pdf }] })), EmailRejectedByProviderError);
  await rejects(sendFiscalEmail(input({ to: "isto-nao-e-email" })), EmailRejectedByProviderError);
  await rejects(sendFiscalEmail(input({ to: "a@b.com\r\nBcc: x@y.com" })), EmailRejectedByProviderError);
  assert.equal(calls.length, 0);
});
test("8 anexo: extensao fora da lista ou acima do limite => rejeitado localmente", async () => {
  await rejects(sendFiscalEmail(input({ attachments: [
    { filename: "x.exe", contentType: "application/pdf", bytes: pdf }, { filename: "n.xml", contentType: "application/xml", bytes: xml }] })), EmailRejectedByProviderError);
  await rejects(sendFiscalEmail(input({ attachments: [
    { filename: "grande.pdf", contentType: "application/pdf", bytes: Buffer.alloc(13 * 1024 * 1024, 1) }, { filename: "n.xml", contentType: "application/xml", bytes: xml }] })), EmailRejectedByProviderError);
  assert.equal(calls.length, 0);
});
test("anexos: PDF de 10 MB (limite do contrato) e valido; total acima do limite configuravel e rejeitado; env respeita 1..14 MiB", async () => {
  const big = Buffer.alloc(10 * 1024 * 1024, 7);
  await sendFiscalEmail(input({ attachments: [{ filename: "c.pdf", contentType: "application/pdf", bytes: big }, { filename: "n.xml", contentType: "application/xml", bytes: xml }] }));
  assert.equal(calls.length, 1);
  await rejects(sendFiscalEmail(input({ attachments: [{ filename: "c.pdf", contentType: "application/pdf", bytes: big }, { filename: "d.pdf", contentType: "application/pdf", bytes: Buffer.alloc(3 * 1024 * 1024, 1) }, { filename: "n.xml", contentType: "application/xml", bytes: xml }] })), EmailRejectedByProviderError);
  assert.equal(calls.length, 1);
  const { brevoAttachmentsLimit } = await import("../src/lib/email/brevo");
  assert.equal(brevoAttachmentsLimit({}), 12 * 1024 * 1024);
  assert.equal(brevoAttachmentsLimit({ BREVO_MAX_ATTACHMENTS_BYTES: "999999999" }), 14 * 1024 * 1024);
  assert.equal(brevoAttachmentsLimit({ BREVO_MAX_ATTACHMENTS_BYTES: "10" }), 1024 * 1024);
  assert.equal(brevoAttachmentsLimit({ BREVO_MAX_ATTACHMENTS_BYTES: "abc" }), 12 * 1024 * 1024);
});
test("4/5/6/7 classificacao: 400/401/403/422 = rejeitado; 429/5xx/rede/timeout/JSON ruim/sem id = INCERTO", async () => {
  for (const status of [400, 401, 403, 422]) { reply = async () => new Response("{}", { status }); await rejects(sendFiscalEmail(input()), EmailRejectedByProviderError); }
  for (const status of [429, 500, 502, 503]) { reply = async () => new Response("{}", { status }); await rejects(sendFiscalEmail(input()), EmailOutcomeUncertainError); }
  reply = async () => { throw new TypeError("fetch failed"); };
  await rejects(sendFiscalEmail(input()), EmailOutcomeUncertainError);
  reply = async () => new Response("nao e json", { status: 201 });
  await rejects(sendFiscalEmail(input()), EmailOutcomeUncertainError);
  reply = async () => new Response("{}", { status: 201 });
  await rejects(sendFiscalEmail(input()), EmailOutcomeUncertainError);
});
test("timeout real: AbortSignal => ambiguo (sem reenvio automatico: 1 unica chamada)", async () => {
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => new Promise((_res, rej) => {
    calls.push({ url: "", init: init ?? {} }); init?.signal?.addEventListener("abort", () => rej(new DOMException("abort", "AbortError")));
  })) as typeof fetch;
  const r = await sendBrevoEmail({ sender: { email: "a@b.com" }, to: [{ email: "c@d.com" }], subject: "s", textContent: "t" }, { apiKey: "k", timeoutMs: 20 });
  assert.equal(r.ok, false); assert.equal((r as { kind: string }).kind, "ambiguous"); assert.equal((r as { retryable: boolean }).retryable, false);
  assert.equal(calls.length, 1);
});
test("429 informa Retry-After; erros nao vazam chave, destinatario nem anexos", async () => {
  reply = async () => new Response(JSON.stringify({ code: "too_many_requests", message: "autorizado@example.com xkeysib-FAKE" }), { status: 429, headers: { "retry-after": "30" } });
  const r = await sendBrevoEmail({ sender: { email: "a@b.com" }, to: [{ email: "c@d.com" }], subject: "s", textContent: "t" }, { apiKey: "k" });
  assert.equal((r as { retryAfterSeconds?: number }).retryAfterSeconds, 30); assert.doesNotMatch(JSON.stringify(r), /autorizado@|FAKE/);
  reply = async () => new Response(JSON.stringify({ message: "xkeysib-FAKE autorizado@example.com" }), { status: 401 });
  await assert.rejects(sendFiscalEmail(input()), (e: Error) => e instanceof EmailRejectedByProviderError && !/FAKE|autorizado@|ficticio|PDF-1/.test(e.message));
});
test("9 dedup duravel preservado: worker so envia tentativa reivindicada (queued->processing) e nunca repete 'processing'", () => {
  const w = readFileSync(new URL("../src/lib/nfse/deliveryWorker.ts", import.meta.url), "utf8");
  assert.match(w, /\.eq\("id",row\.id\)\.eq\("status","queued"\)/);
  assert.match(w, /provider:NFSE_EMAIL_PROVIDER/); assert.doesNotMatch(w, /provider:"resend"/);
  const d = readFileSync(new URL("../src/lib/nfse/brevoDelivery.ts", import.meta.url), "utf8");
  assert.doesNotMatch(d, /api\.resend\.com|process\.env\.RESEND/);
});
test("normalizeMessageId e contrato de envio de assinaturas (Brevo, sem Resend, gate preservado)", () => {
  assert.equal(normalizeMessageId("<ABC@x>"), "abc@x");
  const f = readFileSync(new URL("../src/lib/signatures/finalDelivery.ts", import.meta.url), "utf8");
  assert.match(f, /sendBrevoEmail/); assert.match(f, /BREVO_API_KEY/); assert.match(f, /SIGNATURE_EMAIL_FROM/);
  assert.doesNotMatch(f, /api\.resend\.com|SIGNATURE_EMAIL_API_KEY/);
  assert.match(f, /SIGNATURE_DELIVERY_ENABLED === "true"/);
  assert.match(f, /finish_contract_signature_delivery/);
});
