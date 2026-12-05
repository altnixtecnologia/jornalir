// Medição do Jornal Online (P1/P3, 04/12/2026) — SOMENTE LOCAL: next start (build de produção) contra PostgREST e R2
// SIMULADOS (nenhum serviço real). Uso: node measure-jornal-online.mjs <dir-do-apps-site> <rótulo> [--build]
// Conta: consultas ao Supabase (simulado), HEAD/GET e bytes lidos do R2 (simulado), requisições /api do navegador.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import http from "node:http";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createFixtures, startMockPostgrest } from "./mock-postgrest.mjs";

const [SITE, LABEL, ...flags] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const MOCK_PORT = 54391, S3_PORT = 54392, PORT = 3241, CDP_PORT = 9351, ORIGIN = `http://127.0.0.1:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- R2 simulado (S3 path-style ou virtual-host) ----------
const PDF = Buffer.alloc(6_158_191, 7); // mesmo tamanho da edição medida em produção
const ETAG = `"${createHash("md5").update(PDF).digest("hex")}"`;
const MODIFIED = new Date("2026-11-05T10:00:00Z").toUTCString();
const s3 = { head: 0, get: 0, bytes: 0 };
const s3server = http.createServer((req, res) => {
  const headers = { ETag: ETAG, "Last-Modified": MODIFIED, "Content-Type": "application/pdf", "Accept-Ranges": "bytes" };
  if (req.method === "HEAD") { s3.head++; res.writeHead(200, { ...headers, "Content-Length": PDF.length }); res.end(); return; }
  s3.get++;
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
  if (range) {
    const a = Number(range[1]), b = range[2] ? Math.min(Number(range[2]), PDF.length - 1) : PDF.length - 1;
    const part = PDF.subarray(a, b + 1); s3.bytes += part.length;
    res.writeHead(206, { ...headers, "Content-Length": part.length, "Content-Range": `bytes ${a}-${b}/${PDF.length}` }); res.end(part); return;
  }
  s3.bytes += PDF.length; res.writeHead(200, { ...headers, "Content-Length": PDF.length }); res.end(PDF);
});
await new Promise((r) => s3server.listen(S3_PORT, "127.0.0.1", r));

// ---------- 498 edições no PostgREST simulado ----------
const fixtures = createFixtures();
fixtures.editions = Array.from({ length: 498 }, (_, i) => {
  const n = 776 - i;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, edition_number: n, title: `Edição ${n}`,
    publication_date: new Date(Date.UTC(2026, 10, 5) - i * 7 * 86400000).toISOString().slice(0, 10),
    pdf_url: null, cover_url: null, page_count: 24, archive_provider: "r2", pdf_r2_key: `acervo/IR ${n}.pdf`,
    cover_r2_key: `capas/${n}.webp`, active: true, available_at: "2020-01-01T00:00:00.000Z",
  };
});
const mock = await startMockPostgrest(fixtures, MOCK_PORT);
const READER_ID = fixtures.editions[0].id;

const env = {
  ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "chave-publicavel-local",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "chave-publicavel-local", NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production",
  R2_EDITIONS_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, R2_EDITIONS_BUCKET: "edicoes", R2_EDITIONS_ACCESS_KEY_ID: "local",
  R2_EDITIONS_SECRET_ACCESS_KEY: "local", PORTAL_REVALIDATE_SECRET: "s".repeat(40),
};
function run(args, background = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [require.resolve("next/dist/bin/next", { paths: [SITE] }), ...args], { cwd: SITE, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; child.stdout.on("data", (d) => { out += d; if (background && /Ready|started server|Local:/.test(out)) resolve(child); });
    child.stderr.on("data", (d) => { out += d; });
    child.on("exit", (code) => (code === 0 ? resolve(out) : reject(new Error(`next ${args[0]} saiu com ${code}\n${out.slice(-2500)}`))));
  });
}
if (flags.includes("--build")) { console.log("build…"); await run(["build"]); }
const server = await run(["start", "-p", String(PORT), "-H", "127.0.0.1"], true);
await wait(1500);

const snap = () => ({ supabase: mock.total(), s3head: s3.head, s3get: s3.get, s3MB: +(s3.bytes / 1048576).toFixed(2) });
const diff = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, +(b[k] - a[k]).toFixed(2)]));
async function http_(path, headers = {}, method = "GET") {
  const r = await fetch(ORIGIN + path, { headers, method });
  const body = method === "HEAD" ? new ArrayBuffer(0) : await r.arrayBuffer();
  return { status: r.status, bytes: body.byteLength, etag: r.headers.get("etag") };
}
const result = { label: LABEL, scenarios: {} };
async function scenario(name, fn) {
  const before = snap(); const t0 = Date.now(); const extra = await fn();
  result.scenarios[name] = { ...diff(before, snap()), ms: Date.now() - t0, ...extra };
  console.log(name, JSON.stringify(result.scenarios[name]));
}

// aquece (primeira leitura de cada cache) fora da contagem
await http_("/api/jornal-online/editions"); await http_(`/api/jornal-online/editions/${READER_ID}/pdf`, {}, "HEAD");

await scenario("lista x10", async () => {
  let bytes = 0; for (let i = 0; i < 10; i++) bytes += (await http_("/api/jornal-online/editions")).bytes; return { respKB: +(bytes / 10 / 1024).toFixed(1) };
});
await scenario("leitura por id x10 (só P1)", async () => {
  const statuses = new Set(); let bytes = 0;
  for (let i = 0; i < 10; i++) { const r = await http_(`/api/jornal-online/editions?id=${READER_ID}`); statuses.add(r.status); bytes += r.bytes; }
  return { status: [...statuses].join(","), respKB: +(bytes / 10 / 1024).toFixed(1) };
});
await scenario("PDF: 10 blocos Range de 256 KB", async () => {
  for (let i = 0; i < 10; i++) await http_(`/api/jornal-online/editions/${READER_ID}/pdf`, { Range: `bytes=${i * 262144}-${(i + 1) * 262144 - 1}` });
});
await scenario("PDF: 10 HEAD", async () => { for (let i = 0; i < 10; i++) await http_(`/api/jornal-online/editions/${READER_ID}/pdf`, {}, "HEAD"); });
await scenario("PDF: 5 revalidações If-None-Match (arquivo inalterado)", async () => {
  const statuses = new Set(); let bytes = 0;
  for (let i = 0; i < 5; i++) { const r = await http_(`/api/jornal-online/editions/${READER_ID}/pdf`, { "If-None-Match": ETAG }); statuses.add(r.status); bytes += r.bytes; }
  return { status: [...statuses].join(","), respMB: +(bytes / 1048576).toFixed(2) };
});

// ---------- retirada de edição + aviso "edition" do sistema ----------
if (LABEL !== "antes") {
  const target = fixtures.editions[1];
  await scenario("retirada + aviso edition", async () => {
    target.active = false;
    const stale = (await (await fetch(`${ORIGIN}/api/jornal-online/editions`)).json()).items.some((e) => e.id === target.id);
    const rv = await fetch(`${ORIGIN}/api/revalidar`, { method: "POST", headers: { Authorization: `Bearer ${"s".repeat(40)}`, "Content-Type": "application/json" }, body: JSON.stringify({ events: ["edition"] }) });
    const listed = (await (await fetch(`${ORIGIN}/api/jornal-online/editions`)).json()).items.some((e) => e.id === target.id);
    const byId = (await fetch(`${ORIGIN}/api/jornal-online/editions?id=${target.id}`)).status;
    const pdf = (await fetch(`${ORIGIN}/api/jornal-online/editions/${target.id}/pdf`, { method: "HEAD" })).status;
    return { antesDoAviso: stale ? "ainda listada (cache)" : "já fora", aviso: rv.status, depois: listed ? "AINDA LISTADA" : "fora da lista", porId: byId, pdf };
  });
}

// ---------- página de leitura real no Chrome (o que o navegador pede) ----------
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe",
  ["--headless=new", "--disable-gpu", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${SITE}/../../../cdp-prof-${LABEL}-${Date.now()}`, "about:blank"], { stdio: "ignore" });
