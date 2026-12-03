import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildInstagramCaption, INSTAGRAM_CAPTION_MAX, INSTAGRAM_CONTINUATION, plainParagraphs } from "../src/lib/social/instagramCaption";
import { describeInstagramPlan, orderInstagramPhotos, planInstagramSlides, type InstagramPhoto } from "../src/lib/social/instagramSlides";
import { createInstagramPublisher, instagramConfigFromEnv } from "../src/lib/social/instagramGraph";
import { processInstagramPublications, type InstagramWorkerDeps } from "../src/lib/social/instagramWorker";
import type { FinishInput } from "../src/lib/social/socialPublicationWorker";
import type { SocialPublicationRow } from "../src/lib/social/socialTypes";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const photos = (n: number): InstagramPhoto[] => Array.from({ length: n }, (_, i) => ({ mediaId: "m" + (i + 1), url: `https://cdn.test/${i + 1}.webp` }));
const shape = (n: number) => { const p = planInstagramSlides(photos(n)); return [p.singles, p.doubles, p.slides.length, p.excess.length]; };

// ---------- Fotos ----------
test("ordem: capa sempre primeiro e individual; galeria na ordem; capa repetida na galeria não duplica", () => {
  const ordered = orderInstagramPhotos([
    { mediaId: "g2", role: "gallery", sortOrder: 2, url: "https://cdn.test/g2.jpg" },
    { mediaId: "c", role: "cover", sortOrder: 0, url: "https://cdn.test/c.jpg" },
    { mediaId: "c", role: "gallery", sortOrder: 0, url: "https://cdn.test/c.jpg" },
    { mediaId: "g1", role: "gallery", sortOrder: 1, url: "https://cdn.test/g1.jpg" },
    { mediaId: "sem-url", role: "gallery", sortOrder: 3, url: null },
  ]);
  assert.deepEqual(ordered.map((p) => p.mediaId), ["c", "g1", "g2"]);
});

test("plano de quadros: exemplos pedidos e limite do carrossel (20)", () => {
  assert.deepEqual(shape(1), [1, 0, 1, 0]);
  assert.deepEqual(shape(7), [7, 0, 7, 0]);
  assert.deepEqual(shape(20), [20, 0, 20, 0]);
  assert.deepEqual(shape(21), [19, 1, 20, 0]);
  assert.deepEqual(shape(25), [15, 5, 20, 0]);
  assert.deepEqual(shape(30), [10, 10, 20, 0]);
  assert.deepEqual(shape(39), [1, 19, 20, 0]);
  assert.deepEqual(shape(40), [1, 19, 20, 1], "40: capa + 19 duplas e 1 excedente informado");
  assert.deepEqual(shape(45), [1, 19, 20, 6]);
  const p30 = planInstagramSlides(photos(30));
  assert.equal(p30.slides[0].kind, "single");
  assert.deepEqual(p30.slides[0].photos.map((p) => p.mediaId), ["m1"], "capa individual");
  assert.deepEqual(p30.slides[10].photos.map((p) => p.mediaId), ["m11", "m12"], "as últimas são agrupadas, em ordem");
  assert.deepEqual(p30.slides[19].photos.map((p) => p.mediaId), ["m29", "m30"]);
  for (const n of [1, 20, 21, 30, 39, 40, 60]) assert.ok(planInstagramSlides(photos(n)).slides.length <= 20);
  assert.match(describeInstagramPlan(planInstagramSlides(photos(40))), /1 excedente/);
});

