import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { handleRequest } from "../src/index.mjs";

const ID = "9f2a3b10-0000-4000-8000-000000000776";
const PDF = new Uint8Array(4 * 1024 * 1024).fill(7);

function env(overrides = {}) {
  const object = {
    size: PDF.byteLength,
    httpEtag: '"abc"',
    uploaded: new Date("2026-11-05T10:00:00Z"),
    httpMetadata: { contentType: "application/pdf" },
  };
  return {
    DELIVERY_ENABLED: "true",
    ALLOWED_ORIGINS: "https://jornalir.com.br,http://localhost:3000",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "anon",
    EDITIONS: {
      head: async (key) => key === "edicoes/776.pdf" ? object : null,
      get: async (_key, options) => {
        const requested = options?.range;
        const length = requested?.suffix
          ? Math.min(requested.suffix, PDF.byteLength)
          : Math.min(requested?.length ?? PDF.byteLength, PDF.byteLength - (requested?.offset ?? 0));
        const offset = requested?.suffix ? PDF.byteLength - length : requested?.offset ?? 0;
        return { ...object, range: requested ? { offset, length } : undefined, body: new Blob([PDF.slice(offset, offset + length)]).stream() };
      },
    },
    ...overrides,
  };
}

function released(overrides = {}) {
  return [{ id: ID, active: true, available_at: "2026-11-05T10:00:00Z", archive_provider: "r2", pdf_r2_key: "edicoes/776.pdf", cover_r2_key: "capas/776.webp", edition_number: 776, ...overrides }];
}

function request(path = `/editions/${ID}/pdf`, init = {}) {
  return new Request(`https://midia.jornalir.com.br${path}`, init);
}

test("entrega Range direto pelo binding R2, com CORS restrito", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(released()));
  const result = await handleRequest(request(undefined, { headers: { Range: "bytes=0-262143", Origin: "https://jornalir.com.br" } }), env());
  assert.equal(result.status, 206);
  assert.equal(result.headers.get("Content-Range"), `bytes 0-262143/${PDF.byteLength}`);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"), "https://jornalir.com.br");
  assert.equal((await result.arrayBuffer()).byteLength, 262144);
});

test("leitura comum usa um GET R2, sem HEAD duplicado", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(released()));
  let headCalls = 0;
  let getCalls = 0;
  const configured = env();
  const originalHead = configured.EDITIONS.head;
  const originalGet = configured.EDITIONS.get;
  configured.EDITIONS.head = async (...args) => { headCalls += 1; return originalHead(...args); };
  configured.EDITIONS.get = async (...args) => { getCalls += 1; return originalGet(...args); };
  const result = await handleRequest(request(undefined, { headers: { Range: "bytes=0-262143" } }), configured);
  assert.equal(result.status, 206);
  assert.equal(headCalls, 0);
  assert.equal(getCalls, 1);
});

test("retirada, agendamento futuro e item inativo não expõem chave nem bytes", async (t) => {
  for (const row of [released({ active: false }), released({ available_at: "2099-01-01T00:00:00Z" }), []]) {
    t.mock.method(globalThis, "fetch", async () => Response.json(row));
    const result = await handleRequest(request(), env());
    assert.equal(result.status, 404);
    t.mock.restoreAll();
  }
});

test("kill switch e limitador interrompem somente a entrega do acervo", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(released()));
  assert.equal((await handleRequest(request(), env({ DELIVERY_ENABLED: "false" }))).status, 503);
  assert.equal((await handleRequest(request(), env({ RATE_LIMITER: { limit: async () => ({ success: false }) } }))).status, 429);
  assert.equal((await handleRequest(request(), env({ RATE_LIMITER_REQUIRED: "true" }))).status, 503);
});

test("captura administrativa exige token, tem kill switch próprio e não libera o público retirado", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(released({ active: false })));
  const secret = "segredo-local-com-mais-de-trinta-e-dois-caracteres";
  const expires = Math.floor(Date.now() / 1000) + 300;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(secret).digest(), iv);
  cipher.setAAD(Buffer.from(`${ID}.${expires}`, "utf8"));
  const encrypted = Buffer.concat([cipher.update("edicoes/776.pdf", "utf8"), cipher.final(), cipher.getAuthTag()]);
  const token = Buffer.concat([iv, encrypted]).toString("base64url");
  const path = `/admin/editions/${ID}/pdf?expires=${expires}&token=${token}`;
  const configured = env({ ADMIN_DELIVERY_ENABLED: "true", ADMIN_DELIVERY_SECRET: secret });
  assert.equal((await handleRequest(request(path), configured)).status, 200);
  assert.equal((await handleRequest(request(path), env({ ADMIN_DELIVERY_ENABLED: "false", ADMIN_DELIVERY_SECRET: secret }))).status, 503);
  assert.equal((await handleRequest(request(`/admin/editions/${ID}/pdf?expires=${expires}&token=invalido`), configured)).status, 404);
  assert.equal((await handleRequest(request(), configured)).status, 404);
});

test("ETag reabre sem transferir bytes e HEAD informa tamanho", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(released()));
  const cached = await handleRequest(request(undefined, { headers: { "If-None-Match": '"abc"' } }), env());
  assert.equal(cached.status, 304);
  assert.equal((await cached.arrayBuffer()).byteLength, 0);
  const head = await handleRequest(request(undefined, { method: "HEAD" }), env());
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), String(PDF.byteLength));
});

test("range múltiplo é recusado e range grande é limitado a 2 MiB", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json(released()));
  assert.equal((await handleRequest(request(undefined, { headers: { Range: "bytes=0-1,4-5" } }), env())).status, 416);
  const limited = await handleRequest(request(undefined, { headers: { Range: "bytes=0-4194303" } }), env());
  assert.equal(limited.status, 206);
  assert.equal((await limited.arrayBuffer()).byteLength, 2 * 1024 * 1024);
});

test("preflight rejeita origem estranha e aceita somente a lista configurada", async () => {
  assert.equal((await handleRequest(request(undefined, { method: "OPTIONS", headers: { Origin: "https://evil.example" } }), env())).status, 403);
  const allowed = await handleRequest(request(undefined, { method: "OPTIONS", headers: { Origin: "https://jornalir.com.br" } }), env());
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://jornalir.com.br");
});
