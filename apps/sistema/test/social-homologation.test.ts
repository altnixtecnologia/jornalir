import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  legacyIdFromSlug,
  legacyIdFromUrl,
  normalizeTitle,
  parsePublicPageMeta,
  validateHomologationLink,
  verifyHomologationPage,
  verifyProductionPage,
  type PublicPageMeta,
} from "../src/lib/social/socialLinkProof";
import { processSocialPublications, type FinishInput, type SocialWorkerDeps } from "../src/lib/social/socialPublicationWorker";
import type { SocialPublicationRow, SocialPublisher } from "../src/lib/social/socialTypes";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const HOSTS = ["www.informativoregional.net", "informativoregional.net"];
const OLD = "https://www.informativoregional.net/geral/cis-amesc-avanca-na-reestruturacao-e-projeta-ampliacao-dos-servicos-de-saude.15490948";
const ARTICLE = {
  title: "CIS AMESC AVANÇA NA REESTRUTURAÇÃO E PROJETA AMPLIAÇÃO DOS SERVIÇOS DE SAÚDE",
  slug: "cis-amesc-avanca-na-reestruturacao-e-projeta-ampliacao-dos-servicos-de-saude-15490948",
  origin: "legacy_site",
};
// Tags reais da página do site atual (conferidas em 02/12/2026), reduzidas ao necessário.
const OLD_HTML = `<html><head>
<meta property="og:image" content="https://suitacdn.cloud-bricks.net/fotos/15913763/file/mobile/WhatsApp%20Image%202026-12-01%20at%2012.47.57.jpeg?1796143290" />
<meta property="og:description" content="" />
<meta property="og:type" content="article" />
<meta property="og:title" content="CIS AMESC AVANÇA NA REESTRUTURAÇÃO E PROJETA AMPLIAÇÃO DOS SERVIÇOS DE SAÚDE" />
<meta property="og:url" content="${OLD}" />
</head></html>`;

const page = (patch: Partial<PublicPageMeta> = {}): PublicPageMeta => ({ ...parsePublicPageMeta(OLD_HTML, 200), imageOk: true, ...patch });

test("homologação: endereço só https em host autorizado (nunca Vercel nem domínio parecido)", () => {
  assert.equal(validateHomologationLink(OLD, HOSTS), null);
  assert.ok(validateHomologationLink("https://jornalir.vercel.app/noticias/x", HOSTS));
  assert.ok(validateHomologationLink("http://www.informativoregional.net/geral/x.1", HOSTS));
  assert.ok(validateHomologationLink("https://www.informativoregional.net.evil.com/x", HOSTS));
  assert.ok(validateHomologationLink("https://user:pw@www.informativoregional.net/x", HOSTS));
  assert.ok(validateHomologationLink("não é url", HOSTS));
  assert.ok(validateHomologationLink(OLD, []), "sem hosts autorizados, nada passa");
});

test("homologação: correspondência comprovada com a página real do site atual", () => {
  assert.deepEqual(verifyHomologationPage(page(), OLD, ARTICLE), { ok: true });
  assert.equal(legacyIdFromUrl(OLD), "15490948");
  assert.equal(legacyIdFromSlug(ARTICLE.slug), "15490948");
  assert.equal(normalizeTitle("Ação  — Saúde!"), "acao saude");
  // Outra matéria (título diferente)
  assert.equal(verifyHomologationPage(page({ ogTitle: "OUTRA MATÉRIA" }), OLD, ARTICLE).ok, false);
  // Mesmo título, mas identificador diferente (matéria homônima)
  const other = OLD.replace("15490948", "15490999");
  assert.equal(verifyHomologationPage(page({ ogUrl: other }), other, ARTICLE).ok, false);
  // og:url apontando para outro endereço / página sem og:url
  assert.equal(verifyHomologationPage(page({ ogUrl: "https://www.informativoregional.net/geral" }), OLD, ARTICLE).ok, false);
  assert.equal(verifyHomologationPage(page({ ogUrl: null }), OLD, ARTICLE).ok, false);
  // Redirecionamento / indisponível / imagem inacessível
  assert.equal(verifyHomologationPage(page({ status: 301 }), OLD, ARTICLE).ok, false);
  assert.equal(verifyHomologationPage(page({ status: 404 }), OLD, ARTICLE).ok, false);
  assert.equal(verifyHomologationPage(page({ imageOk: false }), OLD, ARTICLE).ok, false);
  // Matéria importada exige o identificador no endereço
  const noId = "https://www.informativoregional.net/geral/cis-amesc";
  assert.equal(verifyHomologationPage(page({ ogUrl: noId }), noId, ARTICLE).ok, false);
  // Produção continua exigindo só o endereço oficial (og:url idêntico)
  assert.equal(verifyProductionPage(page(), OLD).ok, true);
  assert.equal(verifyProductionPage(page(), "https://www.informativoregional.net/noticias/" + ARTICLE.slug).ok, false);
});

function row(partial: Partial<SocialPublicationRow> = {}): SocialPublicationRow {
  return {
    id: "h1", article_id: "a1", network: "facebook", mode: "manual", status: "processing", message: "Texto",
    scheduled_for: null, link_url: null, link_override: OLD, homologation: true, republish_of: null, requested_by: "u1",
    attempts: 1, next_attempt_at: null, external_post_id: null, external_url: null, shared_at: null, error_kind: null,
    last_error: null, created_at: "2026-12-02T10:00:00Z", updated_at: "2026-12-02T10:00:00Z", ...partial,
  };
}

