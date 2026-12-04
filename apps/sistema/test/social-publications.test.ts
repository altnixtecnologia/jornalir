import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyGraphError, createFacebookPublisher, facebookConfigFromEnv, sanitizeSocialError } from "../src/lib/social/facebookGraph";
import { createPublicPageChecker, processSocialPublications, MAX_AUTOMATIC_ATTEMPTS, type FinishInput, type SocialWorkerDeps } from "../src/lib/social/socialPublicationWorker";
import { articlePublicUrl, resolvePublicSiteBaseUrl } from "../src/lib/social/publicSiteUrl";
import { hasMarkdownMarks, removeMarkdownMarks, suggestSocialMessage, validateSocialMessage } from "../src/lib/social/socialText";
import { latestSocialByArticle, socialDisplayState } from "../src/lib/social/socialPublicationState";
import type { SocialPublicationRow, SocialPublisher } from "../src/lib/social/socialTypes";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TOKEN = "EAAtestTokenValue1234567890abcdef";
const CONFIG = { pageId: "1234567890", pageAccessToken: TOKEN, graphVersion: "v27.0" };
const BASE = "https://www.informativoregional.net";

// ---------- Respostas simuladas da Meta ----------
type Call = { url: string; body: string };
function fakeFetch(responses: Array<{ status: number; body: unknown } | Error>): { fetch: (url: string, init: RequestInit) => Promise<Response>; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, body: String(init.body ?? "") });
      const next = responses.shift();
      if (!next) throw new Error("chamada inesperada à Meta");
      if (next instanceof Error) throw next;
      return new Response(typeof next.body === "string" ? next.body : JSON.stringify(next.body), { status: next.status });
    },
  };
}

test("Graph: publicação de link com mensagem; token só no corpo; URL da publicação", async () => {
  const meta = fakeFetch([{ status: 200, body: { id: "1234567890_555" } }]);
  const result = await createFacebookPublisher(CONFIG, meta.fetch).publishLink({ message: "Texto", link: BASE + "/noticias/a" });
  assert.deepEqual(result, { kind: "published", externalId: "1234567890_555", externalUrl: "https://www.facebook.com/1234567890_555" });
  assert.equal(meta.calls[0].url, "https://graph.facebook.com/v27.0/1234567890/feed");
  assert.ok(!meta.calls[0].url.includes(TOKEN), "token nunca na URL");
  const body = new URLSearchParams(meta.calls[0].body);
  assert.equal(body.get("message"), "Texto");
  assert.equal(body.get("link"), BASE + "/noticias/a");
  assert.equal(body.get("access_token"), TOKEN);
  // Sem parâmetros de personalização do cartão (exigem domínio verificado): o cartão vem do Open Graph.
  for (const field of ["name", "description", "picture", "thumbnail", "caption"]) assert.equal(body.get(field), null);
});

test("Graph: sem texto, envia só o link (cartão nativo), sem o campo message", async () => {
  for (const message of ["", "   \n "]) {
    const meta = fakeFetch([{ status: 200, body: { id: "1234567890_556" } }]);
    const result = await createFacebookPublisher(CONFIG, meta.fetch).publishLink({ message, link: BASE + "/noticias/a" });
    assert.equal(result.kind, "published");
    const body = new URLSearchParams(meta.calls[0].body);
    assert.equal(body.has("message"), false);
    assert.equal(body.get("link"), BASE + "/noticias/a");
  }
});

test("Graph: atualização do cache (scrape=true) antes de publicar", async () => {
  const meta = fakeFetch([{ status: 200, body: { success: true } }]);
  assert.deepEqual(await createFacebookPublisher(CONFIG, meta.fetch).refreshLinkPreview(BASE + "/noticias/a"), { kind: "ok" });
  const body = new URLSearchParams(meta.calls[0].body);
  assert.equal(meta.calls[0].url, "https://graph.facebook.com/v27.0/");
  assert.equal(body.get("scrape"), "true");
  assert.equal(body.get("id"), BASE + "/noticias/a");
});

