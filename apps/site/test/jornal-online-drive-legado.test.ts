import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("paginas do Jornal Online nao consultam o Drive legado direto; rota e acervo ficam preservados", async () => {
  for (const p of ["../src/app/(public)/jornal-online/page.tsx", "../src/app/(public)/jornal-online/[id]/page.tsx"]) {
    const src = read(p);
    assert.equal(src.includes('fetch("/api/jornal-online/drive"'), false, p);
    assert.ok(src.includes("fetchLegacyDrive"), p);
    assert.ok(src.includes("calameoEditions"), "acervo historico local preservado: " + p);
  }
  assert.ok(read("../src/app/api/jornal-online/drive/route.ts").includes("DEFAULT_FOLDER_ID"), "rota preservada");
});

test("consulta legada fica desligada por padrao e nao faz requisicao", async () => {
  delete process.env.NEXT_PUBLIC_JORNAL_LEGACY_DRIVE;
  let calls = 0;
  (globalThis as { fetch: unknown }).fetch = async () => { calls += 1; return new Response("{}"); };
  const { fetchLegacyDrive } = await import("../src/lib/public/legacyDrive");
  assert.equal(await fetchLegacyDrive(), null);
  assert.equal(calls, 0);
});
