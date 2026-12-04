// Medição (Módulo 2 — imagens e galerias, 04/12/2026): quantas imagens a página de uma matéria requisita em cada etapa
// da leitura. Somente leitura (GETs do portal e das imagens). Uso:
//   node apps/site/test/cache/measure-images.mjs <baseUrl> <slug> [saida.json]
// Playwright já instalado no computador (PLAYWRIGHT_MODULE ou pacote padrão); usa o Edge/Chrome instalado.
import { createRequire } from "node:module";
import { existsSync, writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const pw = [process.env.PLAYWRIGHT_MODULE, "playwright", "C:/Users/caber/OneDrive/Altnix/Projetos/Altnix/FarmaTemp/node_modules/playwright"]
  .filter(Boolean).map((m) => { try { return require(m); } catch { return null; } }).find(Boolean);
const executablePath = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => existsSync(p));
const [, , base, slug, out] = process.argv;
const IMG = /\.(webp|jpe?g|png|gif|avif)(\?|$)/i;

async function run(label, viewport, isMobile) {
  const browser = await pw.chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, deviceScaleFactor: isMobile ? 3 : 1 });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const log = [];
  let phase = "abrir";
  const reqs = new Map();
  cdp.on("Network.responseReceived", (e) => {
    if (e.type !== "Image" && !IMG.test(e.response.url)) return;
    reqs.set(e.requestId, { phase, url: e.response.url, status: e.response.status, fromCache: e.response.fromDiskCache || e.response.fromMemoryCache || e.response.fromServiceWorker, bytes: 0 });
  });
  cdp.on("Network.loadingFinished", (e) => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
  cdp.on("Network.requestServedFromCache", (e) => { const r = reqs.get(e.requestId); if (r) r.fromCache = true; });
  const settle = (ms = 1500) => page.waitForTimeout(ms);
  const snap = (name) => {
    const items = [...reqs.values()].filter((r) => r.phase === name);
    const net = items.filter((r) => !r.fromCache);
    log.push({ fase: name, imagens: items.length, daRede: net.length, doCache: items.length - net.length, kbRede: Math.round(net.reduce((n, r) => n + r.bytes, 0) / 1024), r2: items.filter((r) => r.url.includes("r2.dev")).length });
  };

  await page.goto(`${base}/noticias/${slug}`, { waitUntil: "load" });
  await settle(2500); snap("abrir");

  phase = "ler_ate_o_fim";
  for (let y = 0; y < 30; y += 1) { await page.mouse.wheel(0, 600); await page.waitForTimeout(150); }
  await settle(); snap("ler_ate_o_fim");

  phase = "rolar_galeria";
  if (isMobile) {
    await page.evaluate(async () => {
      const el = document.querySelector(".article-gallery-scroll");
      if (!el) return;
      for (let x = 0; x <= el.scrollWidth; x += 300) { el.scrollLeft = x; await new Promise((r) => setTimeout(r, 60)); }
    });
  } else {
    await page.evaluate(async () => {
      const el = document.querySelector(".article-gallery-grid");
      if (!el) return;
      const end = el.getBoundingClientRect().bottom + window.scrollY;
      for (let y = window.scrollY; y < end; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    });
  }
  await settle(); snap("rolar_galeria");

  phase = "ampliar_e_avancar_3";
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('button[aria-label="Ampliar foto de capa"]').first().click().catch(() => {});
  await settle(1000);
  for (let i = 0; i < 3; i += 1) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(500); }
  await settle(); snap("ampliar_e_avancar_3");

  phase = "segunda_visita";
  await page.goto(`${base}/noticias/${slug}`, { waitUntil: "load" });
  await settle(2500); snap("segunda_visita");

  const unique = new Set([...reqs.values()].filter((r) => !r.fromCache).map((r) => r.url)).size;
  const notModified = [...reqs.values()].filter((r) => r.status === 304).length;
  await browser.close();
  return { label, viewport, fases: log, urlsDistintasDaRede: unique, respostas304: notModified };
}

const results = [await run("celular", { width: 390, height: 844 }, true), await run("desktop", { width: 1366, height: 900 }, false)];
for (const r of results) { console.log(`\n== ${r.label} (distintas da rede: ${r.urlsDistintasDaRede}, 304: ${r.respostas304})`); console.table(r.fases); }
if (out) writeFileSync(out, JSON.stringify(results, null, 2));