test("Graph: falha de autenticação, permissão, limite, temporária e resposta incerta", async () => {
  const cases: Array<[{ status: number; body: unknown } | Error, string, string]> = [
    [{ status: 400, body: { error: { code: 190, message: "Error validating access token: " + TOKEN } } }, "failed", "auth"],
    [{ status: 403, body: { error: { code: 200, message: "Permissions error" } } }, "failed", "permission"],
    [{ status: 400, body: { error: { code: 32, message: "Page request limit reached" } } }, "retry", "rate_limit"],
    [{ status: 400, body: { error: { code: 2, message: "Service temporarily unavailable", is_transient: true } } }, "uncertain", "uncertain"],
    [{ status: 500, body: "<html>erro</html>" }, "uncertain", "uncertain"],
    [{ status: 200, body: {} }, "uncertain", "uncertain"],
    [Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }), "uncertain", "uncertain"],
    [{ status: 400, body: { error: { code: 506, message: "Duplicate status message" } } }, "failed", "rejected"],
  ];
  for (const [response, kind, errorKind] of cases) {
    const result = await createFacebookPublisher(CONFIG, fakeFetch([response]).fetch).publishLink({ message: "m", link: BASE + "/noticias/a" });
    assert.equal(result.kind, kind, JSON.stringify(response));
    assert.ok(result.kind !== "published" && result.errorKind === errorKind);
    assert.ok(result.kind !== "published" && !result.message.includes(TOKEN), "token nunca na mensagem de erro");
  }
  // Atualizar a prévia nunca publica: erro temporário => nova tentativa (não "incerto").
  const scrape = await createFacebookPublisher(CONFIG, fakeFetch([new Error("ECONNRESET")]).fetch).refreshLinkPreview(BASE);
  assert.equal(scrape.kind, "retry");
  assert.equal(classifyGraphError({ code: 2 }, "scrape").outcome, "retry");
  assert.equal(classifyGraphError({ code: 2 }, "publish").outcome, "uncertain");
});

test("Graph: sanitização de erros e configuração somente server-side", () => {
  const text = sanitizeSocialError(`falha access_token=${TOKEN}&x=1 Bearer abc.def ${TOKEN}`, [TOKEN]);
  assert.ok(!text.includes(TOKEN) && !text.includes("abc.def"));
  assert.equal(facebookConfigFromEnv({}), null);
  assert.equal(facebookConfigFromEnv({ JORNALIR_FACEBOOK_PAGE_ID: "abc", JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN: TOKEN }), null);
  assert.deepEqual(facebookConfigFromEnv({ JORNALIR_FACEBOOK_PAGE_ID: "1234567890", JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN: TOKEN }), CONFIG);
  // Credenciais separadas do WhatsApp.
  const graph = read("../src/lib/social/facebookGraph.ts");
  assert.doesNotMatch(graph, /WHATSAPP_/);
});

// ---------- Domínio oficial (transição do portal antigo) ----------
test("domínio: só https://(www.)informativoregional.net; endereço provisório da Vercel bloqueado", () => {
  assert.equal(resolvePublicSiteBaseUrl(undefined).ok, false);
  assert.equal(resolvePublicSiteBaseUrl("https://jornalir.vercel.app").ok, false);
  assert.equal(resolvePublicSiteBaseUrl("http://www.informativoregional.net").ok, false);
  assert.equal(resolvePublicSiteBaseUrl("https://www.informativoregional.net/noticias").ok, false);
  assert.equal(resolvePublicSiteBaseUrl("https://informativoregional.net.evil.com").ok, false);
  assert.deepEqual(resolvePublicSiteBaseUrl("https://WWW.informativoregional.net/"), { ok: true, baseUrl: BASE });
  assert.equal(articlePublicUrl(BASE, "ação-1"), BASE + "/noticias/a%C3%A7%C3%A3o-1");
});

