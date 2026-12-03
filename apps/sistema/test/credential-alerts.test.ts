import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildCredentialAlertMessage,
  daysBetween,
  deliverCredentialAlerts,
  isCredentialRejection,
  readCredentialAlertsTelegramConfig,
  scrubSecrets,
  type CredentialAlertDue,
  type CredentialAlertStore,
} from "../src/lib/credentials/credentialAlerts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const BOT = "123456:BOT-TOKEN-NAO-PODE-APARECER";
const CONFIG = { enabled: true, token: BOT, chatId: "-1001" };
const FB: CredentialAlertDue = {
  credential_id: "c1", provider: "facebook", account_label: "Página Informativo Regional", kind: "expiring", period_key: "2027-03-02",
  effective_expires_on: "2027-03-02", data_access_precision: "exact", expiry_source: "data_access", invalidated_reason: null,
};

function store(due: CredentialAlertDue[], claimResult = true) {
  const claims: string[] = [];
  const finished: Array<{ key: string; status: string; error: string | null }> = [];
  const s: CredentialAlertStore = {
    due: async () => due,
    claim: async (a) => { claims.push(a.kind + ":" + a.period_key); return claimResult; },
    finish: async (a, status, _id, error) => { finished.push({ key: a.kind + ":" + a.period_key, status, error }); },
  };
  return { s, claims, finished };
}
function telegram(response: { status: number; body?: unknown } | Error) {
  const calls: Array<{ url: string; body: string }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body) });
    if (response instanceof Error) throw response;
    return new Response(JSON.stringify(response.body ?? {}), { status: response.status });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

test("mensagem de vencimento: formato pedido, 7 dias, sem token", () => {
  const text = buildCredentialAlertMessage(FB, "2027-02-23");
  assert.equal(text, [
    "⚠️ FACEBOOK — VENCIMENTO DE ACESSO", "",
    "A autorização de acesso à página Informativo Regional vencerá em 02/03/2027.", "",
    "Prazo restante: 7 dias.", "",
    "Renove a autorização para evitar interrupções nos compartilhamentos.",
  ].join("\n"));
  assert.ok(!text.includes(BOT));
});

test("mensagem: data aproximada é dita como aproximada; token; vence hoje; já vencida", () => {
  assert.match(buildCredentialAlertMessage({ ...FB, data_access_precision: "approximate" }, "2027-02-23"), /vencerá em 02\/03\/2027 \(data aproximada\)/);
  assert.match(buildCredentialAlertMessage({ ...FB, expiry_source: "token", data_access_precision: "approximate" }, "2027-02-23"), /^⚠️[\s\S]*O token de acesso à página Informativo Regional vencerá em 02\/03\/2027\./);
  assert.match(buildCredentialAlertMessage(FB, "2027-03-02"), /Prazo restante: vence hoje\./);
  assert.match(buildCredentialAlertMessage(FB, "2027-03-04"), /venceu em 02\/03\/2027\.[\s\S]*vencida há 2 dia\(s\)/);
  assert.equal(daysBetween("2027-02-23", "2027-03-02"), 7);
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
});

test("mensagem de recusa antecipada: sem token mesmo se o motivo trouxer um", () => {
  const text = buildCredentialAlertMessage({ ...FB, kind: "invalidated", invalidated_reason: "Error validating access token EAAabcdefghijklmnopqrstuvwxyz123 (190)" }, "2026-12-10");
  assert.match(text, /^🚫 FACEBOOK — AUTORIZAÇÃO RECUSADA/);
  assert.ok(!/EAAabcdefghij/.test(text));
  assert.equal(scrubSecrets("x access_token=SEGREDO123 y", []), "x access_token=[removido] y");
});

test("canal: bot e grupo administrativos existentes (agenda), desligado por padrão", () => {
  assert.equal(readCredentialAlertsTelegramConfig({ AGENDA_TELEGRAM_BOT_TOKEN: "t", AGENDA_TELEGRAM_GROUP_CHAT_ID: "c" }).enabled, false);
  assert.equal(readCredentialAlertsTelegramConfig({ CREDENTIAL_ALERTS_TELEGRAM_ENABLED: "true" }).enabled, false, "sem bot/grupo não envia");
  assert.equal(readCredentialAlertsTelegramConfig({ CREDENTIAL_ALERTS_TELEGRAM_ENABLED: "true", AGENDA_TELEGRAM_BOT_TOKEN: "t", AGENDA_TELEGRAM_GROUP_CHAT_ID: "c" }).enabled, true);
});

test("ausência de trabalho e chave desligada: nenhum envio", async () => {
  const off = store([FB]);
  const t1 = telegram({ status: 200, body: { ok: true, result: { message_id: 1 } } });
  const r1 = await deliverCredentialAlerts({ config: { ...CONFIG, enabled: false }, store: off.s, today: "2027-02-23", fetchImpl: t1.fetchImpl });
  assert.equal(r1.disabled, true);
  assert.equal(t1.calls.length + off.claims.length, 0);
  const empty = store([]);
  const t2 = telegram({ status: 200, body: { ok: true, result: { message_id: 1 } } });
  const r2 = await deliverCredentialAlerts({ config: CONFIG, store: empty.s, today: "2027-02-23", fetchImpl: t2.fetchImpl });
  assert.deepEqual([r2.due, r2.sent, t2.calls.length], [0, 0, 0]);
});

