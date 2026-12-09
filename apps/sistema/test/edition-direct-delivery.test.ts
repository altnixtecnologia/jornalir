import test from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createHash } from "node:crypto";
import {
  createAdminEditionDirectUrl,
  handleEditionDirectDeliveryRequest,
  isAdminEditionLegacyProxyEnabled,
  type EditionDirectDeliveryDeps,
} from "../src/lib/editorial/editionDirectDelivery";

const ID = "9f2a3b10-0000-4000-8000-000000000776";
const SECRET = "segredo-local-com-mais-de-trinta-e-dois-caracteres";

function deps(overrides: Partial<EditionDirectDeliveryDeps> = {}): EditionDirectDeliveryDeps {
  return {
    checkPermission: async () => null,
    lookupEdition: async () => ({ archiveProvider: "r2", pdfR2Key: "jornal-online/2026/edicao-0776.pdf" }),
    baseUrl: "https://midia.jornalir.com.br",
    secret: SECRET,
    tokenTtlSeconds: 300,
    nowSeconds: 1_800_000_000,
    ...overrides,
  };
}

test("gera URL temporária autenticada sem expor a chave R2", () => {
  const objectKey = "jornal-online/2026/edicao-0776.pdf";
  const urlValue = createAdminEditionDirectUrl({ editionId: ID, objectKey, ...deps() });
  assert.ok(urlValue);
  const url = new URL(urlValue);
  const expires = Number(url.searchParams.get("expires"));
  const payload = Buffer.from(url.searchParams.get("token")!, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", createHash("sha256").update(SECRET).digest(), payload.subarray(0, 12));
  decipher.setAAD(Buffer.from(`${ID}.${expires}`, "utf8"));
  decipher.setAuthTag(payload.subarray(payload.length - 16));
  const decrypted = Buffer.concat([decipher.update(payload.subarray(12, payload.length - 16)), decipher.final()]).toString("utf8");
  assert.equal(url.pathname, `/admin/editions/${ID}/pdf`);
  assert.equal(decrypted, objectKey);
  assert.doesNotMatch(url.toString(), /jornal-online|edicao-0776/);
});

test("endpoint retorna só a URL e falha fechado sem configuração", async () => {
  const result = await handleEditionDirectDeliveryRequest(ID, "json", deps());
  assert.equal(result.status, 200);
  const body = await result.json() as { url: string };
  assert.match(body.url, /^https:\/\/midia\.jornalir\.com\.br\/admin\//);

  const unavailable = await handleEditionDirectDeliveryRequest(ID, "json", deps({ secret: "curto" }));
  assert.equal(unavailable.status, 503);
});

test("permissão administrativa é verificada antes de emitir a capacidade", async () => {
  let lookedUp = false;
  const denied = await handleEditionDirectDeliveryRequest(ID, "json", deps({
    checkPermission: async () => "Sem permissão.",
    lookupEdition: async () => { lookedUp = true; return null; },
  }));
  assert.equal(denied.status, 403);
  assert.equal(lookedUp, false);
});

test("proxy pesado administrativo só é habilitado pela flag explícita", () => {
  const previous = process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED;
  try {
    delete process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED;
    assert.equal(isAdminEditionLegacyProxyEnabled(), false);
    process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED = "false";
    assert.equal(isAdminEditionLegacyProxyEnabled(), false);
    process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED = "true";
    assert.equal(isAdminEditionLegacyProxyEnabled(), true);
  } finally {
    if (previous === undefined) delete process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED;
    else process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED = previous;
  }
});