test("conferência pública: 200 sem redirecionamento, og:url idêntico e imagem acessível", async () => {
  const link = BASE + "/noticias/a";
  const page = (ogUrl: string) => `<html><head><meta property="og:url" content="${ogUrl}"/><meta property="og:image" content="https://pub.r2.dev/x.webp"/></head></html>`;
  const mk = (responses: Array<{ status: number; body?: string; type?: string }>) => async () => {
    const next = responses.shift()!;
    return new Response(next.body ?? "", { status: next.status, headers: next.type ? { "content-type": next.type } : {} });
  };
  assert.deepEqual(await createPublicPageChecker(mk([{ status: 200, body: page(link) }, { status: 200, type: "image/webp" }]))(link), { ok: true });
  // Site antigo: 404 no domínio oficial.
  assert.equal((await createPublicPageChecker(mk([{ status: 404 }]))(link)).ok, false);
  // Redirecionamento (ex.: domínio levando a outro endereço): bloqueado.
  assert.equal((await createPublicPageChecker(mk([{ status: 301 }]))(link)).ok, false);
  // Portal novo respondendo, mas og:url ainda com o endereço provisório: bloqueado.
  assert.equal((await createPublicPageChecker(mk([{ status: 200, body: page("https://jornalir.vercel.app/noticias/a") }]))(link)).ok, false);
  // Imagem do cartão inacessível.
  assert.equal((await createPublicPageChecker(mk([{ status: 200, body: page(link) }, { status: 403, type: "text/html" }]))(link)).ok, false);
});

// ---------- Worker ----------
function row(partial: Partial<SocialPublicationRow> = {}): SocialPublicationRow {
  return {
    id: "p1", article_id: "a1", network: "facebook", mode: "on_publish", status: "processing", message: "Texto",
    scheduled_for: null, link_url: null, link_override: null, homologation: false, republish_of: null, requested_by: "u1", attempts: 1, next_attempt_at: null,
    external_post_id: null, external_url: null, shared_at: null, error_kind: null, last_error: null,
    created_at: "2026-12-02T10:00:00Z", updated_at: "2026-12-02T10:00:00Z", ...partial,
  };
}
function harness(opts: { rows?: SocialPublicationRow[]; article?: { slug: string | null; status: string; published_at: string | null } | null; page?: boolean; publisher?: Partial<SocialPublisher> } = {}) {
  const finished: Array<{ id: string } & FinishInput> = [];
  const published: string[] = [];
  let queue = opts.rows ?? [row()];
  const deps: SocialWorkerDeps = {
    // Reserva atômica simulada: cada item só é entregue uma vez (como o SKIP LOCKED do banco).
    claim: async () => { const out = queue; queue = []; return out; },
    loadArticle: async () => (opts.article === undefined ? { slug: "materia", status: "published", published_at: "2026-12-02T09:00:00Z" } : opts.article),
    finish: async (id, input) => { finished.push({ id, ...input }); },
    checkPublicPage: async () => (opts.page === false ? { ok: false, message: "Domínio não respondeu." } : { ok: true }),
    publisher: {
      network: "facebook",
      refreshLinkPreview: async () => ({ kind: "ok" }),
      publishLink: async ({ link }) => { published.push(link); return { kind: "published", externalId: "1_2", externalUrl: "https://www.facebook.com/1_2" }; },
      ...opts.publisher,
    } as SocialPublisher,
    baseUrl: BASE,
    now: () => new Date("2026-12-02T12:00:00Z"),
  };
  return { deps, finished, published };
}

test("worker: publicação imediata (ao publicar / compartilhar agora)", async () => {
  const h = harness();
  const report = await processSocialPublications(h.deps);
  assert.deepEqual(report, { claimed: 1, published: 1, retried: 0, failed: 0, uncertain: 0 });
  assert.deepEqual(h.published, [BASE + "/noticias/materia"]);
  assert.equal(h.finished[0].outcome, "published");
  assert.equal(h.finished[0].externalPostId, "1_2");
  assert.equal(h.finished[0].linkUrl, BASE + "/noticias/materia");
});

test("worker: duplicidade — duas rodadas simultâneas publicam uma vez só", async () => {
  const h = harness();
  const [a, b] = await Promise.all([processSocialPublications(h.deps), processSocialPublications(h.deps)]);
  assert.equal(a.published + b.published, 1);
  assert.equal(h.published.length, 1);
});