// ---------- Legenda ----------
test("legenda: título em caixa alta, subtítulo e texto; sem Markdown/HTML/links", () => {
  const out = buildInstagramCaption({
    title: "Prefeitura inaugura **ponte**", subtitle: "Obra liga dois bairros",
    body: "<p>Primeiro &amp; único parágrafo com <a href=\"https://x.test\">link</a>.</p><p>Veja [o vídeo](https://y.test) aqui.</p>",
  });
  assert.equal(out.caption, "PREFEITURA INAUGURA PONTE\n\nObra liga dois bairros\n\nPrimeiro & único parágrafo com link.\n\nVeja o vídeo aqui.");
  assert.equal(out.truncated, false);
  assert.deepEqual(plainParagraphs("# Título\n\nTexto com https://site.test/abc fim."), ["Título", "Texto com fim."]);
});

test("legenda longa: corta por parágrafos inteiros, reserva a continuação, nunca passa de 2.200", () => {
  const paragraphs = Array.from({ length: 12 }, (_, i) => `Parágrafo ${i + 1}. ` + "Frase completa do texto da matéria. ".repeat(8).trim());
  const out = buildInstagramCaption({ title: "Título", subtitle: "Sub", body: paragraphs.join("\n\n") });
  assert.equal(out.truncated, true);
  assert.ok(out.caption.length <= INSTAGRAM_CAPTION_MAX);
  assert.ok(out.caption.endsWith("\n\n" + INSTAGRAM_CONTINUATION));
  const kept = out.caption.slice(0, -(INSTAGRAM_CONTINUATION.length + 2)).split("\n\n").slice(2);
  for (const paragraph of kept) assert.ok(paragraphs.includes(paragraph) || paragraphs.some((p) => p.startsWith(paragraph)), "só texto original");
});

test("legenda longa sem parágrafos: corta por frases completas", () => {
  const body = Array.from({ length: 120 }, (_, i) => `Esta é a frase número ${i + 1} do texto.`).join(" ");
  const out = buildInstagramCaption({ title: "T", body });
  assert.ok(out.caption.length <= INSTAGRAM_CAPTION_MAX);
  const text = out.caption.split("\n\n")[1];
  assert.match(text, /do texto\.$/, "termina numa frase inteira");
});

// ---------- API oficial (simulada) ----------
type Call = { method: string; url: string; body: string };
function meta(responses: Array<{ status: number; body: unknown } | Error>) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ method: String(init.method), url, body: String(init.body ?? "") });
    const next = responses.shift();
    if (!next) throw new Error("chamada inesperada");
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body), { status: next.status });
  };
  return { calls, fetchImpl };
}
const CONFIG = { igUserId: "17841400000000000", accessToken: "IGTOKEN-NAO-PODE-APARECER-123456", graphVersion: "v27.0" };
const noSleep = { sleep: async () => undefined };

test("config: conta do Instagram + token próprio ou o token da Página", () => {
  assert.equal(instagramConfigFromEnv({}), null);
  assert.equal(instagramConfigFromEnv({ JORNALIR_INSTAGRAM_USER_ID: "17841400000000000", JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN: "x".repeat(30) })?.accessToken, "x".repeat(30));
  assert.equal(instagramConfigFromEnv({ JORNALIR_INSTAGRAM_USER_ID: "17841400000000000", JORNALIR_INSTAGRAM_ACCESS_TOKEN: "y".repeat(30), JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN: "x".repeat(30) })?.accessToken, "y".repeat(30));
});

test("foto única: contêiner com image_url + legenda, espera FINISHED e media_publish; token nunca na URL do POST", async () => {
  const m = meta([
    { status: 200, body: { id: "C1" } },
    { status: 200, body: { status_code: "IN_PROGRESS" } },
    { status: 200, body: { status_code: "FINISHED" } },
    { status: 200, body: { id: "MEDIA9" } },
    { status: 200, body: { permalink: "https://www.instagram.com/p/abc/" } },
  ]);
  const result = await createInstagramPublisher(CONFIG, m.fetchImpl, noSleep).publishImages({ imageUrls: ["https://r2.test/a.jpg"], caption: "LEGENDA" });
  assert.deepEqual(result, { kind: "published", externalId: "MEDIA9", externalUrl: "https://www.instagram.com/p/abc/" });
  assert.equal(m.calls[0].url, "https://graph.facebook.com/v27.0/17841400000000000/media");
  const body = new URLSearchParams(m.calls[0].body);
  assert.equal(body.get("image_url"), "https://r2.test/a.jpg");
  assert.equal(body.get("caption"), "LEGENDA");
  assert.equal(body.get("is_carousel_item"), null);
  assert.ok(!m.calls[0].url.includes(CONFIG.accessToken));
  assert.equal(new URLSearchParams(m.calls[3].body).get("creation_id"), "C1");
});

