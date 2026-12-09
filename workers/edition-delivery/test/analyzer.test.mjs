import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { classify, observe, reportWorkerIssue } from "../src/analyzer.mjs";
import worker from "../src/index.mjs";

const SECRET = "s".repeat(40);
test("classificacao: so 5xx e rejeicao administrativa sao incidentes", () => {
  assert.equal(classify(200, "/editions/x/pdf"), null);
  assert.equal(classify(404, "/editions/x/pdf"), null);
  assert.equal(classify(429, "/editions/x/pdf"), null);
  assert.equal(classify(416, "/editions/x/pdf"), null);
  assert.equal(classify(403, "/editions/x/pdf"), null);
  assert.equal(classify(502, "/editions/x/pdf").severity, "high");
  assert.equal(classify(403, "/admin/editions/x/pdf").errorCode, "admin_capability_rejected");
});
test("desligado por padrao: sem variaveis nao ha envio", async () => {
  let calls = 0; const original = globalThis.fetch; globalThis.fetch = async () => { calls += 1; return new Response("{}"); };
  try { assert.equal(await reportWorkerIssue({}, { severity: "high", errorCode: "http_502", operation: "pdf-publico", message: "x" }), false); } finally { globalThis.fetch = original; }
  assert.equal(calls, 0);
});
test("envio assinado, deduplicado e sem segredo no corpo", async () => {
  const seen = []; const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push({ url, init }); return new Response("{}", { status: 200 }); };
  try {
    const env = { ANALYZER_INGEST_URL: "https://hub.example/api/analyzer/ingest", ANALYZER_INGEST_SECRET: SECRET };
    const issue = { severity: "high", errorCode: "http_503", operation: "pdf-publico", message: "Entrega de PDF respondeu 503" };
    assert.equal(await reportWorkerIssue(env, issue, 1_000_000_000_000), true);
    assert.equal(await reportWorkerIssue(env, issue, 1_000_000_010_000), false); // dedupe
    assert.equal(seen.length, 1);
    const { init } = seen[0];
    const expected = createHmac("sha256", SECRET).update(init.headers["x-analyzer-timestamp"] + "." + init.body).digest("hex");
    assert.equal(init.headers["x-analyzer-signature"], expected);
    assert.equal(init.headers["x-analyzer-system"], "worker");
    assert.ok(!init.body.includes(SECRET));
  } finally { globalThis.fetch = original; }
});
test("falha do Analyzer nunca altera nem atrasa a resposta", async () => {
  const original = globalThis.fetch; globalThis.fetch = async () => { throw new Error("hub fora do ar"); };
  try {
    const env = { ANALYZER_INGEST_URL: "https://hub.example/x", ANALYZER_INGEST_SECRET: SECRET };
    const response = new Response("erro", { status: 502 });
    const out = observe(new Request("https://w.example/editions/x/pdf"), env, { waitUntil() { throw new Error("ctx quebrado"); } }, response);
    assert.equal(out, response);
  } finally { globalThis.fetch = original; }
  assert.equal(typeof worker.fetch, "function");
});

test("503 por chave de entrega desligada de proposito nao e incidente; 503 real continua", () => {
  assert.equal(classify(503, "/editions/x/pdf", { DELIVERY_ENABLED: "false" }), null);
  assert.equal(classify(503, "/editions/x/pdf", {}), null);
  assert.equal(classify(503, "/admin/editions/x/pdf", { ADMIN_DELIVERY_ENABLED: "false", DELIVERY_ENABLED: "true" }), null);
  assert.equal(classify(503, "/editions/x/pdf", { DELIVERY_ENABLED: "true" }).errorCode, "http_503");
  assert.equal(classify(503, "/admin/editions/x/pdf", { ADMIN_DELIVERY_ENABLED: "true" }).operation, "pdf-admin");
  assert.equal(classify(500, "/editions/x/pdf", { DELIVERY_ENABLED: "false" }).errorCode, "http_500");
});
