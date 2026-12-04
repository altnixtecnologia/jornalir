// Supabase/PostgREST SIMULADO para medir consultas do portal localmente (nenhum serviço externo).
// Implementa só o necessário: select de views públicas com eq/in/order/limit/range, count exact (HEAD/Prefer),
// maybeSingle (Accept: application/vnd.pgrst.object+json) e RPC search_public_articles. Conta cada requisição.
import http from "node:http";

export function createFixtures() {
  const sections = [{ id: "s1", slug: "geral", name: "Geral" }, { id: "s2", slug: "esporte", name: "Esporte" }];
  const localities = [{ id: "l1", slug: "sjs", name: "São João do Sul", scope: "city" }, { id: "l0", slug: "geral", name: "Geral", scope: "general" }];
  const articles = Array.from({ length: 40 }, (_, i) => ({
    id: `a${String(i).padStart(3, "0")}`, slug: `materia-${i}`, title: `Matéria ${i}`, subtitle: `Subtítulo ${i}`, body: `<p>Texto ${i}.</p>`,
    source_url: null, section_id: i % 2 ? "s2" : "s1", locality_id: i % 3 ? "l1" : "l0", urgent: false,
    published_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), editorial_edited_at: null, status: "published",
  }));
  const media = articles.map((a) => ({ article_id: a.id, media_id: `m-${a.id}`, role: "cover", sort_order: 0, url: `https://cdn.test/${a.id}.webp`, alt_text: null, caption: null, credit: null, width: 1200, height: 800 }));
  const placements = [
    ...articles.slice(0, 4).map((a, i) => ({ article_id: a.id, type: "mainCover", pinned: false, pinned_rank: null, created_at: `2026-12-01T00:0${i}:00Z` })),
    ...articles.slice(4, 7).map((a, i) => ({ article_id: a.id, type: "highlightStrip", pinned: false, pinned_rank: null, created_at: `2026-12-01T00:0${i}:00Z` })),
    ...articles.slice(7, 14).map((a, i) => ({ article_id: a.id, type: "latestNews", pinned: false, pinned_rank: null, created_at: `2026-12-01T00:0${i}:00Z` })),
    ...articles.slice(14, 18).map((a, i) => ({ article_id: a.id, type: "localSpotlight", pinned: false, pinned_rank: null, created_at: `2026-12-01T00:0${i}:00Z` })),
  ];
  const adSlots = Array.from({ length: 6 }, (_, i) => ({ slot_number: i + 1, active: true, rotation_interval_ms: 5000, transition_effect: "fade", fit_mode: "contain", has_media: true, managed_by_panel: true }));
  const adMedia = adSlots.map((s) => ({ slot_number: s.slot_number, id: `ad${s.slot_number}`, image_url: `https://cdn.test/ad${s.slot_number}.webp`, alt_text: "Patrocinador", href: null, sort_order: 0, rotation_interval_ms: 5000, transition_effect: "fade", fit_mode: "contain" }));
  return { sections, localities, articles, media, placements, adSlots, adMedia, offer: [{ id: 1, assine_enabled: true }] };
}

function parseFilter(value) {
  const m = value.match(/^(eq|in|gte|lte|neq)\.(.*)$/);
  if (!m) return null;
  if (m[1] === "in") return { op: "in", value: m[2].replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, "")) };
  return { op: m[1], value: m[2] };
}

export async function startMockPostgrest(fixtures = createFixtures(), port = 0) {
  const counts = new Map();
  const log = [];
  let failNext = 0;
  const tables = () => ({
    public_editorial_sections: fixtures.sections,
    public_localities: fixtures.localities,
    public_articles: fixtures.articles.filter((a) => a.status === "published"),
    public_article_media: fixtures.media.filter((m) => fixtures.articles.find((a) => a.id === m.article_id && a.status === "published")),
    public_article_placements: fixtures.placements.filter((p) => fixtures.articles.find((a) => a.id === p.article_id && a.status === "published")),
    public_site_ad_slots: fixtures.adSlots,
    public_site_ad_media: fixtures.adMedia,
    site_offer_settings: fixtures.offer,
    // Jornal Online (medição P1/P3, 04/12/2026)
    newspaper_editions: fixtures.editions ?? [],
  });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const name = url.pathname.replace(/^\/rest\/v1\//, "");
    counts.set(name, (counts.get(name) ?? 0) + 1);
    log.push(name);
    if (failNext > 0) { failNext -= 1; res.writeHead(503, { "content-type": "application/json" }); res.end(JSON.stringify({ message: "simulado" })); return; }
    let rows;
    if (name.startsWith("rpc/")) rows = [];
    else rows = tables()[name];
    if (!rows) { res.writeHead(404, { "content-type": "application/json" }); res.end(JSON.stringify({ code: "PGRST205", message: "not found" })); return; }
    rows = [...rows];
    for (const [key, raw] of url.searchParams) {
      if (["select", "order", "limit", "offset"].includes(key)) continue;
      const f = parseFilter(raw); if (!f) continue;
      rows = rows.filter((r) => f.op === "eq" ? String(r[key]) === f.value : f.op === "in" ? f.value.includes(String(r[key]))
        : f.op === "gte" ? String(r[key]) >= f.value : f.op === "lte" ? String(r[key]) <= f.value : String(r[key]) !== f.value);
    }
    const order = url.searchParams.get("order");
    if (order) {
      const parts = order.split(",").map((p) => p.split("."));
      rows.sort((a, b) => { for (const [col, dir] of parts) { if (a[col] === b[col]) continue; return (a[col] < b[col] ? -1 : 1) * (dir === "desc" ? -1 : 1); } return 0; });
    }
    const total = rows.length;
    const range = req.headers["range"];
    if (range) { const [a, b] = range.split("-").map(Number); rows = rows.slice(a, b + 1); }
    const limit = url.searchParams.get("limit"); if (limit) rows = rows.slice(0, Number(limit));
    const headers = { "content-type": "application/json", "content-range": `0-${Math.max(0, rows.length - 1)}/${total}` };
    if (req.method === "HEAD") { res.writeHead(200, headers); res.end(); return; }
    if (String(req.headers["accept"] ?? "").includes("vnd.pgrst.object")) {
      res.writeHead(rows.length ? 200 : 406, headers); res.end(rows.length ? JSON.stringify(rows[0]) : JSON.stringify({ code: "PGRST116", message: "0 rows" })); return;
    }
    res.writeHead(200, headers); res.end(JSON.stringify(rows));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${server.address().port}`, fixtures,
    total: () => log.length, counts: () => Object.fromEntries(counts), reset: () => { counts.clear(); log.length = 0; },
    failNext: (n) => { failNext = n; },
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
  };
}