test("carrossel: um contêiner por imagem (is_carousel_item), depois CAROUSEL com children e legenda", async () => {
  const m = meta([
    { status: 200, body: { id: "I1" } }, { status: 200, body: { id: "I2" } }, { status: 200, body: { id: "I3" } },
    { status: 200, body: { id: "CAR" } }, { status: 200, body: { status_code: "FINISHED" } },
    { status: 200, body: { id: "MEDIA" } }, { status: 200, body: {} },
  ]);
  const result = await createInstagramPublisher(CONFIG, m.fetchImpl, noSleep).publishImages({ imageUrls: ["https://r2.test/1.jpg", "https://r2.test/2.jpg", "https://r2.test/3.jpg"], caption: "L" });
  assert.equal(result.kind, "published");
  assert.equal(new URLSearchParams(m.calls[1].body).get("is_carousel_item"), "true");
  assert.equal(new URLSearchParams(m.calls[0].body).get("caption"), null, "legenda só no carrossel");
  const carousel = new URLSearchParams(m.calls[3].body);
  assert.equal(carousel.get("media_type"), "CAROUSEL");
  assert.equal(carousel.get("children"), "I1,I2,I3");
  assert.equal(carousel.get("caption"), "L");
  if (result.kind === "published") assert.equal(result.externalUrl, "https://www.instagram.com/", "sem permalink, link genérico seguro");
});

test("falhas: antes de publicar = falha (nada publicado); sem resposta no media_publish = incerto; > 20 recusado; sem token nas mensagens", async () => {
  const perm = meta([{ status: 400, body: { error: { code: 10, message: "perm " + CONFIG.accessToken } } }]);
  const r1 = await createInstagramPublisher(CONFIG, perm.fetchImpl, noSleep).publishImages({ imageUrls: ["https://r2.test/a.jpg"], caption: "" });
  assert.equal(r1.kind, "failed");
  if (r1.kind === "failed") { assert.equal(r1.errorKind, "permission"); assert.ok(!r1.message.includes(CONFIG.accessToken)); }
  const err = meta([{ status: 200, body: { id: "C" } }, { status: 200, body: { status_code: "ERROR" } }]);
  assert.equal((await createInstagramPublisher(CONFIG, err.fetchImpl, noSleep).publishImages({ imageUrls: ["https://r2.test/a.jpg"], caption: "" })).kind, "failed");
  const slow = meta([{ status: 200, body: { id: "C" } }, ...Array.from({ length: 6 }, () => ({ status: 200, body: { status_code: "IN_PROGRESS" } }))]);
  const r3 = await createInstagramPublisher(CONFIG, slow.fetchImpl, noSleep).publishImages({ imageUrls: ["https://r2.test/a.jpg"], caption: "" });
  assert.equal(r3.kind, "failed", "espera limitada: não fica consultando");
  assert.equal(slow.calls.length, 7);
  const lost = meta([{ status: 200, body: { id: "C" } }, { status: 200, body: { status_code: "FINISHED" } }, new Error("timeout")]);
  assert.equal((await createInstagramPublisher(CONFIG, lost.fetchImpl, noSleep).publishImages({ imageUrls: ["https://r2.test/a.jpg"], caption: "" })).kind, "uncertain");
  const many = meta([]);
  assert.equal((await createInstagramPublisher(CONFIG, many.fetchImpl, noSleep).publishImages({ imageUrls: Array(21).fill("https://r2.test/a.jpg"), caption: "" })).kind, "failed");
  assert.equal(many.calls.length, 0);
});