let list; for (let i = 0; i < 40; i++) { try { list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json(); if (list.find((t) => t.type === "page")) break; } catch {} await wait(300); }
const ws = new WebSocket(list.find((t) => t.type === "page").webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const apiReqs = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); return; }
  if (m.method === "Network.requestWillBeSent" && m.params.request.url.includes("/api/")) apiReqs.set(m.params.requestId, { url: new URL(m.params.request.url).pathname + new URL(m.params.request.url).search, bytes: 0 });
  if (m.method === "Network.loadingFinished" && apiReqs.has(m.params.requestId)) apiReqs.get(m.params.requestId).bytes = m.params.encodedDataLength;
};
const call = (method, params = {}) => new Promise((r) => { const my = ++id; pending.set(my, r); ws.send(JSON.stringify({ id: my, method, params })); });
await call("Network.enable"); await call("Page.enable");
await scenario("página de leitura (Chrome, 1ª visita)", async () => {
  apiReqs.clear(); await call("Page.navigate", { url: `${ORIGIN}/jornal-online/${READER_ID}` }); await wait(12000);
  const reqs = [...apiReqs.values()];
  return { apiRequests: reqs.map((r) => r.url.replace(READER_ID, "<id>")).join(" | "), apiKB: +(reqs.reduce((s, r) => s + r.bytes, 0) / 1024).toFixed(1) };
});
ws.close(); chrome.kill();

writeFileSync(`${SITE}/medicao-jornal-online-${LABEL}.json`, JSON.stringify(result, null, 2));
server.kill(); await mock.close(); s3server.close(); process.exit(0);
