import test from "node:test";
import assert from "node:assert/strict";

process.env.ANALYZER_INGEST_URL = "https://hub.invalid/api/analyzer/ingest";
process.env.ANALYZER_SYSTEM = "portal";
process.env.ANALYZER_INGEST_SECRET = "x".repeat(40);

async function run(status: number, body: unknown, op: string) {
  const { withRemoteAnalyzer } = await import("../src/lib/analyzer/remote-client");
  let posts = 0;
  (globalThis as { fetch: unknown }).fetch = async () => { posts += 1; return new Response("{}", { status: 200 }); };
  const handler = withRemoteAnalyzer({ module: "financeiro", operation: op }, async () => Response.json(body, { status }));
  const response = await handler(new Request("https://x.invalid/"));
  assert.equal(response.status, status, "a resposta nunca muda");
  assert.deepEqual(await response.json(), body, "o corpo continua legivel apos a observacao");
  return posts;
}

test("503 de funcionalidade desativada de proposito nao gera incidente", async () => {
  assert.equal(await run(503, { error: "Conciliação financeira não ativada." }, "a"), 0);
  assert.equal(await run(503, { error: "Pagamento central não ativado.", code: "payment_disabled" }, "b"), 0);
  assert.equal(await run(503, { error: "Integração de clientes desativada." }, "c"), 0);
  assert.equal(await run(503, { error: "Integração Jornal IR–Altnix ainda não autorizada para ativação." }, "d"), 0);
});

test("503 de indisponibilidade real continua registrado", async () => {
  assert.equal(await run(503, { error: "Consulta temporariamente indisponível.", code: "unavailable" }, "e"), 1);
  assert.equal(await run(503, { error: "Conciliação temporariamente indisponível." }, "f"), 1);
  assert.equal(await run(503, "texto", "g"), 1);
});

test("500 continua sempre registrado", async () => {
  assert.equal(await run(500, { error: "não ativada" }, "h"), 1);
});