// ---------- Worker ----------
function row(partial: Partial<SocialPublicationRow & { preview: Record<string, unknown> }> = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000001", article_id: "a1", network: "instagram", mode: "manual", status: "processing", message: "LEGENDA",
    scheduled_for: null, link_url: null, link_override: null, homologation: false, republish_of: null, requested_by: "u", attempts: 1,
    next_attempt_at: null, external_post_id: null, external_url: null, shared_at: null, error_kind: null, last_error: null,
    created_at: "", updated_at: "", preview: {}, ...partial,
  } as SocialPublicationRow & { preview: Record<string, unknown> };
}
function worker(n: number, opts: { preview?: Record<string, unknown>; existing?: string[]; renderFails?: boolean; outcome?: "published" | "uncertain" | "failed" } = {}) {
  const finished: Array<FinishInput> = [];
  const stored = new Set(opts.existing ?? []);
  const rendered: string[] = [];
  const posted: string[][] = [];
  let removed = 0;
  let queue = [row({ preview: opts.preview ?? {} })];
  const deps: InstagramWorkerDeps = {
    claim: async () => { const out = queue; queue = []; return out; },
    loadArticle: async () => ({ status: "published", published_at: "2026-12-01T00:00:00Z", photos: photos(n) }),
    finish: async (_id, input) => { finished.push(input); },
    storage: {
      exists: async (key) => stored.has(key), put: async (key) => { stored.add(key); },
      publicUrl: (key) => "https://r2.test/" + key, removePublication: async () => { removed++; },
    },
    fetchSource: async () => Buffer.from("x"),
    render: async (slide) => { if (opts.renderFails) throw new Error("imagem corrompida"); rendered.push(slide.photos.map((p) => p.mediaId).join("+")); return Buffer.from("jpg"); },
    slideKey: (id, slide) => `social-temp/instagram/${id}/${slide.photos.map((p) => p.mediaId).join("-")}.jpg`,
    publisher: { publishImages: async ({ imageUrls }) => { posted.push(imageUrls); return opts.outcome === "uncertain" ? { kind: "uncertain", errorKind: "uncertain", message: "?" } : opts.outcome === "failed" ? { kind: "failed", errorKind: "auth", message: "token" } : { kind: "published", externalId: "M", externalUrl: "https://www.instagram.com/p/x/" }; } },
  };
  return { deps, finished, rendered, posted, get removed() { return removed; } };
}

test("worker: 30 fotos => 20 quadros (10 + 10 duplas), publica, registra e apaga os temporários", async () => {
  const w = worker(30);
  const report = await processInstagramPublications(w.deps);
  assert.equal(report.published, 1);
  assert.equal(w.posted[0].length, 20);
  assert.equal(w.rendered.filter((r) => r.includes("+")).length, 10);
  assert.equal(w.finished[0].outcome, "published");
  assert.equal(w.removed, 1);
});

test("worker: reaproveita quadros já gerados (nova tentativa) e não processa de novo", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const w = worker(3, { existing: [`social-temp/instagram/${id}/m1.jpg`, `social-temp/instagram/${id}/m2.jpg`] });
  const report = await processInstagramPublications(w.deps);
  assert.deepEqual([report.reused, report.generated], [2, 1]);
});

test("worker: 40 fotos sem confirmação => falha clara, nada gerado nem publicado; com confirmação publica 39", async () => {
  const no = worker(40);
  await processInstagramPublications(no.deps);
  assert.equal(no.finished[0].outcome, "failed");
  assert.match(no.finished[0].error ?? "", /40 fotos; cabem 39/);
  assert.equal(no.posted.length + no.rendered.length, 0);
  const yes = worker(40, { preview: { excessConfirmed: true } });
  await processInstagramPublications(yes.deps);
  assert.equal(yes.finished[0].outcome, "published");
  assert.equal(yes.posted[0].length, 20);
});

