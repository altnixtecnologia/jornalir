// Medição P0 estritamente local: usa Supabase e R2 simulados e executa o
// handler real do Worker. Não abre o domínio publicado e não faz rede.
import { handleRequest } from "../../../../workers/edition-delivery/src/index.mjs";

const EDITIONS = 498;
const PAGE_SIZE = 24;
const COVER_BYTES = 96 * 1024;
const PDF_BYTES = 6_158_191;
const PDF_CHUNK = 512 * 1024;
const textEncoder = new TextEncoder();
const originalFetch = globalThis.fetch;

const ids = Array.from({ length: EDITIONS }, (_, index) => `9f2a3b10-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);

function item(id, index) {
  return {
    id,
    title: `Edição ${index + 1}`,
    dateLabel: "08/12/2026",
    category: `Edição ${index + 1}`,
    editionNumber: index + 1,
    pdfPath: `https://midia.local/editions/${id}/pdf`,
    sourceUrl: `https://midia.local/editions/${id}/pdf`,
    coverUrl: `https://midia.local/editions/${id}/cover`,
    archiveProvider: "r2",
  };
}

const allItems = ids.map(item);

function jsonBytes(value) {
  return textEncoder.encode(JSON.stringify(value)).byteLength;
}

function apiPageBytes(page) {
  const start = (page - 1) * PAGE_SIZE;
  const items = allItems.slice(start, start + PAGE_SIZE);
  return jsonBytes({ ok: true, items, pagination: { page, pageSize: PAGE_SIZE, total: EDITIONS, totalPages: Math.ceil(EDITIONS / PAGE_SIZE), hasMore: start + PAGE_SIZE < EDITIONS } });
}

const env = {
  DELIVERY_ENABLED: "true",
  ALLOWED_ORIGINS: "http://localhost:3000",
  SUPABASE_URL: "https://supabase.local",
  SUPABASE_ANON_KEY: "local-anon",
  EDITIONS: {
    async head(key) {
      const pdf = key.endsWith(".pdf");
      return { size: pdf ? PDF_BYTES : COVER_BYTES, httpEtag: pdf ? '"pdf-v1"' : '"cover-v1"', uploaded: new Date("2026-12-01T12:00:00Z"), httpMetadata: { contentType: pdf ? "application/pdf" : "image/webp" } };
    },
    async get(key, options) {
      const pdf = key.endsWith(".pdf");
      const total = pdf ? PDF_BYTES : COVER_BYTES;
      const requested = options?.range;
      const length = requested?.suffix
        ? Math.min(requested.suffix, total)
        : Math.min(requested?.length ?? total, total - (requested?.offset ?? 0));
      const offset = requested?.suffix ? total - length : requested?.offset ?? 0;
      return {
        size: total,
        httpEtag: pdf ? '"pdf-v1"' : '"cover-v1"',
        uploaded: new Date("2026-12-01T12:00:00Z"),
        httpMetadata: { contentType: pdf ? "application/pdf" : "image/webp" },
        range: requested ? { offset, length } : undefined,
        body: new Blob([new Uint8Array(length)]).stream(),
      };
    },
  },
};

globalThis.fetch = async (url) => {
  const parsed = new URL(String(url));
  const id = parsed.searchParams.get("id")?.replace(/^eq\./, "") ?? ids[0];
  const index = Math.max(0, ids.indexOf(id));
  return Response.json([{ id, active: true, available_at: "2026-11-01T00:00:00Z", archive_provider: "r2", pdf_r2_key: `editions/${index + 1}.pdf`, cover_r2_key: `covers/${index + 1}.webp`, edition_number: index + 1 }]);
};

async function workerBytes(id, kind, init) {
  const result = await handleRequest(new Request(`https://midia.local/editions/${id}/${kind}`, init), env);
  return (await result.arrayBuffer()).byteLength;
}

const results = [];
function add(scenario, beforeVercel, afterVercel, afterR2, note) {
  results.push({ scenario, beforeVercel, afterVercel, afterR2, note });
}

// HTML/RSC/JSON pequenos continuam na Vercel; imagens editoriais e anúncios
// já eram R2. Nesses cenários a correção P0 não cria tráfego pesado novo.
add("Home", 0, 0, 0, "delta de mídia da correção P0; HTML/RSC não modelado");
add("Matéria", 0, 0, 0, "delta de mídia da correção P0; fotos já são R2");
add("Galeria extensa", 0, 0, 0, "mídia já é R2; lotes existentes preservados");

const fullApiBefore = jsonBytes({ ok: true, items: allItems });
const firstApiAfter = apiPageBytes(1);
const singleApiAfter = jsonBytes({ ok: true, items: [allItems[0]] });
let firstCovers = 0;
for (const id of ids.slice(0, PAGE_SIZE)) firstCovers += await workerBytes(id, "cover");
add("Abertura do Jornal Online", fullApiBefore + PAGE_SIZE * COVER_BYTES, firstApiAfter, firstCovers, "janela local comparável de 24 capas; antes a lista JSON já vinha completa");

let pagedApi = 0;
for (let page = 1; page <= Math.ceil(EDITIONS / PAGE_SIZE); page += 1) pagedApi += apiPageBytes(page);
let allCovers = 0;
for (const id of ids) allCovers += await workerBytes(id, "cover");
add("Rolagem/carga completa do acervo", fullApiBefore + EDITIONS * COVER_BYTES, pagedApi, allCovers, "se o leitor pedir conscientemente todas as páginas");

let readBytes = 0;
for (let part = 0; part < 4; part += 1) {
  const start = part * PDF_CHUNK;
  readBytes += await workerBytes(ids[0], "pdf", { headers: { Range: `bytes=${start}-${start + PDF_CHUNK - 1}` } });
}
add("Leitura inicial do PDF", PDF_BYTES, singleApiAfter, readBytes, "simulação de quatro blocos de 512 KiB sob demanda");

const reopened = await workerBytes(ids[0], "pdf", { headers: { "If-None-Match": '"pdf-v1"' } });
add("Reabertura do PDF", PDF_BYTES, singleApiAfter, reopened, "ETag 304: zero byte de arquivo");
add("Aba aberta e inativa (10 min)", 0, 0, 0, "nenhum timer/polling criado");
add("Navegação pelo aplicativo", fullApiBefore + PAGE_SIZE * COVER_BYTES, firstApiAfter, firstCovers, "WebView usa o mesmo portal e a mesma paginação");

console.log(JSON.stringify({ fixture: { editions: EDITIONS, coverBytes: COVER_BYTES, pdfBytes: PDF_BYTES, pageSize: PAGE_SIZE }, results }, null, 2));
globalThis.fetch = originalFetch;