test("worker: matéria não publicada (corrida com despublicação) não é compartilhada", async () => {
  const h = harness({ article: { slug: "materia", status: "draft", published_at: null } });
  await processSocialPublications(h.deps);
  assert.equal(h.published.length, 0);
  assert.equal(h.finished[0].outcome, "retry");
  const future = harness({ article: { slug: "materia", status: "published", published_at: "2026-12-02T13:00:00Z" } });
  await processSocialPublications(future.deps);
  assert.equal(future.published.length, 0, "programada para o futuro: ainda não está no ar");
});

test("worker: domínio oficial indisponível => espera crescente, sem chamar a Meta; esgota em falha", async () => {
  let metaCalls = 0;
  const publisher = { refreshLinkPreview: async () => { metaCalls++; return { kind: "ok" as const }; } };
  const h = harness({ page: false, publisher });
  await processSocialPublications(h.deps);
  assert.equal(metaCalls, 0);
  assert.equal(h.finished[0].outcome, "retry");
  assert.equal(h.finished[0].retryAt, "2026-12-02T12:05:00.000Z");
  const last = harness({ page: false, rows: [row({ attempts: MAX_AUTOMATIC_ATTEMPTS })] });
  await processSocialPublications(last.deps);
  assert.equal(last.finished[0].outcome, "failed");
});

test("worker: falha de autenticação vira falha (sem nova tentativa automática)", async () => {
  const h = harness({ publisher: { publishLink: async () => ({ kind: "failed", errorKind: "auth", message: "Token inválido" }) } });
  await processSocialPublications(h.deps);
  assert.equal(h.finished[0].outcome, "failed");
  assert.equal(h.finished[0].errorKind, "auth");
});

test("worker: falha temporária antes de publicar => nova tentativa; limite da Meta na publicação => nova tentativa", async () => {
  const scrape = harness({ publisher: { refreshLinkPreview: async () => ({ kind: "retry", errorKind: "temporary", message: "instável" }) } });
  await processSocialPublications(scrape.deps);
  assert.equal(scrape.finished[0].outcome, "retry");
  assert.equal(scrape.published.length, 0);
  const limit = harness({ publisher: { publishLink: async () => ({ kind: "retry", errorKind: "rate_limit", message: "limite" }) } });
  await processSocialPublications(limit.deps);
  assert.equal(limit.finished[0].outcome, "retry");
});

test("worker: resposta incerta da Meta => situação incerta, sem reenvio", async () => {
  let calls = 0;
  const h = harness({ publisher: { publishLink: async () => { calls++; return { kind: "uncertain", errorKind: "uncertain", message: "Sem resposta" }; } } });
  const report = await processSocialPublications(h.deps);
  assert.equal(calls, 1);
  assert.equal(report.uncertain, 1);
  assert.equal(h.finished[0].outcome, "uncertain");
  // Exceção interna depois de iniciado: também incerto, nunca nova tentativa automática.
  const crash = harness({ publisher: { publishLink: async () => { throw new Error("boom"); } } });
  await processSocialPublications(crash.deps);
  assert.equal(crash.finished[0].outcome, "uncertain");
});

// ---------- Texto e situação ----------
test("texto: sugestão a partir do título e resumo, sem Markdown; marcações detectadas e removíveis", () => {
  assert.equal(suggestSocialMessage({ title: "Título <b>forte</b>", subtitle: "Resumo &amp; mais" }), "Título forte\n\nResumo & mais");
  assert.equal(hasMarkdownMarks("Veja **isto** agora"), true);
  assert.equal(hasMarkdownMarks("Preço 2 * 3 = 6"), false);
  assert.equal(removeMarkdownMarks("**Negrito** e # não\n# Título\n[link](https://x)"), "Negrito e # não\nTítulo\nlink https://x");
  assert.equal(validateSocialMessage("   "), null, "texto opcional (03/12/2026): vazio publica só o link");
  assert.equal(validateSocialMessage(""), null);
  assert.ok(validateSocialMessage("x".repeat(5001)));
});

