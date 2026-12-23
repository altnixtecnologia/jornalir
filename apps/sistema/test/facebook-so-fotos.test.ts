import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFacebookPublisher } from "../src/lib/social/facebookGraph";
import { processSocialPublications, type FinishInput, type SocialWorkerDeps } from "../src/lib/social/socialPublicationWorker";
import { socialPhotoMediaIds, type SocialPublicationRow, type SocialPublisher } from "../src/lib/social/socialTypes";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TOKEN = "EAAtestTokenValue1234567890abcdef";
const CONFIG = { pageId: "1234567890", pageAccessToken: TOKEN, graphVersion: "v27.0" };
const IMG1 = "https://midia.example.com/natal-1.jpg";
const IMG2 = "https://midia.example.com/natal-2.jpg";
const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";

type Call = { url: string; body: URLSearchParams };
function fakeFetch(responses: Array<{ status: number; body: unknown } | Error>) {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url: string, init: RequestInit) => {
      calls.push({ url, body: new URLSearchParams(String(init.body ?? "")) });
      const next = responses.shift();
      if (!next) throw new Error("chamada inesperada à Meta");
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify(next.body), { status: next.status });
    },
  };
}

test("Graph: uma foto — post de foto publicado, sem link e sem legenda; usa o post_id", async () => {
  const meta = fakeFetch([{ status: 200, body: { id: "777", post_id: "1234567890_888" } }]);
  const result = await createFacebookPublisher(CONFIG, meta.fetch).publishPhotos({ caption: "  ", urls: [IMG1] });
  assert.deepEqual(result, { kind: "published", externalId: "1234567890_888", externalUrl: "https://www.facebook.com/1234567890_888" });
  assert.equal(meta.calls.length, 1);
  assert.equal(meta.calls[0].url, "https://graph.facebook.com/v27.0/1234567890/photos");
  assert.equal(meta.calls[0].body.get("url"), IMG1);
  assert.equal(meta.calls[0].body.get("published"), "true");
  assert.equal(meta.calls[0].body.has("caption"), false);
  assert.equal(meta.calls[0].body.has("link"), false);
  assert.ok(!meta.calls[0].url.includes(TOKEN));
});

test("Graph: uma foto com legenda envia caption", async () => {
  const meta = fakeFetch([{ status: 200, body: { id: "777", post_id: "1234567890_889" } }]);
  await createFacebookPublisher(CONFIG, meta.fetch).publishPhotos({ caption: "Feliz Natal!", urls: [IMG1] });
  assert.equal(meta.calls[0].body.get("caption"), "Feliz Natal!");
});

test("Graph: várias fotos — envia cada uma sem publicar e cria UM post com attached_media", async () => {
  const meta = fakeFetch([
    { status: 200, body: { id: "101" } }, { status: 200, body: { id: "102" } }, { status: 200, body: { id: "1234567890_900" } },
  ]);
  const result = await createFacebookPublisher(CONFIG, meta.fetch).publishPhotos({ caption: "", urls: [IMG1, IMG2] });
  assert.equal(result.kind, "published");
  assert.equal(meta.calls.length, 3);
  assert.equal(meta.calls[0].body.get("published"), "false");
  assert.equal(meta.calls[1].body.get("published"), "false");
  assert.equal(meta.calls[2].url, "https://graph.facebook.com/v27.0/1234567890/feed");
  assert.equal(meta.calls[2].body.get("attached_media[0]"), JSON.stringify({ media_fbid: "101" }));
  assert.equal(meta.calls[2].body.get("attached_media[1]"), JSON.stringify({ media_fbid: "102" }));
  assert.equal(meta.calls[2].body.has("message"), false);
  assert.equal(meta.calls[2].body.has("link"), false);
});

test("Graph: falha ao enviar uma foto antes de publicar é segura para repetir (nada publicado)", async () => {
  const limit = fakeFetch([{ status: 200, body: { id: "101" } }, { status: 400, body: { error: { code: 32, message: "limit" } } }]);
  const retry = await createFacebookPublisher(CONFIG, limit.fetch).publishPhotos({ caption: "", urls: [IMG1, IMG2] });
  assert.equal(retry.kind, "retry");
  assert.equal(limit.calls.length, 2, "não chega ao /feed");
  const timeout = fakeFetch([new Error("timeout")]);
  assert.equal((await createFacebookPublisher(CONFIG, timeout.fetch).publishPhotos({ caption: "", urls: [IMG1, IMG2] })).kind, "retry");
});

