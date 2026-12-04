// Medição complementar (ajustes após a revisão preliminar): primeira visita SEM prefetch (cache frio x aquecido) e
// cenários de atualização no navegador (sessão aberta, histórico, slug, Open Graph, programada sem gatilho, falha do
// banco na regeneração). Build de produção + next start contra o PostgREST simulado; nenhum serviço externo.
// Uso: node measure-ajustes.mjs <rótulo> [--skip-build]
import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { startMockPostgrest } from "./mock-postgrest.mjs";

const require = createRequire(import.meta.url);
const pw = require("C:/Users/caber/OneDrive/Altnix/Projetos/Altnix/FarmaTemp/node_modules/playwright");
const EXE = "C:/Users/caber/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const label = process.argv[2] ?? "ajustes";
const MOCK_PORT = 54391, PORT = 3241, ORIGIN = `http://127.0.0.1:${PORT}`;
const SECRET = "s".repeat(48);
const env = {
  ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "chave-publicavel-local",
  PORTAL_REVALIDATE_SECRET: SECRET, NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production",
};
const run = (args, opts = {}) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [require.resolve("next/dist/bin/next", { paths: [SITE] }), ...args], { cwd: SITE, env, stdio: ["ignore", "pipe", "pipe"], ...opts });
  let out = ""; child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  if (opts.background) { resolve({ child, output: () => out }); return; }
  child.on("exit", (code) => code === 0 ? resolve(out) : reject(new Error(`next ${args[0]} saiu com ${code}\n${out.slice(-3000)}`)));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { label, steps: [] };
const log = (entry) => { results.steps.push(entry); console.log(JSON.stringify(entry)); };