test("situação: não compartilhada, programada, aguardando, compartilhada e falha", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const live = { status: "published", publishedAt: "2026-12-02T11:00:00Z" };
  assert.equal(socialDisplayState(null, live, now), "not_shared");
  assert.equal(socialDisplayState(row({ status: "cancelled" }), live, now), "not_shared");
  assert.equal(socialDisplayState(row({ status: "scheduled" }), { status: "scheduled" }, now), "scheduled");
  assert.equal(socialDisplayState(row({ status: "scheduled", scheduled_for: "2026-12-02T15:00:00Z" }), live, now), "scheduled");
  assert.equal(socialDisplayState(row({ status: "scheduled" }), live, now), "pending");
  assert.equal(socialDisplayState(row({ status: "processing" }), live, now), "pending");
  assert.equal(socialDisplayState(row({ status: "published" }), live, now), "shared");
  assert.equal(socialDisplayState(row({ status: "uncertain" }), live, now), "failed");
  const map = latestSocialByArticle([row({ id: "new", status: "failed" }), row({ id: "old", status: "scheduled" })]);
  assert.equal(map.get("a1")?.id, "old", "pedido ativo vence o histórico");
});

// ---------- Integração (código-fonte) ----------
test("evento: só a transição para publicada aciona; salvar matéria publicada não compartilha", () => {
  const actions = read("../src/app/sistema/editorial/materias/actions.ts");
  assert.equal((actions.match(/kickSocialPublicationsAfterResponse\(\);/g) ?? []).length, 2);
  const saveBranch = actions.slice(actions.indexOf('} else if (intent === "save") {'), actions.indexOf('} else if (intent === "publish") {'));
  assert.doesNotMatch(saveBranch, /kickSocial/);
  const publishBranch = actions.slice(actions.indexOf('} else if (intent === "publish") {'), actions.indexOf("} else {\n      // Coloca em scheduled"));
  assert.match(publishBranch, /if \(current\.status !== "published"\) \{[\s\S]*kickSocialPublicationsAfterResponse\(\);[\s\S]*\} else \{/);
});

test("permissões e segredos: ações exigem facebook_publicar (04/12/2026); nada da Meta no navegador", () => {
  const social = read("../src/app/sistema/editorial/materias/socialActions.ts");
  assert.equal((social.match(/checkModuleAction\("editorial", "facebook_publicar"\)/g) ?? []).length, 3); // pedir, cancelar, tentar de novo
  for (const file of ["../src/features/editorial/SocialSharePanel.tsx", "../src/features/editorial/SocialShareBadge.tsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /process\.env|ACCESS_TOKEN|graph\.facebook\.com|socialPublicationRunner|facebookGraph/);
  }
  const route = read("../src/app/api/cron/social-publications/route.ts");
  assert.match(route, /Bearer " \+ process\.env\.CRON_SECRET/);
  const runner = read("../src/lib/social/socialPublicationRunner.server.ts");
  assert.match(runner, /^import "server-only";/);
  assert.match(runner, /facebook_enabled/);
});

test("migration: chave desligada, job desativado, acionamento só com trabalho e índices contra duplicidade", () => {
  const sql = read("../../../supabase/migrations/20261202200000_social_publications_facebook.sql");
  assert.match(sql, /facebook_enabled boolean not null default false/);
  assert.match(sql, /cron\.alter_job\(job_id := v_job, active := false\)/);
  assert.match(sql, /return; -- Desligado: nenhuma chamada à Vercel\./);
  assert.match(sql, /return; -- Fila vazia: nenhuma chamada à Vercel\./);
  assert.match(sql, /create unique index if not exists social_publications_one_active/);
  assert.match(sql, /for update of sp skip locked/);
  assert.match(sql, /staff_can_module_action\('editorial', 'materias_publicar'\)/);
  // Nenhuma coluna de token na estrutura (credenciais só em variáveis server-side).
  assert.doesNotMatch(sql, /token\s+text|\bEAA[A-Za-z0-9]{10,}/i);
});
