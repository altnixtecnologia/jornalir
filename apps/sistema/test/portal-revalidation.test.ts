import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { portalRevalidateConfigFromEnv, sendPortalRevalidation } from "../src/lib/portal/portalRevalidation";

/** Módulo 1 — aviso de invalidação do sistema ao portal (03/12/2026). */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SECRET = "z".repeat(40);

test("configuração: exige HTTPS (ou localhost) e segredo de 32+ caracteres; senão fica desligado", () => {
  assert.deepEqual(portalRevalidateConfigFromEnv({ PORTAL_REVALIDATE_URL: "https://portal.test/api/revalidar", PORTAL_REVALIDATE_SECRET: SECRET }),
    { url: "https://portal.test/api/revalidar", secret: SECRET });
  assert.ok(portalRevalidateConfigFromEnv({ PORTAL_REVALIDATE_URL: "http://127.0.0.1:3240/api/revalidar", PORTAL_REVALIDATE_SECRET: SECRET }));
  for (const env of [{}, { PORTAL_REVALIDATE_URL: "http://portal.test/api/revalidar", PORTAL_REVALIDATE_SECRET: SECRET },
    { PORTAL_REVALIDATE_URL: "https://portal.test/api/revalidar", PORTAL_REVALIDATE_SECRET: "curto" }, { PORTAL_REVALIDATE_URL: "nada", PORTAL_REVALIDATE_SECRET: SECRET }]) {
    assert.equal(portalRevalidateConfigFromEnv(env), null, JSON.stringify(env));
  }
});

test("envio: eventos sem repetição, Bearer, e nunca lança (portal fora, recusa, tempo esgotado)", async (t) => {
  const logs: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => { logs.push(a.join(" ")); };
  t.after(() => { console.warn = warn; });
  const config = { url: "https://portal.test/api/revalidar", secret: SECRET };
  let seen: RequestInit | undefined;
  const ok = await sendPortalRevalidation(["article", "article", "section"], config, (async (_u: unknown, init?: RequestInit) => { seen = init; return new Response("{}", { status: 200 }); }) as typeof fetch);
  assert.deepEqual(ok, { ok: true, status: 200 });
  assert.equal(seen?.body, JSON.stringify({ events: ["article", "section"] }));
  assert.equal((seen?.headers as Record<string, string>).authorization, `Bearer ${SECRET}`);
  assert.ok(seen?.signal, "tempo limite");
  assert.equal((await sendPortalRevalidation(["article"], config, (async () => new Response("", { status: 401 })) as typeof fetch)).ok, false);
  assert.equal((await sendPortalRevalidation(["article"], config, (async () => { throw new DOMException("t", "TimeoutError"); }) as typeof fetch)).ok, false);
  assert.equal((await sendPortalRevalidation(["article"], null)).ok, false);
  assert.ok(logs.length >= 2 && logs.every((l) => !l.includes(SECRET)), "segredo nunca registrado");
});

test("ações do sistema avisam o portal depois de gravar; criação só avisa se publicar", () => {
  const materias = read("../src/app/sistema/editorial/materias/actions.ts");
  assert.match(materias, /intent === "publish"[\s\S]{0,200}notifyPortalAfterResponse\("article"\)/);
  for (const [file, event] of [["editorial/destaques", "placement"], ["editorial/editorias", "section"], ["editorial/localidades", "locality"],
    ["editorial/midias", "media"], ["configuracoes/patrocinadores", "ads"], ["configuracoes/valores-assine", "offer"], ["editorial/edicoes", "edition"]]) {
    assert.match(read(`../src/app/sistema/${file}/actions.ts`), new RegExp(`notifyPortalAfterResponse\\("${event}"\\)`), file);
  }
  const server = read("../src/lib/portal/portalRevalidation.server.ts");
  assert.match(server, /after\(/);
});

test("R2: Cache-Control imutável só nos objetos com chave única (mídia e patrocínio)", () => {
  const r2 = read("../src/providers/r2/mediaStorage.r2.ts");
  assert.match(r2, /IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable"/);
  assert.equal((r2.match(/CacheControl: IMMUTABLE_CACHE_CONTROL/g) ?? []).length, 2);
});

test("matérias: sem aviso para rascunho/programada que nunca estiveram no ar", () => {
  const materias = read("../src/app/sistema/editorial/materias/actions.ts");
  assert.match(materias, /if \(wasPublished \|\| intent === "publish"\) notifyPortalAfterResponse\("article"\)/);
  assert.match(materias, /if \(wasPublished\) notifyPortalAfterResponse\("article"\); \/\/ arquivada/);
});

test("migration: sem aviso duplicado (API já avisada pelo sistema) e no máximo um aviso por transação", () => {
  const sql = read("../../../supabase/migrations/20261207100000_portal_revalidate_on_article_status.sql");
  assert.match(sql, /if session_user = 'authenticator' then\s+return null;/);
  assert.match(sql, /current_setting\('ir\.portal_revalidate_sent', true\)/);
  assert.match(sql, /set_config\('ir\.portal_revalidate_sent', '1', true\)/);
  assert.match(sql, /revoke all on function public\.notify_portal_article_visibility\(\) from public, anon, authenticated/);
});