test("Graph: sem resposta ao PUBLICAR é incerto e nunca reenvia; endereço não https é recusado sem chamar a Meta", async () => {
  const single = fakeFetch([new Error("socket hang up")]);
  assert.equal((await createFacebookPublisher(CONFIG, single.fetch).publishPhotos({ caption: "", urls: [IMG1] })).kind, "uncertain");
  assert.equal(single.calls.length, 1);
  const multi = fakeFetch([{ status: 200, body: { id: "101" } }, { status: 200, body: { id: "102" } }, new Error("socket hang up")]);
  assert.equal((await createFacebookPublisher(CONFIG, multi.fetch).publishPhotos({ caption: "", urls: [IMG1, IMG2] })).kind, "uncertain");
  const insecure = fakeFetch([]);
  const refused = await createFacebookPublisher(CONFIG, insecure.fetch).publishPhotos({ caption: "", urls: ["http://x/a.jpg"] });
  assert.equal(refused.kind, "failed");
  assert.equal(insecure.calls.length, 0);
});

test("preview 'photos': só aceita 1 a 10 uuids válidos", () => {
  assert.deepEqual(socialPhotoMediaIds({ kind: "photos", mediaIds: [M1, M2] }), [M1, M2]);
  assert.equal(socialPhotoMediaIds({ kind: "link", mediaIds: [M1] }), null);
  assert.equal(socialPhotoMediaIds({ kind: "photos", mediaIds: [] }), null);
  assert.equal(socialPhotoMediaIds({ kind: "photos", mediaIds: ["x"] }), null);
  assert.equal(socialPhotoMediaIds({ kind: "photos", mediaIds: Array.from({ length: 11 }, () => M1) }), null);
  assert.equal(socialPhotoMediaIds(null), null);
});

// ---------- Worker ----------
function photoRow(partial: Partial<SocialPublicationRow> = {}): SocialPublicationRow {
  return {
    id: "p1", article_id: "a1", network: "facebook", mode: "scheduled", status: "processing", message: "", scheduled_for: null, link_url: null,
    link_override: null, homologation: false, republish_of: null, requested_by: "u1", attempts: 1, next_attempt_at: null,
    external_post_id: null, external_url: null, shared_at: null, error_kind: null, last_error: null,
    created_at: "2026-12-23T10:00:00Z", updated_at: "2026-12-23T10:00:00Z", preview: { kind: "photos", mediaIds: [M1, M2] }, ...partial,
  };
}
function harness(opts: { row?: SocialPublicationRow; urls?: string[]; publisher?: Partial<SocialPublisher> } = {}) {
  const finished: Array<{ id: string } & FinishInput> = [];
  const sent: Array<{ caption: string; urls: string[] }> = [];
  let pageChecks = 0;
  let queue = [opts.row ?? photoRow()];
  const deps: SocialWorkerDeps = {
    claim: async () => { const out = queue; queue = []; return out; },
    loadArticle: async () => ({ slug: "natal", status: "published", published_at: "2026-12-23T09:00:00Z" }),
    finish: async (id, input) => { finished.push({ id, ...input }); },
    checkPublicPage: async () => { pageChecks++; return { ok: true }; },
    loadPhotoUrls: async () => opts.urls ?? [IMG1, IMG2],
    publisher: {
      network: "facebook",
      refreshLinkPreview: async () => { throw new Error("não deve atualizar prévia de link"); },
      publishLink: async () => { throw new Error("não deve publicar link"); },
      publishPhotos: async (input) => { sent.push(input); return { kind: "published", externalId: "1_2", externalUrl: "https://www.facebook.com/1_2" }; },
      ...opts.publisher,
    } as SocialPublisher,
    baseUrl: null, // domínio novo NÃO liberado: o modo fotos não depende disso
    now: () => new Date("2026-12-23T12:00:00Z"),
  };
  return { deps, finished, sent, pageChecks: () => pageChecks };
}

