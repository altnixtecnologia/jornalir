import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_CACHE_EVENTS, PUBLIC_CACHE_TAGS, PUBLIC_CACHE_TTL, tagsForEvents } from "../src/lib/public/publicCachePolicy";
import { __resetPublicNavForTests, loadPublicNav, NAV_FRESH_MS, NAV_MIN_RECHECK_MS, readCachedPublicNav } from "../src/lib/public/publicNavClient";

/** Módulo 1 — cache inteligente do portal (03/12/2026). */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// ---------- Política e eventos ----------
test("eventos: lista fechada vira tags conhecidas; matéria afeta só o editorial; editoria/localidade renovam também as matérias", () => {
  assert.deepEqual(tagsForEvents(["article"]), { ok: true, events: ["article"], tags: [PUBLIC_CACHE_TAGS.articles] });
  const sec = tagsForEvents(["section", "section"]);
  assert.ok(sec.ok && sec.tags.includes(PUBLIC_CACHE_TAGS.sections) && sec.tags.includes(PUBLIC_CACHE_TAGS.articles));
  const ads = tagsForEvents(["ads"]);
  assert.ok(ads.ok && ads.tags.length === 1 && ads.tags[0] === PUBLIC_CACHE_TAGS.ads);
  for (const event of Object.keys(PUBLIC_CACHE_EVENTS)) assert.ok(tagsForEvents([event]).ok, event);
});

test("eventos inválidos são recusados (nunca tags ou caminhos arbitrários)", () => {
  for (const bad of [undefined, null, "article", [], ["/noticias/x"], ["pub:articles"], ["article", 1], Array(11).fill("article")]) {
    assert.equal(tagsForEvents(bad as unknown).ok, false, JSON.stringify(bad));
  }
});

test("expirações de segurança: editorial curta, taxonomia longa, patrocínios e Assine controlados", () => {
  assert.equal(PUBLIC_CACHE_TTL.editorial, 60);
  assert.equal(PUBLIC_CACHE_TTL.taxonomy, 3600);
  assert.ok(PUBLIC_CACHE_TTL.ads <= 300 && PUBLIC_CACHE_TTL.offer <= 300);
});

// ---------- Rota de invalidação (contrato; o comportamento real foi medido no servidor de produção local) ----------
test("rota /api/revalidar: segredo mínimo, comparação em tempo constante, tamanho limitado, sem registrar o segredo", () => {
  const route = read("../src/app/api/revalidar/route.ts");
  assert.match(route, /secret\.length < 32/);
  assert.match(route, /timingSafeEqual/);
  assert.match(route, /raw\.length > 2048/);
  assert.match(route, /tagsForEvents\(body\?\.events\)/);
  assert.match(route, /"Cache-Control": "no-store"/);
  for (const line of route.split("\n").filter((l) => /console\./.test(l))) assert.ok(!/secret|authorization/i.test(line), line);
  assert.match(route, /export function GET\(\)[\s\S]*status: 405/);
});

test("navegação pública: menu vazio por falha nunca vai para o cache compartilhado; CDN só pelo ISR (evento apaga)", () => {
  const route = read("../src/app/api/public/navegacao/route.ts");
  assert.match(route, /export const revalidate = 300;/);
  assert.match(route, /"Cache-Control": "public, max-age=60"/);
  assert.doesNotMatch(route, /s-maxage|stale-while-revalidate/, "cópia no CDN por cabeçalho não seria apagada pelo evento");
  assert.match(route, /status: 503[\s\S]*no-store|no-store[\s\S]*status: 503/);
});

test("páginas públicas: sem force-dynamic; matéria com ISR sob demanda; dados via cache com tags", () => {
  for (const page of ["../src/app/(public)/page.tsx", "../src/app/(public)/noticias/[slug]/page.tsx", "../src/app/(public)/noticias/page.tsx", "../src/app/(public)/editoria/[slug]/page.tsx"]) {
    assert.ok(!/force-dynamic/.test(read(page)), page);
  }
  const article = read("../src/app/(public)/noticias/[slug]/page.tsx");
  assert.match(article, /export const revalidate = 60/);
  assert.match(article, /export const dynamicParams = true/);
  assert.match(article, /generateStaticParams\(\)[\s\S]*return \[\]/);
  const cached = read("../src/lib/public/cachedPublicContent.ts");
  assert.match(cached, /import "server-only"/);
  assert.ok(!/cookies\(|headers\(|auth/.test(cached), "nada de sessão no cache compartilhado");
});

test("cabeçalho: sem consultas diretas ao Supabase no navegador; foco/visibilidade só usam a cópia local", () => {
  const header = read("../src/components/site/SiteHeader.tsx");
  assert.ok(!/from\("sections"\)|from\("site_offer_settings"\)/.test(header));
  assert.match(header, /loadPublicNav/);
});

// ---------- Service worker ----------
test("service worker v3: nunca guarda navegação/HTML nem APIs; limita entradas; apaga versões antigas", () => {
  const sw = read("../public/sw.js");
  assert.match(sw, /CACHE_VERSION = "[^"]*v3/);
  assert.match(sw, /MAX_STATIC_ENTRIES = 160/);
  assert.match(sw, /function trimCache|async function trimCache/);
  assert.match(sw, /response\.status === 200/);
  assert.match(sw, /type === "basic"/);
  assert.match(sw, /caches\.delete/);
  const config = read("../next.config.mjs");
  assert.match(config, /source: "\/sw\.js"[\s\S]*no-cache/);
  assert.ok(!/immutable/.test(config), "nenhum immutable em URL mutável");
});

// ---------- Armazenamento no dispositivo ----------
function installWindow(store: Map<string, string> | null) {
  const localStorage = {
    getItem: (k: string) => { if (!store) throw new Error("bloqueado"); return store.get(k) ?? null; },
    setItem: (k: string, v: string) => { if (!store) throw new Error("bloqueado"); store.set(k, v); },
  };
  (globalThis as { window?: unknown }).window = { localStorage };
}
function fakeFetch(responses: Array<() => Response>) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => { calls.push(String(url)); const next = responses.shift(); if (!next) throw new Error("rede"); return next(); }) as typeof fetch;
  return calls;
}
const navBody = (name: string) => () => new Response(JSON.stringify({ version: 1, assineEnabled: true, sections: [{ id: "1", slug: "s", name }] }), { status: 200 });

