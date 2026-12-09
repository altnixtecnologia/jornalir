import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("P0: API pagina no servidor, limita a página e mantém busca sobre o conjunto liberado", () => {
  const route = read("../src/app/api/jornal-online/editions/route.ts");
  assert.match(route, /DEFAULT_PAGE_SIZE = 24/);
  assert.match(route, /MAX_PAGE_SIZE = 48/);
  assert.match(route, /searchParams\.get\("q"\)/);
  assert.match(route, /released\.filter/);
  assert.match(route, /filtered\.slice\(start, start \+ pageSize\)/);
  assert.match(route, /hasMore: safePage < totalPages/);
});

test("P0: acervo não usa PDF como capa e preserva o histórico sem fetch paralelo na abertura", () => {
  const page = read("../src/app/(public)/jornal-online/page.tsx");
  assert.doesNotMatch(page, /<embed/);
  assert.match(page, /loading="lazy"/);
  assert.match(page, /decoding="async"/);
  assert.match(page, /throw new Error\("official-unavailable"\)/);
  assert.match(page, /fetch\("\/api\/jornal-online\/drive"/);
  assert.doesNotMatch(page, /Promise\.allSettled/);
  assert.match(page, /Carregar acervo histórico/);
});

test("P0: leitores pedem blocos sob demanda e não fazem streaming/auto-fetch", () => {
  for (const path of ["../src/components/site/FlipbookReader.tsx", "../src/components/site/MobilePdfReader.tsx"]) {
    const reader = read(path);
    assert.match(reader, /disableAutoFetch: true/);
    assert.match(reader, /disableStream: true/);
    assert.match(reader, /disableRange: false/);
    assert.doesNotMatch(reader, /disableAutoFetch: false|disableStream: false/);
  }
});

test("P0: proxy pesado da Vercel é contingência explícita e o Worker é a origem dos links", () => {
  const config = read("../src/lib/server/editionDeliveryConfig.ts");
  const route = read("../src/app/api/jornal-online/editions/route.ts");
  const mapping = read("../src/lib/public/editionListMapping.ts");
  const pdfProxy = read("../src/app/api/jornal-online/editions/[id]/pdf/route.ts");
  assert.match(config, /EDITION_VERCEL_PROXY_ENABLED/);
  assert.match(route, /if \(!assetBaseUrl\) return editionDeliveryUnavailableResponse\(\)/);
  assert.match(mapping, /assetBaseUrl/);
  assert.match(pdfProxy, /if \(!isLegacyEditionProxyEnabled\(\)\)/);
});

test("P0: Drive histórico vai direto ao dispositivo e o proxy antigo falha fechado", () => {
  const page = read("../src/app/(public)/jornal-online/[id]/page.tsx");
  const route = read("../src/app/api/jornal-online/drive-file/route.ts");
  assert.doesNotMatch(page, /\/api\/jornal-online\/drive-file\?id=/);
  assert.match(page, /legacyDriveReader/);
  assert.match(page, /<iframe/);
  assert.match(route, /JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED/);
  assert.match(route, /response\.body/);
  assert.doesNotMatch(route, /arrayBuffer\(/);
});