test("worker: imagem que falha = falha (nada publicado); incerto não apaga nem reenvia; sem fotos = falha", async () => {
  const bad = worker(2, { renderFails: true });
  await processInstagramPublications(bad.deps);
  assert.equal(bad.finished[0].outcome, "failed");
  assert.equal(bad.posted.length, 0);
  const unsure = worker(2, { outcome: "uncertain" });
  await processInstagramPublications(unsure.deps);
  assert.equal(unsure.finished[0].outcome, "uncertain");
  assert.equal(unsure.removed, 0);
  const none = worker(0);
  await processInstagramPublications(none.deps);
  assert.match(none.finished[0].error ?? "", /não tem fotografias/);
});

test("estrutura: Facebook intocado (claim/request próprios), Instagram só manual, sem processamento ao navegar", () => {
  const panelData = read("../src/lib/social/socialPanelData.server.ts");
  assert.match(panelData, /\.eq\("article_id", articleId\)\.eq\("network", "facebook"\)/, "histórico do Facebook filtrado por rede");
  const mig = read("../../../supabase/migrations/20261204100000_social_publications_instagram.sql");
  assert.doesNotMatch(mig, /function public\.(request_social_publication|claim_social_publications|retry_social_publication|invoke_social_publications_cron)\(/);
  assert.match(mig, /check \(network in \('facebook', 'instagram'\)\)/);
  assert.match(mig, /char_length\(v_caption\) > 2200/);
  const page = read("../src/app/sistema/editorial/materias/[id]/page.tsx");
  assert.doesNotMatch(page, /renderInstagramSlide|sharp/, "a página não processa imagens");
  const panel = read("../src/features/editorial/InstagramSharePanel.tsx");
  assert.doesNotMatch(panel, /setInterval|setTimeout/, "sem consulta periódica no navegador");
});

test("cota oficial lida antes de gerar imagens: esgotada ou credencial recusada param cedo; erro de leitura não bloqueia", async () => {
  const full = meta([{ status: 200, body: { data: [{ quota_usage: 100, config: { quota_total: 100, quota_duration: 86400 } }] } }]);
  const r1 = await createInstagramPublisher(CONFIG, full.fetchImpl, noSleep).checkQuota();
  assert.ok("kind" in r1 && r1.kind === "failed" && r1.errorKind === "rate_limit");
  assert.ok(full.calls[0].url.includes("/17841400000000000/content_publishing_limit?fields=quota_usage%2Cconfig"));
  const auth = meta([{ status: 400, body: { error: { code: 190, message: "expired" } } }]);
  const r2 = await createInstagramPublisher(CONFIG, auth.fetchImpl, noSleep).checkQuota();
  assert.ok("kind" in r2 && r2.kind === "failed" && r2.errorKind === "auth");
  const odd = meta([{ status: 500, body: { error: { code: 2, message: "temp" } } }]);
  assert.deepEqual(await createInstagramPublisher(CONFIG, odd.fetchImpl, noSleep).checkQuota(), { ok: true });
  const ok = meta([{ status: 200, body: { data: [{ quota_usage: 3, config: { quota_total: 100 } }] } }]);
  assert.deepEqual(await createInstagramPublisher(CONFIG, ok.fetchImpl, noSleep).checkQuota(), { ok: true });
  // No worker: cota esgotada => falha sem gerar nem publicar
  const w = worker(5);
  w.deps.publisher.checkQuota = async () => ({ kind: "failed", errorKind: "rate_limit", message: "Limite diário" });
  await processInstagramPublications(w.deps);
  assert.equal(w.finished[0].outcome, "failed");
  assert.equal(w.finished[0].errorKind, "rate_limit");
  assert.equal(w.rendered.length + w.posted.length, 0);
});