test("worker 'só fotos': publica sem link, sem prova de página e sem domínio oficial", async () => {
  const h = harness();
  const report = await processSocialPublications(h.deps);
  assert.deepEqual(report, { claimed: 1, published: 1, retried: 0, failed: 0, uncertain: 0 });
  assert.deepEqual(h.sent, [{ caption: "", urls: [IMG1, IMG2] }]);
  assert.equal(h.pageChecks(), 0);
  assert.equal(h.finished[0].outcome, "published");
  assert.equal(h.finished[0].linkUrl, undefined);
});

test("worker 'só fotos': foto indisponível falha com mensagem clara e não publica", async () => {
  const h = harness({ urls: [IMG1] });
  const report = await processSocialPublications(h.deps);
  assert.equal(report.failed, 1);
  assert.equal(h.sent.length, 0);
  assert.match(h.finished[0].error ?? "", /não estão mais disponíveis/);
});

test("worker 'só fotos': retry com espera; incerto nunca reenvia", async () => {
  const retry = harness({ publisher: { publishPhotos: async () => ({ kind: "retry", errorKind: "rate_limit", message: "limite" }) } });
  const r1 = await processSocialPublications(retry.deps);
  assert.equal(r1.retried, 1);
  assert.equal(retry.finished[0].outcome, "retry");
  const uncertain = harness({ publisher: { publishPhotos: async () => ({ kind: "uncertain", errorKind: "uncertain", message: "sem resposta" }) } });
  const r2 = await processSocialPublications(uncertain.deps);
  assert.equal(r2.uncertain, 1);
  assert.equal(uncertain.finished[0].outcome, "uncertain");
});

// ---------- Ação, painel e migration ----------
test("ação: valida fotos da própria matéria e grava preview.kind = photos", () => {
  const action = read("../src/app/sistema/editorial/materias/socialActions.ts");
  assert.match(action, /photoMediaIds\?: string\[\]/);
  assert.match(action, /preview = \{ \.\.\.preview, kind: "photos", mediaIds: photoIds \}/);
  assert.match(action, /não pertence a esta matéria/);
});

test("painel: chave de 3 modos (matéria normal por padrão), fotos sem link e programação liberada", () => {
  const panel = read("../src/features/editorial/SocialSharePanel.tsx");
  assert.match(panel, /useState<PostKind>\("link"\)/);
  assert.match(panel, /\["link", "Matéria normal"\], \["photo", "1 foto"\], \["photos", "Várias fotos"\]/);
  assert.match(panel, /photoMediaIds: photoKind \? picked : undefined/);
  assert.match(panel, /homologation && !photoKind\s*\n\s*\? \[/);
});

test("painel: o seletor de tipo só trava por permissão/estado, nunca pelo bloqueio do link", () => {
  const panel = read("../src/features/editorial/SocialSharePanel.tsx");
  assert.match(panel, /const baseBlocked = !integration\.installed/);
  assert.match(panel, /<fieldset className="social-share-when" disabled=\{baseBlocked \|\| pending\}>\s*\n\s*<legend className="field-label">O que publicar<\/legend>/);
});

test("migration 'só fotos': aditiva, valida fotos da matéria, libera programar em homologação só para photos", () => {
  const sql = read("../../../supabase/migrations/20261223100000_facebook_so_fotos.sql");
  assert.match(sql, /v_photos boolean := coalesce\(p_preview->>'kind', ''\) = 'photos'/);
  assert.match(sql, /if p_mode <> 'manual' and not v_photos then/);
  assert.match(sql, /v_homologation := not v_photos;/);
  assert.match(sql, /not between 1 and 10/);
  assert.match(sql, /article_media am where am\.article_id = p_article_id/);
  assert.match(sql, /coalesce\(sp\.preview->>'kind', ''\) = 'photos'/);
  assert.doesNotMatch(sql, /\b(drop|delete|truncate)\b\s+(table|from)/i);
  assert.ok(read("../../../supabase/rollback/20261223100000_facebook_so_fotos.rollback.sql").includes("claim_social_publications"));
});
