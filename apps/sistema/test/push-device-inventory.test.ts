import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PUSH_DEVICE_LIST_LIMIT,
  httpStatusFromDeliveryError,
  orderPushDevices,
  pushDeviceHealth,
  pushDeviceLabel,
  pushDeviceSuggestedAction,
  pushProviderFromEndpoint,
  samePushEndpoint,
  type PushDeviceSummary,
} from "../src/lib/notifications/pushDeviceInventory";
import { pushTestMessage } from "../src/lib/notifications/pushTestPolicy";

/** 05/12/2026: dispositivo de 10/11 (Firefox) com Web Push HTTP 401 — identificação e regularização seguras. */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const actions = read("../src/features/notificacoes/actions.ts");
const ui = read("../src/features/notificacoes/PushDeviceRegistration.tsx");
const route = read("../src/app/api/cron/push/route.ts");

test("provedor e rótulo vêm do endpoint, sem expor o endereço", () => {
  assert.equal(pushProviderFromEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"), "mozilla");
  assert.equal(pushProviderFromEndpoint("https://fcm.googleapis.com/fcm/send/abc"), "google");
  assert.equal(pushProviderFromEndpoint("https://web.push.apple.com/abc"), "apple");
  assert.equal(pushProviderFromEndpoint("https://wns2-bl2p.notify.windows.com/w/?token=x"), "microsoft");
  assert.equal(pushProviderFromEndpoint("não é url"), "desconhecido");
  assert.equal(pushDeviceLabel("https://updates.push.services.mozilla.com/wpush/v2/abc", "web"), "Firefox · computador ou navegador");
  assert.equal(pushDeviceLabel("https://fcm.googleapis.com/fcm/send/abc", "android"), "Chrome, Edge ou Android · Android");
  assert.ok(!pushDeviceLabel("https://fcm.googleapis.com/fcm/send/SEGREDO", "web").includes("SEGREDO"));
});

test("código HTTP só é lido do formato gravado pela rota", () => {
  assert.equal(httpStatusFromDeliveryError("Web Push HTTP 401"), 401);
  assert.equal(httpStatusFromDeliveryError("Web Push HTTP 410"), 410);
  assert.equal(httpStatusFromDeliveryError("Provedor Web Push não autorizado"), null);
  assert.equal(httpStatusFromDeliveryError(null), null);
});

test("situação considera a entrega mais recente (caso real: Firefox 401; Chrome aceito)", () => {
  assert.equal(pushDeviceHealth(true, { status: "failed", at: "2026-12-05T17:41:42Z", lastError: "Web Push HTTP 401" }), "chave_diferente");
  assert.equal(pushDeviceHealth(true, { status: "failed", at: "x", lastError: "Web Push HTTP 403" }), "chave_diferente");
  assert.equal(pushDeviceHealth(true, { status: "sent", at: "x", lastError: null }), "ok");
  assert.equal(pushDeviceHealth(true, { status: "expired", at: "x", lastError: "Web Push HTTP 410" }), "expirado");
  assert.equal(pushDeviceHealth(true, { status: "failed", at: "x", lastError: "Web Push HTTP 429" }), "falha");
  assert.equal(pushDeviceHealth(true, { status: "failed", at: "x", lastError: "This operation was aborted" }), "falha");
  assert.equal(pushDeviceHealth(true, null), "sem_entregas");
  assert.equal(pushDeviceHealth(false, { status: "failed", at: "x", lastError: "Web Push HTTP 401" }), "desativado");
});

test("ação sugerida: recadastrar só no próprio aparelho; nos demais, desativar", () => {
  assert.equal(pushDeviceSuggestedAction({ health: "chave_diferente", isCurrent: true }), "recadastrar");
  assert.equal(pushDeviceSuggestedAction({ health: "chave_diferente", isCurrent: false }), "desativar");
  assert.equal(pushDeviceSuggestedAction({ health: "ok", isCurrent: false }), null);
  assert.equal(pushDeviceSuggestedAction({ health: "falha", isCurrent: true }), null);
});

test("este dispositivo: comparação exata e nunca com valores vazios", () => {
  assert.equal(samePushEndpoint("https://a/1", "https://a/1"), true);
  assert.equal(samePushEndpoint("https://a/1", "https://a/2"), false);
  assert.equal(samePushEndpoint("", ""), false);
  assert.equal(samePushEndpoint("https://a/1", null), false);
});

test("ordem: atual, ativos, mais recentes; limite de linhas", () => {
  const base = (id: string, createdAt: string, enabled: boolean, isCurrent = false): PushDeviceSummary => ({
    id, label: id, platform: "web", createdAt, enabled, lastSuccessAt: null, lastFailureAt: null, lastFailureStatus: null,
    health: enabled ? "ok" : "desativado", isCurrent,
  });
  const ordered = orderPushDevices([
    base("antigo-ativo", "2026-11-10T00:00:00Z", true),
    base("desativado", "2026-12-01T00:00:00Z", false),
    base("atual", "2026-12-05T00:00:00Z", true, true),
    base("novo-ativo", "2026-12-04T00:00:00Z", true),
  ]);
  assert.deepEqual(ordered.map((d) => d.id), ["atual", "novo-ativo", "antigo-ativo", "desativado"]);
  const many = Array.from({ length: 40 }, (_, i) => base("d" + i, "2026-11-" + String(10 + (i % 18)).padStart(2, "0") + "T00:00:00Z", true));
  assert.equal(orderPushDevices(many).length, PUSH_DEVICE_LIST_LIMIT);
});

test("teste recusado com 401/403 orienta recadastrar; demais recusas continuam genéricas", () => {
  const m401 = pushTestMessage({ status: "rejected", httpStatus: 401 });
  assert.equal(m401.ok, false);
  assert.match(m401.title, /Inscrição inválida/);
  assert.match(m401.text, /Recadastrar este dispositivo/);
  assert.match(pushTestMessage({ status: "rejected", httpStatus: 500 }).text, /HTTP 500/);
});

test("ações do servidor: só a própria conta, sem endpoint/chaves na resposta, sem exclusão", () => {
  const list = actions.slice(actions.indexOf("export async function listMyPushDevicesAction"), actions.indexOf("export async function disableMyPushDeviceAction"));
  assert.match(list, /\.eq\("profile_id", user\.id\)/);
  assert.match(list, /\.limit\(30\)/);
  assert.match(list, /\.limit\(300\)/);
  assert.doesNotMatch(list, /subscription_payload/);
  assert.doesNotMatch(list.slice(list.indexOf("const summaries")), /endpoint:/);
  const disable = actions.slice(actions.indexOf("export async function disableMyPushDeviceAction"));
  assert.match(disable, /browserSession\.from\("notification_devices"\)/, "usa a sessão do usuário (RLS), não service_role");
  assert.match(disable, /\.update\(\{ enabled: false/);
  assert.match(disable, /\.eq\("profile_id", user\.id\)/);
  assert.doesNotMatch(actions, /notification_devices"\)[^;]*\.delete\(/);
  assert.doesNotMatch(disable, /notification_preferences/);
});

test("interface: recadastro desativa a linha antiga, lista sob demanda e sem intervalo", () => {
  assert.match(ui, /forceNew \|\| !matchesServerKey\(existing, key\)/);
  const swap = ui.slice(ui.indexOf("if (existing && (forceNew"), ui.indexOf("await existing.unsubscribe();"));
  assert.match(swap, /update\(\{ enabled: false/);
  assert.match(swap, /\.eq\("subscription_endpoint", existing\.endpoint\)/);
  assert.match(ui, /setSetup\("stale"\)/);
  assert.match(ui, /Recadastrar este dispositivo/);
  assert.match(ui, /window\.confirm\(/);
  assert.doesNotMatch(ui, /setInterval|setTimeout/);
  assert.doesNotMatch(ui, /notification_preferences/);
});

test("rota de envio inalterada: só 404/410 desativam automaticamente (401/403 nunca)", () => {
  assert.match(route, /if \(result\.expired\) \{\s*await db\.from\("notification_devices"\)\.update\(\{ enabled: false \}\)/);
});