function harness(rows: SocialPublicationRow[], check: SocialWorkerDeps["checkPublicPage"], baseUrl: string | null = null) {
  const finished: Array<{ id: string } & FinishInput> = [];
  const posted: string[] = [];
  const proofs: unknown[] = [];
  let queue = rows;
  const deps: SocialWorkerDeps = {
    claim: async () => { const out = queue; queue = []; return out; },
    loadArticle: async () => ({ slug: ARTICLE.slug, status: "published", published_at: "2026-12-02T09:00:00Z", title: ARTICLE.title, origin: ARTICLE.origin }),
    finish: async (id, input) => { finished.push({ id, ...input }); },
    checkPublicPage: async (link, proof) => { proofs.push(proof); return check(link, proof); },
    publisher: {
      network: "facebook",
      refreshLinkPreview: async () => ({ kind: "ok" }),
      publishLink: async ({ link }) => { posted.push(link); return { kind: "published", externalId: "1_2", externalUrl: "https://www.facebook.com/1_2" }; },
    } as SocialPublisher,
    baseUrl,
    homologationHosts: HOSTS,
    now: () => new Date("2026-12-02T12:00:00Z"),
  };
  return { deps, finished, posted, proofs };
}

test("worker em homologação: publica o endereço informado depois de comprovar a correspondência", async () => {
  const h = harness([row()], async () => ({ ok: true }));
  await processSocialPublications(h.deps);
  assert.deepEqual(h.posted, [OLD]);
  assert.deepEqual(h.proofs[0], ARTICLE, "usou a regra de homologação (título/slug/origem)");
  assert.equal(h.finished[0].outcome, "published");
  assert.equal(h.finished[0].linkUrl, OLD);
});

test("worker em homologação: falha antes de publicar vira Falha imediata (sem espera nem nova tentativa sozinha)", async () => {
  const h = harness([row()], async () => ({ ok: false, message: "O título da página não é o desta matéria." }));
  await processSocialPublications(h.deps);
  assert.equal(h.posted.length, 0);
  assert.equal(h.finished[0].outcome, "failed");
});

test("worker: endereço avulso fora dos hosts ou fora da homologação é recusado; sem domínio oficial, produção não publica", async () => {
  const vercel = harness([row({ link_override: "https://jornalir.vercel.app/noticias/x" })], async () => ({ ok: true }));
  await processSocialPublications(vercel.deps);
  assert.equal(vercel.posted.length, 0);
  assert.equal(vercel.finished[0].errorKind, "domain_not_allowed");
  const notHomologation = harness([row({ homologation: false })], async () => ({ ok: true }));
  await processSocialPublications(notHomologation.deps);
  assert.equal(notHomologation.posted.length, 0);
  const production = harness([row({ link_override: null, homologation: false })], async () => ({ ok: true }), null);
  await processSocialPublications(production.deps);
  assert.equal(production.posted.length, 0);
  assert.equal(production.finished[0].errorKind, "domain_not_allowed");
});

test("interface e servidor: homologação só 'agora', endereço automático (nunca do navegador), texto opcional", () => {
  const panel = read("../src/features/editorial/SocialSharePanel.tsx");
  assert.match(panel, /homologation\s*&&\s*!photoKind\s*\?\s*\[\{ value: "manual", label: "Agora \(homologação\)" \}\]/);
  // 03/12/2026: sem campo de endereço nem botão "Conferir endereço"; o operador só clica em "Compartilhar agora".
  assert.doesNotMatch(panel, /id="social-link"|Conferir endereço|checkSocialHomologationLink/);
  assert.match(panel, /const homologationLink = homologation \? integration\.homologationLink : null;/);
  // Link em homologação continua exigindo matéria publicada, credenciais e endereço; "só fotos" exige só credenciais.
  assert.match(panel, /\(homologation && \(photoKind \? !integration\.credentials : \(!published \|\| !integration\.credentials \|\| !homologationLink\)\)\)/);
  assert.match(panel, /useState\(active\?\.message \?\? ""\)/, "texto vazio por padrão");
  assert.match(panel, /Usar título e resumo/);
  const actions = read("../src/app/sistema/editorial/materias/socialActions.ts");
  assert.match(actions, /input\.mode === "manual" && !socialIntegrationConfigStatus\(\)\.credentials/);
  assert.match(actions, /p_link_override: null,/);
  assert.doesNotMatch(actions, /linkOverride/);
  const data = read("../src/lib/social/socialPanelData.server.ts");
  assert.match(data, /from\("article_external_sources"\)\.select\("source_url"\)/);
  const mig = read("../../../supabase/migrations/20261203100000_social_publications_optional_text_auto_link.sql");
  assert.match(mig, /check \(char_length\(message\) <= 5000\)/);
  assert.match(mig, /v_link text := null;/, "o parâmetro do navegador é ignorado");
  assert.match(mig, /from public\.article_external_sources s\n\s+where s\.article_id = p_article_id and s\.provider = 'informativo_regional_legacy'/);
  assert.match(mig, /v_host = any \(coalesce\(v_settings\.homologation_hosts, array\[\]::text\[\]\)\)/);
  assert.match(mig, /'Em homologação só é permitido "Compartilhar agora"/);
  const runner = read("../src/lib/social/socialPublicationRunner.server.ts");
  assert.match(runner, /if \(mode === "production" && !domain\.ok\) return/);
  const sql = read("../../../supabase/migrations/20261202200000_social_publications_facebook.sql");
  assert.match(sql, /facebook_homologation_enabled boolean not null default false/);
  assert.match(sql, /and \(v_full or \(sp\.homologation and sp\.mode = 'manual' and sp\.link_override is not null\)\)/);
});
