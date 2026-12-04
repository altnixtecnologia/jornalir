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

test("media-proxy: origem exata, sessão da equipe e permissão editorial antes de qualquer busca", () => {
  const route = readFileSync(new URL("../src/app/api/media-proxy/route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(route, /isTrustedR2PublicUrl\(url\)/);
  assert.doesNotMatch(route, /url\.startsWith\(/);
  // Exige login e ação editorial conferida no banco; a busca ao R2 só acontece depois.
  assert.match(route, /client\.auth\.getUser\(\)/);
  assert.match(route, /rpc\("staff_can_module_action", \{ p_module: "editorial", p_action: action \}\)/);
  assert.match(route, /\["materias_editar", "materias_criar", "midias_gerenciar"\]/);
  const getBody = route.slice(route.indexOf("export async function GET"));
  assert.ok(getBody.indexOf("editorialImageAccess()") < getBody.indexOf("await fetch(url"), "permissão antes do fetch");
  assert.match(getBody, /status: 401/);
  assert.match(getBody, /status: 403/);
  // Sem seguir redirecionamentos, com tempo limite, só imagem e com teto de tamanho.
  assert.match(getBody, /redirect: "manual"/);
  assert.match(getBody, /AbortSignal\.timeout\(UPSTREAM_TIMEOUT_MS\)/);
  assert.match(getBody, /upstream\.status !== 200/);
  assert.match(getBody, /contentType\.startsWith\("image\/"\)/);
  assert.match(getBody, /limitedBody\(upstream\.body, MEDIA_PROXY_MAX_BYTES\)/);
});

test("media-proxy: usado só pelo editor administrativo (portal e aplicativo não dependem dele)", () => {
  const picker = readFileSync(new URL("../src/features/editorial/ArticleMediaPicker.tsx", import.meta.url), "utf8");
  const modal = readFileSync(new URL("../src/features/editorial/ArticleImageEditorModal.tsx", import.meta.url), "utf8");
  assert.match(picker + modal, /\/api\/media-proxy\?url=/);
  const site = readFileSync(new URL("../../site/src/components/site/ArticleGallery.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(site, /media-proxy/);
});
