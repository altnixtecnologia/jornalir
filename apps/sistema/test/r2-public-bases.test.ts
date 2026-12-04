import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isTrustedR2PublicUrl, r2PublicBases } from "../src/lib/editorial/r2PublicBases";

/** Endereços públicos do bucket de mídias: r2.dev de hoje + domínio futuro, com comparação estrita (04/12/2026). */
const DEV = "https://pub-3d61ff8f7b474fcdbaa936f006ba2bf4.r2.dev";

test("hoje: só o r2.dev configurado; variáveis inválidas são ignoradas", () => {
  assert.deepEqual(r2PublicBases({ R2_PUBLIC_BASE_URL: DEV + "/" }), [DEV]);
  assert.deepEqual(r2PublicBases({ R2_PUBLIC_BASE_URL: DEV, R2_PUBLIC_BASE_URL_ALIASES: " , nao-e-url, ftp://x.com" }), [DEV]);
  assert.deepEqual(r2PublicBases({}), []);
});

test("futuro domínio: novo endereço grava, r2.dev continua aceito como apelido", () => {
  const bases = r2PublicBases({ R2_PUBLIC_BASE_URL: "https://midias.informativoregional.net", R2_PUBLIC_BASE_URL_ALIASES: DEV });
  assert.deepEqual(bases, ["https://midias.informativoregional.net", DEV]);
  assert.ok(isTrustedR2PublicUrl(DEV + "/uuid/foto.webp", bases), "link histórico");
  assert.ok(isTrustedR2PublicUrl("https://midias.informativoregional.net/uuid/foto.webp", bases));
});

test("recusa hosts parecidos, credenciais na URL, raiz vazia e outros protocolos", () => {
  const bases = [DEV];
  assert.ok(isTrustedR2PublicUrl(DEV + "/a/b.webp", bases));
  assert.ok(!isTrustedR2PublicUrl(DEV + ".atacante.com/a/b.webp", bases), "antes passava no startsWith");
  assert.ok(!isTrustedR2PublicUrl(DEV.replace("https://", "https://user:pw@") + "/a.webp", bases));
  assert.ok(!isTrustedR2PublicUrl(DEV + "/", bases));
  assert.ok(!isTrustedR2PublicUrl(DEV.replace("https:", "http:") + "/a.webp", bases));
  assert.ok(!isTrustedR2PublicUrl("javascript:alert(1)", bases));
  assert.ok(!isTrustedR2PublicUrl("", bases));
});

test("media-proxy usa a verificação estrita", () => {
  const route = readFileSync(new URL("../src/app/api/media-proxy/route.ts", import.meta.url), "utf8");
  assert.match(route, /isTrustedR2PublicUrl\(url\)/);
  assert.doesNotMatch(route, /url\.startsWith\(/);
});