test("navegação no dispositivo: uma requisição, depois memória e localStorage; validade e intervalo mínimo", async (t) => {
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  let now = 1_000_000;
  Date.now = () => now;
  const store = new Map<string, string>();
  installWindow(store);
  __resetPublicNavForTests();
  const calls = fakeFetch([navBody("A"), navBody("B")]);
  assert.equal((await loadPublicNav()).sections[0].name, "A");
  await Promise.all([loadPublicNav(), loadPublicNav(), loadPublicNav()]);
  assert.equal(calls.length, 1, "remontagens e foco não repetem a requisição");
  assert.ok((store.get("ir:public-nav") ?? "").length < 1024, "poucos bytes no localStorage");
  __resetPublicNavForTests(); // nova aba: lê do dispositivo, sem rede
  assert.equal(readCachedPublicNav()?.sections[0].name, "A");
  await loadPublicNav();
  assert.equal(calls.length, 1);
  now += NAV_FRESH_MS + 1; // passou da validade: busca em segundo plano
  assert.equal((await loadPublicNav()).sections[0].name, "B");
  assert.equal(calls.length, 2);
  now += NAV_FRESH_MS + 1;
  fakeFetch([]);
  assert.equal((await loadPublicNav()).sections[0].name, "B", "falha de rede mantém a cópia");
  now += 1000;
  const after = fakeFetch([navBody("C")]);
  await loadPublicNav();
  assert.equal(after.length, 0, `nova tentativa só depois de ${NAV_MIN_RECHECK_MS} ms`);
});

test("navegação no dispositivo: versão desconhecida descartada; sem armazenamento funciona só com a memória", async () => {
  const store = new Map([["ir:public-nav", JSON.stringify({ v: 0, at: Date.now(), sections: [], assineEnabled: true })]]);
  installWindow(store);
  __resetPublicNavForTests();
  assert.equal(readCachedPublicNav(), null);
  installWindow(null);
  __resetPublicNavForTests();
  fakeFetch([navBody("M")]);
  assert.equal((await loadPublicNav()).sections[0].name, "M");
  assert.equal(readCachedPublicNav()?.sections[0].name, "M");
});

// ---------- Ajustes após a revisão preliminar ----------
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : /\.(tsx|ts)$/.test(name) ? [full] : [];
  });
}

test("sem prefetch automático: todo o portal usa PortalLink (prefetch desligado por padrão); nenhum router.prefetch", () => {
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const offenders = sourceFiles(src)
    .filter((f) => !/legacy|PortalLink\.tsx$/.test(f))
    .filter((f) => /from "next\/link"/.test(readFileSync(f, "utf8")) || /router\.prefetch\(|prefetch=\{true\}/.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
  assert.match(read("../src/components/site/PortalLink.tsx"), /prefetch = false/);
});

test("cópia de página já aberta na sessão: no máximo 30 s (Router Cache); HTML desatualizado no CDN: no máximo 1 h", () => {
  const config = read("../next.config.mjs");
  assert.match(config, /staleTimes: \{ dynamic: 0, static: 30 \}/);
  assert.match(config, /expireTime: 3600/);
});

test("service worker: limite de volume (25 MB) e validade (30 dias); arquivos de URL fixa conferidos em segundo plano", () => {
  const sw = read("../public/sw.js");
  assert.match(sw, /MAX_STATIC_BYTES = 25 \* 1024 \* 1024/);
  assert.match(sw, /MAX_ENTRY_BYTES = 2 \* 1024 \* 1024/);
  assert.match(sw, /MAX_ENTRY_AGE_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(sw, /no-store\|private/);
  const known = sw.slice(sw.indexOf("if (isKnownStaticAsset(url))"), sw.indexOf("// Qualquer outro GET"));
  assert.match(known, /event\.waitUntil\(network/);
  assert.ok(!/\.pdf|application\/pdf/.test(sw), "PDF nunca guardado pelo SW");
});