test("envio: reserva antes, conclui depois; token do bot só na URL da API, nunca no texto", async () => {
  const st = store([FB]);
  const tg = telegram({ status: 200, body: { ok: true, result: { message_id: 77 } } });
  const r = await deliverCredentialAlerts({ config: CONFIG, store: st.s, today: "2027-02-23", fetchImpl: tg.fetchImpl });
  assert.equal(r.sent, 1);
  assert.deepEqual(st.claims, ["expiring:2027-03-02"]);
  assert.deepEqual(st.finished, [{ key: "expiring:2027-03-02", status: "sent", error: null }]);
  assert.ok(!tg.calls[0].body.includes(BOT));
  assert.equal(JSON.parse(tg.calls[0].body).chat_id, "-1001");
});

test("duplicidade: reserva recusada (já enviado/reservado) não envia de novo", async () => {
  const st = store([FB], false);
  const tg = telegram({ status: 200, body: { ok: true, result: { message_id: 1 } } });
  const r = await deliverCredentialAlerts({ config: CONFIG, store: st.s, today: "2027-02-23", fetchImpl: tg.fetchImpl });
  assert.deepEqual([r.duplicate, r.sent, tg.calls.length, st.finished.length], [1, 0, 0, 0]);
});

test("falhas: definitiva => failed (retomável no dia seguinte); sem resposta => uncertain (sem reenvio); erro sem token", async () => {
  const a = store([FB]);
  await deliverCredentialAlerts({ config: CONFIG, store: a.s, today: "2027-02-23", fetchImpl: telegram({ status: 400 }).fetchImpl });
  assert.equal(a.finished[0].status, "failed");
  const b = store([FB]);
  await deliverCredentialAlerts({ config: CONFIG, store: b.s, today: "2027-02-23", fetchImpl: telegram(new Error("rede " + BOT)).fetchImpl });
  assert.equal(b.finished[0].status, "uncertain");
  assert.ok(!(b.finished[0].error ?? "").includes(BOT));
  const c = store([FB]);
  await deliverCredentialAlerts({ config: CONFIG, store: c.s, today: "2027-02-23", fetchImpl: telegram({ status: 502 }).fetchImpl });
  assert.equal(c.finished[0].status, "uncertain");
});

test("recusa antecipada: só autenticação/permissão contam; o runner avisa sem alterar o registro do resultado", () => {
  assert.equal(isCredentialRejection("auth"), true);
  assert.equal(isCredentialRejection("permission"), true);
  for (const kind of ["rate_limit", "temporary", "rejected", "uncertain", null]) assert.equal(isCredentialRejection(kind), false);
  const runner = read("../src/lib/social/socialPublicationRunner.server.ts");
  assert.match(runner, /if \(error\) throw new Error\("Falha ao registrar o resultado do compartilhamento\."\);\n\s+if \(input\.outcome === "failed" && isCredentialRejection\(input\.errorKind\)\)/);
  assert.match(runner, /reportCredentialRejected\(\{ provider: "facebook", accountRef: config\.pageId, reason: rejection, secrets: \[config\.pageAccessToken\] \}\)/);
  const runtime = read("../src/lib/credentials/credentialAlertsRuntime.server.ts");
  assert.match(runtime, /\} catch \{\n\s+\/\/ Nunca interromper o compartilhamento/);
});

test("rota exige CRON_SECRET; tela só para owner/admin; nenhum campo de token na tela", () => {
  const route = read("../src/app/api/cron/credential-alerts/route.ts");
  assert.match(route, /request\.headers\.get\("authorization"\) !== "Bearer " \+ process\.env\.CRON_SECRET/);
  const page = read("../src/app/sistema/configuracoes/credenciais/page.tsx");
  assert.match(page, /\["owner", "admin"\]\.includes\(profile\.role\)/);
  assert.doesNotMatch(page, /type="password"|access_token|PAGE_ACCESS_TOKEN/);
  const actions = read("../src/app/sistema/configuracoes/credenciais/actions.ts");
  assert.match(actions, /\["owner", "admin"\]\.includes\(profile\.role\)/);
  assert.match(actions, /rpc\("update_integration_credential"/);
});

test("Instagram: mensagens com concordância de perfil, sem token", () => {
  const ig: CredentialAlertDue = { ...FB, provider: "instagram", account_label: "Perfil @jornal.informativoregional" };
  const expiring = buildCredentialAlertMessage(ig, "2027-02-23");
  assert.ok(expiring.startsWith("⚠️ INSTAGRAM — VENCIMENTO DE ACESSO\n\nA autorização de acesso ao perfil @jornal.informativoregional vencerá em 02/03/2027."));
  const refused = buildCredentialAlertMessage({ ...ig, kind: "invalidated", invalidated_reason: "Token do Instagram inválido (190)" }, "2026-12-10");
  assert.ok(refused.startsWith("🚫 INSTAGRAM — AUTORIZAÇÃO RECUSADA\n\nA Meta recusou a autorização de acesso ao perfil @jornal.informativoregional durante um compartilhamento."));
  assert.ok(buildCredentialAlertMessage(FB, "2027-02-23").includes("acesso à página Informativo Regional"));
});