// Cache FRIO de verdade: apaga o cache de dados persistido entre builds (artefato local ignorado pelo Git).
if (!process.argv.includes("--skip-build")) rmSync(path.join(SITE, ".next-devcache", "cache"), { recursive: true, force: true });
const mock = await startMockPostgrest(undefined, MOCK_PORT);
const fx = mock.fixtures;
let server, browser;
try {
  if (!process.argv.includes("--skip-build")) { console.log("build…"); await run(["build"]); }
  mock.reset();
  server = await run(["start", "-p", String(PORT), "-H", "127.0.0.1"], { background: true });
  for (let i = 0; i < 60; i += 1) { try { await fetch(ORIGIN + "/sobre"); break; } catch { await sleep(1000); } }
  const post = (events) => fetch(ORIGIN + "/api/revalidar", { method: "POST", headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" }, body: JSON.stringify({ events }) });
  const html = async (p) => { const r = await fetch(ORIGIN + p); return { status: r.status, t: await r.text(), headers: r.headers }; };
  browser = await pw.chromium.launch({ executablePath: EXE });

  // ---------- 1. Primeira visita sem prefetch: frio x aquecido ----------
  async function visit(name) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    let reqs = [];
    page.on("requestfinished", async (req) => {
      const u = new URL(req.url());
      if (u.origin !== ORIGIN) return;
      const sizes = await req.sizes().catch(() => ({ responseBodySize: 0, responseHeadersSize: 0 }));
      const kind = req.resourceType() === "document" ? "documento" : u.searchParams.has("_rsc") || req.headers()["rsc"] ? "rsc"
        : u.pathname.startsWith("/_next/static/") ? "estatico" : u.pathname.startsWith("/api/") ? "api" : "outro";
      reqs.push({ kind, path: u.pathname, bytes: sizes.responseBodySize + sizes.responseHeadersSize });
    });
    const summary = () => {
      const byKind = {}; let bytes = 0;
      for (const r of reqs) { byKind[r.kind] = (byKind[r.kind] ?? 0) + 1; bytes += r.bytes; }
      return { requisicoes: reqs.length, porTipo: byKind, kbTransferidos: Math.round(bytes / 1024), rsc: reqs.filter((r) => r.kind === "rsc").map((r) => r.path) };
    };
    mock.reset(); reqs = [];
    await page.goto(ORIGIN + "/", { waitUntil: "networkidle" });
    log({ step: `${name}: home (carregamento)`, supabase: mock.total(), ...summary() });
    mock.reset(); reqs = [];
    await page.mouse.move(400, 500); await page.mouse.wheel(0, 2500); await sleep(10000); // rolagem e mouse, sem clique
    log({ step: `${name}: 10 s sem clique (rolagem + mouse sobre cartões)`, supabase: mock.total(), ...summary() });
    mock.reset(); reqs = [];
    await page.click('a[href="/noticias/materia-8"]'); await page.waitForURL("**/noticias/materia-8"); await page.waitForLoadState("networkidle"); await sleep(1000);
    log({ step: `${name}: abrir matéria pelo cartão`, supabase: mock.total(), ...summary(), titulo: (await page.textContent("h1"))?.trim() });
    await ctx.close();
  }
  await visit("frio");
  await visit("aquecido");

  // ---------- 2. Cabeçalhos de cache ----------
  const h = await html("/noticias/materia-8");
  log({ step: "cabeçalhos da matéria (servidor local)", cacheControl: h.headers.get("cache-control"), staleTime: h.headers.get("x-nextjs-stale-time") });

  // ---------- 3. Sessão aberta: edição, despublicação, histórico ----------
  // O CDN da Vercel entrega ao navegador "public, max-age=0, must-revalidate" no lugar de s-maxage/stale-while-revalidate
  // (conferido em sites ISR hospedados na Vercel). O `next start` local manda s-maxage/swr direto ao navegador, e o
  // Chrome aplica o stale-while-revalidate no próprio cache HTTP. Para medir o comportamento de produção, o teste
  // reproduz a reescrita do CDN; o grupo "servidor próprio" mede o comportamento SEM ela.
  const emulateVercelCdn = (c) => c.route(`${ORIGIN}/**`, async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers() };
    if (/s-maxage/.test(headers["cache-control"] ?? "")) headers["cache-control"] = "public, max-age=0, must-revalidate";
    await route.fulfill({ response, headers });
  });
  const title = (slug) => fx.articles.find((a) => a.slug === slug);
  async function session(group, emulate) {
    const ctx = await browser.newContext();
    if (emulate) await emulateVercelCdn(ctx);
    const page = await ctx.newPage();
    const h1 = async () => (await page.textContent("h1").catch(() => ""))?.trim() ?? "";
    const openFromHome = async (slug) => { await page.click(`a[href="/noticias/${slug}"]`); await page.waitForURL(`**/${slug}`); await page.waitForLoadState("networkidle"); await sleep(500); };
    const slug = emulate ? "materia-9" : "materia-12";
    await page.goto(ORIGIN + "/", { waitUntil: "networkidle" });
    await openFromHome(slug);
    // (a) edição com a matéria ABERTA; a aba continua aberta e o leitor volta à home e abre de novo (sem recarregar)
    await page.goBack(); await page.waitForLoadState("networkidle");
    title(slug).title = `${slug} EDITADA NA SESSÃO`; await post(["article"]);
    await openFromHome(slug);
    const reopened = await h1();
    log({ step: `${group}: editada, reaberta pelo cartão logo em seguida (cópia da sessão, até 30 s)`, mostra: reopened, atualizado: reopened.includes("EDITADA NA SESSÃO") });
    await page.goBack(); await page.waitForLoadState("networkidle"); await sleep(31000);
    await openFromHome(slug);
    log({ step: `${group}: editada, reaberta pelo cartão após 31 s`, ok: (await h1()).includes("EDITADA NA SESSÃO"), mostra: await h1() });
    // (b) histórico: voltar e avançar depois de outra edição
    await page.goBack(); await page.waitForLoadState("networkidle");
    title(slug).title = `${slug} SEGUNDA EDIÇÃO`; await post(["article"]);
    await page.goForward(); await page.waitForLoadState("networkidle"); await sleep(500);
    const fwd = await h1();
    log({ step: `${group}: avançar pelo histórico após edição`, mostra: fwd, atualizado: fwd.includes("SEGUNDA EDIÇÃO") });
    await page.reload({ waitUntil: "networkidle" });
    log({ step: `${group}: recarregar (F5) após edição`, ok: (await h1()).includes("SEGUNDA EDIÇÃO"), mostra: await h1() });
    // (c) despublicação de matéria já vista: o leitor sai pela logo (navegação do cliente) e VOLTA pelo histórico
    await page.click('header a[href="/"]'); await page.waitForURL(`${ORIGIN}/`); await page.waitForLoadState("networkidle");
    title(slug).status = "draft"; await post(["article"]);
    await page.goBack(); await page.waitForURL(`**/${slug}`); await page.waitForLoadState("networkidle"); await sleep(500);
    const back = await h1();
    log({ step: `${group}: despublicada, voltar pelo histórico (restauração)`, mostra: back, aindaVisivel: back.includes(slug) });
    await page.reload({ waitUntil: "networkidle" });
    log({ step: `${group}: despublicada, recarregar (F5)`, ok: !(await h1()).includes(slug), mostra: await h1() });
    // (d) reabrir pela home depois de 31 s (validade da cópia da sessão)
    await page.goto(ORIGIN + "/", { waitUntil: "networkidle" });
    log({ step: `${group}: despublicada some da home (novo acesso)`, ok: (await page.locator(`a[href="/noticias/${slug}"]`).count()) === 0 });
    await page.goto(ORIGIN + `/noticias/${slug}`, { waitUntil: "networkidle" });
    log({ step: `${group}: despublicada, acesso direto`, ok: !(await h1()).includes(slug), mostra: await h1() });
    await ctx.close();
  }
  await session("produção (CDN da Vercel reproduzido)", true);
  await session("servidor próprio (sem CDN da Vercel)", false);

  // ---------- 4. Slug alterado, Open Graph ----------
  await html("/noticias/materia-10"); // em cache
  const a10 = fx.articles.find((a) => a.slug === "materia-10");
  a10.slug = "materia-10-novo-endereco"; a10.title = "Matéria 10 NOVO TÍTULO";
  await post(["article"]);
  let r = await html("/noticias/materia-10");
  log({ step: "slug: endereço antigo deixa de mostrar a matéria", ok: !r.t.includes("Matéria 10"), status: r.status });
  r = await html("/noticias/materia-10-novo-endereco");
  const og = r.t.match(/<meta property="og:title" content="([^"]*)"/)?.[1] ?? null;
  log({ step: "slug: novo endereço com título e og:title atualizados", ok: r.t.includes("Matéria 10 NOVO TÍTULO") && (og ?? "").includes("NOVO TÍTULO"), ogTitle: og });
  r = await html("/");
  log({ step: "slug: home aponta para o novo endereço", ok: r.t.includes("/noticias/materia-10-novo-endereco") || !r.t.includes("/noticias/materia-10\"") });

  // ---------- 5. Programada publicada pelo pg_cron SEM gatilho (sem aviso) ----------
  fx.articles.push({ ...fx.articles[20], id: "a950", slug: "programada-sem-gatilho", title: "Matéria PROGRAMADA SEM GATILHO", status: "scheduled", published_at: new Date().toISOString() });
  fx.placements.push({ article_id: "a950", type: "latestNews", pinned: false, pinned_rank: null, created_at: "2026-12-10T00:00:00Z" });
  await html("/"); await html("/noticias/programada-sem-gatilho"); // ambos em cache sem a matéria
  fx.articles.find((a) => a.id === "a950").status = "published";
  const t0 = Date.now();
  let seenHome = null, seenPage = null, requestsUntil = 0;
  while ((seenHome === null || seenPage === null) && Date.now() - t0 < 150000) {
    await sleep(5000); requestsUntil += 1; // consultas do TESTE (simulam visitantes); o portal não faz polling
    if (seenHome === null && (await html("/")).t.includes("PROGRAMADA SEM GATILHO")) seenHome = Math.round((Date.now() - t0) / 1000);
    if (seenPage === null && (await html("/noticias/programada-sem-gatilho")).t.includes("PROGRAMADA SEM GATILHO")) seenPage = Math.round((Date.now() - t0) / 1000);
  }
  log({ step: "programada sem gatilho: atraso observado (visitas a cada 5 s)", homeSegundos: seenHome, paginaSegundos: seenPage, ok: seenHome !== null && seenPage !== null && seenHome <= 75 && seenPage <= 75 });

  // ---------- 6. Falha do banco durante a regeneração ----------
  await html("/noticias/materia-11");
  fx.articles.find((a) => a.slug === "materia-11").title = "Matéria 11 EDITADA DURANTE FALHA";
  console.log("aguardando a expiração (65 s)…"); await sleep(65000);
  mock.failNext(10000);
  const during1 = await html("/noticias/materia-11"); await sleep(3000);
  const during2 = await html("/noticias/materia-11");
  log({ step: "falha do banco na regeneração: continua servindo a versão anterior", ok: during1.status === 200 && during2.t.includes("Matéria 11") && !during2.t.includes("EDITADA DURANTE FALHA"), status: [during1.status, during2.status] });
  mock.failNext(0);
  const t1 = Date.now(); let recovered = null;
  while (recovered === null && Date.now() - t1 < 180000) {
    if ((await html("/noticias/materia-11")).t.includes("EDITADA DURANTE FALHA")) recovered = Math.round((Date.now() - t1) / 1000); else await sleep(5000);
  }
  log({ step: "falha do banco: após a volta, atualiza sem intervenção (atraso observado)", ok: recovered !== null, segundosAposVolta: recovered });
  // Com aviso: a mesma situação se resolve na hora
  fx.articles.find((a) => a.slug === "materia-11").title = "Matéria 11 EDITADA COM AVISO";
  await post(["article"]);
  log({ step: "falha do banco: com aviso após a volta, imediato", ok: (await html("/noticias/materia-11")).t.includes("EDITADA COM AVISO") });
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.child.kill();
  await mock.close();
  const out = path.join(process.env.MEASURE_OUT ?? SITE, `medicao-${label}.json`);
  writeFileSync(out, JSON.stringify(results, null, 2));
  console.log("resultado em", out);
}
