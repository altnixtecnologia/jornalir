import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleBrevoWebhook } from "../src/lib/nfse/brevoWebhookHandler";

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const SECRET = "segredo-de-teste-brevo-0123456789abcdef-ficticio";
const NOW = 1794528000;

type Row = Record<string, unknown>;
/** Banco falso em memória: só implementa o encadeamento que o handler usa. */
function fakeAdmin(rows: Row[], fail?: { code?: string; message: string }, readFail?: { message: string }) {
  let adminCalls = 0;
  const client = {
    from(table: string) {
      assert.equal(table, "nfse_delivery_attempts", "o webhook só pode tocar a tabela de tentativas");
      let patch: Row = {}; let isUpdate = false; let max = Infinity;
      const eqs: Array<[string, unknown]> = []; let inCol: [string, unknown[]] | null = null; const isNull: string[] = []; const gtes: Array<[string, string]> = [];
      const match = () => rows.filter((r) => eqs.every(([c, v]) => r[c] === v) && isNull.every((c) => r[c] == null)
        && gtes.every(([c, v]) => typeof r[c] === "string" && (r[c] as string) >= v) && (!inCol || inCol[1].includes(r[inCol[0]])));
      const q: any = {
        update(p: Row) { patch = p; isUpdate = true; return q; },
        eq(c: string, v: unknown) { eqs.push([c, v]); return q; },
        in(c: string, v: unknown[]) { inCol = [c, v]; return q; },
        is(c: string, v: null) { assert.equal(v, null); isNull.push(c); return q; },
        gte(c: string, v: string) { gtes.push([c, v]); return q; },
        limit(n: number) { max = n; return q; },
        // SELECT depois de UPDATE devolve as linhas afetadas; SELECT sozinho é leitura (awaitable).
        select(_: string) {
          if (isUpdate) {
            if (fail) return Promise.resolve({ data: null, error: fail });
            const hit = match(); hit.forEach((r) => Object.assign(r, patch));
            return Promise.resolve({ data: hit.map((r) => ({ id: r.id })), error: null });
          }
          return q;
        },
        then(resolve: (v: unknown) => void) {
          if (readFail) return resolve({ data: null, error: readFail });
          resolve({ data: match().slice(0, max).map((r) => ({ id: r.id })), error: null });
        },
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, getAdmin: () => { adminCalls++; return client as unknown as SupabaseClient; }, calls: () => adminCalls };
}

const attempt = (status = "accepted", extra: Row = {}): Row => ({
  id: "a1", channel: "email", provider: "brevo", provider_message_id: "202612120001.abc@smtp-relay.mailin.fr", status,
  recipient_snapshot: "x@example.com", ...extra,
});
const evt = (event: string, over: Record<string, unknown> = {}) => ({
  event, email: "x@example.com", "message-id": "202612120001.abc@smtp-relay.mailin.fr", ts_event: NOW - 60, ...over,
});
const call = (db: ReturnType<typeof fakeAdmin>, payload: unknown, auth: string | null = "Bearer " + SECRET, secret: string | undefined = SECRET) =>
  handleBrevoWebhook({ rawBody: typeof payload === "string" ? payload : JSON.stringify(payload), authorization: auth, secret, getAdmin: db.getAdmin, nowMs: NOW * 1000 });

test("12 autorizado: delivered atualiza a tentativa correta (message-id sem colchetes) e so ela", async () => {
  const rows = [attempt(), attempt("accepted", { id: "a2", provider_message_id: "outro@x" })];
  const r = await call(fakeAdmin(rows), evt("delivered"));
  assert.equal(r.status, 200); assert.equal(r.body.updated, 1);
  assert.equal(rows[0].status, "delivered"); assert.equal(rows[1].status, "accepted");
  assert.equal(rows[0].delivered_at, new Date((NOW - 60) * 1000).toISOString());
});
test("12b mapeamento: hard_bounce/blocked/invalid_email/hardBounce => bounced; error => failed; spam => bounced+complained_at", async () => {
  for (const name of ["hard_bounce", "hardBounce", "blocked", "invalid_email", "invalid"]) {
    const rows = [attempt()]; await call(fakeAdmin(rows), evt(name));
    assert.equal(rows[0].status, "bounced", name);
  }
  { const rows = [attempt()]; await call(fakeAdmin(rows), evt("error")); assert.equal(rows[0].status, "failed"); }
  { const rows = [attempt()]; await call(fakeAdmin(rows), evt("spam")); assert.equal(rows[0].status, "bounced"); assert.ok(rows[0].complained_at); }
});
test("12c eventos sem efeito (request, deferred, soft_bounce, opened, click, unsubscribed, desconhecido): 200 sem alterar", async () => {
  for (const name of ["request", "sent", "deferred", "soft_bounce", "softBounce", "opened", "unique_opened", "click", "unsubscribed", "proxy_open", "algo_novo"]) {
    const rows = [attempt()]; const db = fakeAdmin(rows); const before = JSON.stringify(rows);
    const r = await call(db, evt(name));
    assert.equal(r.status, 200, name); assert.equal(JSON.stringify(rows), before, name); assert.equal(db.calls(), 0, name);
  }
});
test("13 nao autorizado: sem header, esquema errado, segredo errado, em query/ corpo => 401 e banco nao acessado", async () => {
  const rows = [attempt()]; const db = fakeAdmin(rows); const before = JSON.stringify(rows);
  for (const auth of [null, "", "Bearer", "Bearer errado", "Basic " + SECRET, SECRET, "Bearer " + SECRET + "x", "bearer " + SECRET]) {
    assert.equal((await call(db, evt("delivered"), auth)).status, 401, String(auth));
  }
  assert.equal((await call(db, { ...evt("delivered"), secret: SECRET }, null)).status, 401);
  assert.equal(db.calls(), 0); assert.equal(JSON.stringify(rows), before);
});
test("sem BREVO_WEBHOOK_SECRET => 503 (nunca aceita sem segredo, nem com Bearer vazio)", async () => {
  const db = fakeAdmin([attempt()]);
  const raw = (secret: string | undefined, auth: string | null) => handleBrevoWebhook({ rawBody: JSON.stringify(evt("delivered")), authorization: auth, secret, getAdmin: db.getAdmin, nowMs: NOW * 1000 });
  assert.equal((await raw(undefined, "Bearer x")).status, 503);
  assert.equal((await raw("", "Bearer ")).status, 503);
  assert.equal(db.calls(), 0);
});
test("corpo acima do limite => 413; JSON invalido => 400; evento nao-objeto => 400", async () => {
  const db = fakeAdmin([attempt()]);
  assert.equal((await call(db, "x".repeat(100_001))).status, 413);
  assert.equal((await call(db, "{nao json")).status, 400);
  assert.equal((await call(db, "[1]")).status, 400);
  assert.equal((await call(db, [])).status, 400);
  assert.equal((await call(db, Array.from({ length: 51 }, () => evt("delivered")))).status, 400);
});
test("14 duplicado: segundo delivered nao altera nada; spam repetido registrado uma vez", async () => {
  const rows = [attempt()]; const db = fakeAdmin(rows);
  await call(db, evt("delivered")); const snap = JSON.stringify(rows);
  const again = await call(db, evt("delivered", { ts_event: NOW - 10 }));
  assert.equal(again.status, 200); assert.equal(again.body.updated, 0); assert.equal(JSON.stringify(rows), snap);
  const rows2 = [attempt()]; const db2 = fakeAdmin(rows2);
  await call(db2, evt("spam")); const s2 = JSON.stringify(rows2);
  assert.equal((await call(db2, evt("spam", { ts_event: NOW - 5 }))).body.updated, 0); assert.equal(JSON.stringify(rows2), s2);
});
test("15 fora de ordem: delivered atrasado nao sobrescreve bounced/failed", async () => {
  for (const [first, second, final] of [["hard_bounce", "delivered", "bounced"], ["error", "delivered", "failed"], ["delivered", "error", "delivered"], ["delivered", "hard_bounce", "bounced"]] as const) {
    const rows = [attempt()]; const db = fakeAdmin(rows);
    await call(db, evt(first)); await call(db, evt(second));
    assert.equal(rows[0].status, final, `${first} -> ${second}`);
  }
});
test("16 evento de outro sistema (message-id desconhecido, outro provedor, WhatsApp): 200 sem alterar", async () => {
  const rows = [attempt("accepted", { provider: "resend" }), attempt("opened", { id: "w", channel: "whatsapp" })];
  const before = JSON.stringify(rows);
  const r = await call(fakeAdmin(rows), evt("delivered", { "message-id": "<desconhecido@smtp-relay>", email: "alheio@example.org" }));
  assert.equal(r.status, 200); assert.equal(r.body.updated, 0); assert.equal(JSON.stringify(rows), before);
  const r2 = await call(fakeAdmin(rows), evt("delivered"));   // mesmo id, mas tentativa e do provedor 'resend'
  assert.equal(r2.body.updated, 0); assert.equal(JSON.stringify(rows), before);
});
test("correlacao tolera <colchetes> e caixa no message-id", async () => {
  const rows = [attempt()]; await call(fakeAdmin(rows), evt("delivered", { "message-id": "<202612120001.ABC@smtp-relay.mailin.fr>" }));
  assert.equal(rows[0].status, "delivered");
});
test("webhook chegou antes do worker gravar o message-id: 503 so se ha envio 'processing' recente do MESMO destinatario", async () => {
  const processing = attempt("processing", { provider: null, provider_message_id: null, processing_at: new Date((NOW - 30) * 1000).toISOString() });
  const r = await call(fakeAdmin([processing]), evt("delivered"));
  assert.equal(r.status, 503);
  const other = await call(fakeAdmin([processing]), evt("delivered", { email: "alheio@example.org" }));
  assert.equal(other.status, 200);
});
test("erro do banco: tabela ausente => 503 (Brevo repete); outro erro => 500", async () => {
  assert.equal((await call(fakeAdmin([attempt()], { code: "42P01", message: "relation does not exist" }), evt("delivered"))).status, 503);
  assert.equal((await call(fakeAdmin([attempt()], { message: "boom" }), evt("delivered"))).status, 500);
});
test("lote: cada evento aplicado independentemente", async () => {
  const rows = [attempt(), attempt("accepted", { id: "a2", provider_message_id: "m2@x" })];
  const r = await call(fakeAdmin(rows), [evt("delivered"), evt("hard_bounce", { "message-id": "m2@x" }), evt("opened")]);
  assert.equal(r.body.updated, 2); assert.equal(rows[0].status, "delivered"); assert.equal(rows[1].status, "bounced");
});
test("17 historico Resend preservado: rota/handler antigos continuam, sem envio; nova rota separada", () => {
  const oldRoute = src("app/api/webhooks/nfse-email/route.ts");
  assert.match(oldRoute, /handleResendWebhook/);
  const newRoute = src("app/api/webhooks/brevo-email/route.ts");
  assert.match(newRoute, /handleBrevoWebhook/); assert.match(newRoute, /x-altnix-webhook-token/); assert.match(newRoute, /BREVO_WEBHOOK_SECRET/);
  assert.doesNotMatch(newRoute, /searchParams|nextUrl\.search/);
  const handler = src("lib/nfse/brevoWebhookHandler.ts");
  assert.doesNotMatch(handler.split(/\r?\n/).filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n"), /svix|RESEND/i);
  assert.match(handler, /from\("nfse_delivery_attempts"\)/);
  assert.equal((handler.match(/\.from\("/g) ?? []).length >= 1, true);
  assert.doesNotMatch(handler, /\.from\("(?!nfse_delivery_attempts)/, "so a tabela de tentativas NFS-e");
});
