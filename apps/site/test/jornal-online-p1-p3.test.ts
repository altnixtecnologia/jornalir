import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleEditionAssetRequest, isNotModified, type EditionAssetDeps } from "../src/lib/server/editionAssetProxy";
import { releasedEditionItemById, releasedEditionItems, type EditionRow } from "../src/lib/public/cachedEditions";
import { PUBLIC_CACHE_EVENTS, PUBLIC_CACHE_TAGS, PUBLIC_CACHE_TTL } from "../src/lib/public/publicCachePolicy";

/** Jornal Online — P1 (edições em cache, leitura por id) e P3 (requisições condicionais), 04/12/2026. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ID = "9f2a3b10-0000-4000-8000-000000000776";
const MODIFIED = new Date("2026-11-05T10:00:00.000Z");

function row(overrides: Partial<EditionRow> = {}): EditionRow {
  return {
    id: ID, edition_number: 776, publication_date: "2026-11-05", title: "Edição 776", pdf_url: null, cover_url: null,
    page_count: 24, archive_provider: "r2", pdf_r2_key: "acervo/IR 776.pdf", cover_r2_key: "capa.webp",
    active: true, available_at: "2026-11-05T10:00:00.000Z", ...overrides,
  };
}

function deps(calls: string[], overrides: Partial<EditionAssetDeps> = {}): EditionAssetDeps {
  return {
    isR2Configured: () => true,
    lookupEdition: async () => row(),
    headObject: async () => { calls.push("head"); return { contentLength: 6158191, contentType: "application/pdf", etag: '"abc"', lastModified: MODIFIED }; },
    getObjectRange: async () => {
      calls.push("get");
      return { body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); c.close(); } }), status: 200 as const,
        contentLength: 1, totalSize: 1, contentRange: null, contentType: "application/pdf", etag: '"abc"', lastModified: MODIFIED };
    },
    ...overrides,
  };
}

test("P1: liberação por data/hora conferida a cada requisição, fora do cache", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const rows = [row(), row({ id: "11111111-0000-4000-8000-000000000777", edition_number: 777, available_at: "2026-12-05T08:00:00Z" })];
  assert.deepEqual(releasedEditionItems(rows, now).map((i) => i.editionNumber), [776], "programada não aparece antes da hora");
  assert.deepEqual(releasedEditionItems(rows, Date.parse("2026-12-05T08:00:01Z")).map((i) => i.editionNumber), [776, 777], "aparece na hora, sem esperar o cache");
  assert.equal(releasedEditionItemById(rows, "11111111-0000-4000-8000-000000000777", now), null);
  assert.equal(releasedEditionItemById(rows, ID, now, "https://midia.jornalir.com.br")?.pdfPath, `https://midia.jornalir.com.br/editions/${ID}/pdf`);
  assert.equal(releasedEditionItemById([row({ active: false })], ID, now), null, "retirada");
});

test("P1: reaproveita a infraestrutura do módulo 1 (tag pub:editions + evento edition + expiração)", () => {
  assert.deepEqual(PUBLIC_CACHE_EVENTS.edition, [PUBLIC_CACHE_TAGS.editions]);
  assert.equal(PUBLIC_CACHE_TTL.editions, 300);
  const cached = read("../src/lib/public/cachedEditions.ts");
  assert.match(cached, /unstable_cache\(\(\) => fetchActiveEditionRows\(\), \["pub-v1", "editions-rows"\], \{\s*tags: \[T\.editions\]/);
  assert.doesNotMatch(cached.slice(cached.indexOf("fetchActiveEditionRows")), /\.lte\("available_at"/, "sem filtro de hora dentro do cache");
  const drive = read("../src/app/api/jornal-online/drive/route.ts");
  assert.match(drive, /unstable_cache\(\(\) => fetchDriveEditions\(\)/);
  const route = read("../src/app/api/jornal-online/editions/route.ts");
  assert.match(route, /releasedEditionItemById\(rows, id, nowMs, assetBaseUrl\)/);
  assert.doesNotMatch(route, /getPublicSupabaseClient/, "rota não consulta o Supabase diretamente");
});

test("P1: página de leitura busca só a edição pedida e mantém o caminho anterior como reserva", () => {
  const page = read("../src/app/(public)/jornal-online/[id]/page.tsx");
  assert.match(page, /fetch\(`\/api\/jornal-online\/editions\?id=\$\{encodeURIComponent\(id\)\}`/);
  assert.match(page, /fetch\("\/api\/jornal-online\/drive"/, "reserva completa preservada");
});

test("P3: comparação de ETag e data (RFC 9110)", () => {
  assert.equal(isNotModified('"abc"', MODIFIED, '"abc"', null), true);
  assert.equal(isNotModified('"abc"', MODIFIED, 'W/"abc"', null), true);
  assert.equal(isNotModified('"abc"', MODIFIED, '"x", "abc"', null), true);
  assert.equal(isNotModified('"abc"', MODIFIED, "*", null), true);
  assert.equal(isNotModified('"abc"', MODIFIED, '"outro"', MODIFIED.toUTCString()), false, "If-None-Match prevalece");
  assert.equal(isNotModified(null, MODIFIED, '"abc"', null), false);
  assert.equal(isNotModified('"abc"', MODIFIED, null, MODIFIED.toUTCString()), true);
  assert.equal(isNotModified('"abc"', MODIFIED, null, new Date(MODIFIED.getTime() - 60_000).toUTCString()), false);
  assert.equal(isNotModified('"abc"', null, null, MODIFIED.toUTCString()), false);
});

test("P3: arquivo inalterado = 304 sem corpo e sem baixar do R2 (GET, GET com Range, HEAD)", async () => {
  for (const [method, range] of [["GET", null], ["GET", "bytes=0-65535"], ["HEAD", null]] as const) {
    const calls: string[] = [];
    const response = await handleEditionAssetRequest(
      { id: ID, kind: "pdf", method, rangeHeader: range, download: false, ifNoneMatch: '"abc"' }, deps(calls));
    assert.equal(response.status, 304, `${method} ${range}`);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("ETag"), '"abc"');
    assert.equal(response.headers.get("Last-Modified"), MODIFIED.toUTCString());
    assert.deepEqual(calls, ["head"], "nenhum GET de bytes no R2");
  }
});

test("P3: arquivo alterado ou sem condição = entrega normal, com Last-Modified; Range continua 206", async () => {
  const calls: string[] = [];
  const changed = await handleEditionAssetRequest(
    { id: ID, kind: "pdf", method: "GET", rangeHeader: null, download: false, ifNoneMatch: '"velho"' }, deps(calls));
  assert.equal(changed.status, 200);
  assert.equal(changed.headers.get("Last-Modified"), MODIFIED.toUTCString());
  assert.deepEqual(calls, ["head", "get"]);
  const plain: string[] = [];
  await handleEditionAssetRequest({ id: ID, kind: "pdf", method: "GET", rangeHeader: null, download: false }, deps(plain));
  assert.deepEqual(plain, ["get"], "sem condição: nenhum HEAD extra");
  const ranged = await handleEditionAssetRequest({ id: ID, kind: "pdf", method: "GET", rangeHeader: "bytes=0-1", download: false },
    deps([], { getObjectRange: async () => ({ body: new ReadableStream(), status: 206, contentLength: 2, totalSize: 10,
      contentRange: "bytes 0-1/10", contentType: "application/pdf", etag: '"abc"', lastModified: MODIFIED }) }));
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get("Accept-Ranges"), "bytes");
});

test("P3: edição não liberada nunca responde 304 (a regra de liberação vem antes)", async () => {
  const calls: string[] = [];
  const response = await handleEditionAssetRequest(
    { id: ID, kind: "pdf", method: "GET", rangeHeader: null, download: false, ifNoneMatch: '"abc"' },
    deps(calls, { lookupEdition: async () => row({ available_at: "2099-01-01T00:00:00Z" }) }));
  assert.equal(response.status, 404);
  assert.deepEqual(calls, []);
});

test("P3: rotas repassam If-None-Match e If-Modified-Since", () => {
  for (const kind of ["pdf", "cover"]) {
    const route = read(`../src/app/api/jornal-online/editions/[id]/${kind}/route.ts`);
    assert.equal((route.match(/ifNoneMatch: request\.headers\.get\("if-none-match"\)/g) ?? []).length, 2, kind);
    assert.equal((route.match(/ifModifiedSince: request\.headers\.get\("if-modified-since"\)/g) ?? []).length, 2, kind);
  }
});
