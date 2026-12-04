// Medição local de consultas ao Supabase (simulado) e de requisições do navegador: build de produção do portal +
// next start, contra o PostgREST simulado. Uso: node measure.mjs <rótulo> [--skip-build] [--freshness]
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { startMockPostgrest } from "./mock-postgrest.mjs";

const require = createRequire(import.meta.url);
const pw = require("C:/Users/caber/OneDrive/Altnix/Projetos/Altnix/FarmaTemp/node_modules/playwright");
const EXE = "C:/Users/caber/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const label = process.argv[2] ?? "medicao";
const MOCK_PORT = 54390, PORT = 3240, ORIGIN = `http://127.0.0.1:${PORT}`;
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
const get = async (p, init) => { const r = await fetch(ORIGIN + p, init); await r.arrayBuffer(); return r; };

const mock = await startMockPostgrest(undefined, MOCK_PORT);
const results = { label, steps: [] };
let server;
try {
  if (!process.argv.includes("--skip-build")) { console.log("build…"); await run(["build"]); }
  server = await run(["start", "-p", String(PORT), "-H", "127.0.0.1"], { background: true });
  for (let i = 0; i < 60; i += 1) { try { await fetch(ORIGIN + "/sobre"); break; } catch { await sleep(1000); } }
  const step = async (name, fn) => {
    mock.reset(); const extra = await fn();
    const entry = { step: name, supabase: mock.total(), detalhe: mock.counts(), ...(extra ?? {}) };
    results.steps.push(entry); console.log(JSON.stringify(entry));
  };
  // Servidor (HTML), sem executar JavaScript
  await step("servidor: home, 1º acesso", async () => ({ cache: (await get("/")).headers.get("cache-control") }));
  await step("servidor: home, 2º e 3º acessos", async () => { await get("/"); await get("/"); });
  await step("servidor: matéria, 1º acesso", async () => ({ cache: (await get("/noticias/materia-1")).headers.get("cache-control") }));
  await step("servidor: matéria, 2º e 3º acessos", async () => { await get("/noticias/materia-1"); await get("/noticias/materia-1"); });
  await step("servidor: outra matéria (taxonomia reaproveitada)", async () => { await get("/noticias/materia-2"); });
  await step("servidor: listagem /noticias ×2", async () => { await get("/noticias"); await get("/noticias"); });
  await step("servidor: editoria ×2", async () => { await get("/editoria/geral"); await get("/editoria/geral"); });

  // Navegador real (headless): consultas feitas pelo próprio navegador do visitante + servidor
  const browser = await pw.chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const browserReqs = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.port === String(MOCK_PORT) || u.pathname.startsWith("/api/")) browserReqs.push(u.pathname); });
  const nav = async (p) => { browserReqs.length = 0; await page.goto(ORIGIN + p, { waitUntil: "networkidle" }); return { navegador: [...browserReqs] }; };
  await step("navegador: home (visitante novo)", () => nav("/"));
  await step("navegador: matéria (mesma visita)", () => nav("/noticias/materia-3"));
  await step("navegador: volta à home", () => nav("/"));
  await step("navegador: clique em link interno (navegação do Next)", async () => {
    browserReqs.length = 0; await page.click('a[href^="/noticias/"]'); await page.waitForLoadState("networkidle"); await sleep(1500); return { navegador: [...browserReqs] };
  });
  await step("navegador: aba parada 45 s (periodicidade)", async () => { browserReqs.length = 0; await sleep(45000); return { navegador: [...browserReqs] }; });
  await step("navegador: foco/visibilidade da aba", async () => {
    browserReqs.length = 0;
    await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
    await sleep(1500); return { navegador: [...browserReqs] };
  });
  await browser.close();

  if (process.argv.includes("--freshness")) {
    const fx = mock.fixtures;
    const title = async (p) => { const r = await fetch(ORIGIN + p); const t = await r.text(); return { status: r.status, t }; };
    const post = (events, secret = SECRET) => fetch(ORIGIN + "/api/revalidar", { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" }, body: JSON.stringify({ events }) });
    const check = (name, ok, extra = {}) => { const entry = { step: "atualização: " + name, ok, ...extra }; results.steps.push(entry); console.log(JSON.stringify(entry)); if (!ok) process.exitCode = 1; };

    // Edição de matéria
    fx.articles[1].title = "Matéria 1 EDITADA";
    let r = await title("/noticias/materia-1");
    check("edição antes do aviso continua no cache (esperado)", !r.t.includes("EDITADA"));
    let p = await post(["article"]);
    check("aviso autenticado aceito", p.status === 200, { status: p.status });
    r = await title("/noticias/materia-1");
    check("edição aparece após o aviso", r.t.includes("Matéria 1 EDITADA"));
    // Publicação nova (entra na home pela posição latestNews)
    fx.articles.push({ ...fx.articles[0], id: "a900", slug: "nova-materia", title: "Matéria NOVA publicada", published_at: new Date().toISOString() });
    fx.placements.push({ article_id: "a900", type: "latestNews", pinned: false, pinned_rank: null, created_at: "2026-12-09T00:00:00Z" });
    fx.media.push({ ...fx.media[0], article_id: "a900", media_id: "m-a900", url: "https://cdn.test/nova.webp" });
    await post(["article"]);
    r = await title("/"); check("publicação aparece na home", r.t.includes("Matéria NOVA publicada"));
    r = await title("/noticias/nova-materia"); check("página da nova matéria", r.status === 200 && r.t.includes("Matéria NOVA publicada"));
    // Troca de imagem
    fx.media.find((m) => m.article_id === "a900").url = "https://cdn.test/nova-v2.webp";
    await post(["article"]);
    r = await title("/noticias/nova-materia"); check("troca de imagem aparece", r.t.includes("nova-v2.webp"));
    // Despublicação
    fx.articles.find((a) => a.id === "a900").status = "draft";
    await post(["article"]);
    r = await title("/noticias/nova-materia"); check("despublicada: página some (não encontrada)", !r.t.includes("Matéria NOVA publicada"), { status: r.status });
    r = await title("/"); check("despublicada: some da home", !r.t.includes("Matéria NOVA publicada"));
    // Editorias
    fx.sections[1].name = "Esportes RENOMEADA";
    await post(["section"]);
    const navJson = await (await fetch(ORIGIN + "/api/public/navegacao")).json();
    check("editoria renomeada no menu (endpoint público)", navJson.sections?.some((s) => s.name === "Esportes RENOMEADA"));
    // Segurança do aviso
    p = await post(["article"], "errado".repeat(8)); check("aviso com segredo errado recusado", p.status === 401, { status: p.status });
    p = await fetch(ORIGIN + "/api/revalidar", { method: "POST", body: "{}" }); check("aviso sem segredo recusado", p.status === 401, { status: p.status });
    p = await post(["drop-table"]); check("evento desconhecido recusado", p.status === 400, { status: p.status });
    p = await fetch(ORIGIN + "/api/revalidar"); check("GET no aviso não é aceito", p.status === 405, { status: p.status });
    // Falha simulada no aviso: conteúdo atualiza pela expiração de segurança (60 s)
    await title("/noticias/materia-2"); // preenche o cache
    fx.articles[2].title = "Matéria 2 SEM AVISO";
    r = await title("/noticias/materia-2"); check("sem aviso: ainda o conteúdo anterior", !r.t.includes("SEM AVISO"));
    console.log("aguardando a expiração de segurança (65 s)…"); await sleep(65000);
    await title("/noticias/materia-2"); // dispara a revalidação em segundo plano (stale-while-revalidate)
    await sleep(3000);
    r = await title("/noticias/materia-2"); check("sem aviso: atualizado pela expiração de segurança", r.t.includes("SEM AVISO"));
    // Agendamento (pg_cron) sem aviso: mesma garantia pela expiração
    fx.articles.push({ ...fx.articles[0], id: "a901", slug: "programada", title: "Matéria PROGRAMADA", status: "scheduled" });
    r = await title("/noticias/programada"); check("programada não aparece antes da hora", !r.t.includes("Matéria PROGRAMADA"), { status: r.status });
    fx.articles.find((a) => a.id === "a901").status = "published";
    await post(["article"]);
    r = await title("/noticias/programada"); check("programada publicada aparece (aviso do banco)", r.status === 200 && r.t.includes("PROGRAMADA"), { status: r.status });
    // Falha do banco não é guardada no cache
    mock.failNext(50); await post(["ads"]);
    r = await title("/noticias/materia-5"); const failedStatus = r.status; mock.failNext(0);
    r = await title("/noticias/materia-5"); check("falha do banco não fica no cache", r.status === 200 && r.t.includes("Matéria 5"), { statusDuranteFalha: failedStatus });
  }
} finally {
  if (server) server.child.kill();
  await mock.close();
  const out = path.join(process.env.MEASURE_OUT ?? SITE, `medicao-${label}.json`);
  writeFileSync(out, JSON.stringify(results, null, 2));
  console.log("resultado em", out);
}
