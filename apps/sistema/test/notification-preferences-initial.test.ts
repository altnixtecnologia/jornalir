import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INITIAL_SISTEMA_PREFERENCES,
  NOTIFICATION_PREFERENCES_OFF,
  preferenceNotice,
} from "../src/lib/notifications/notificationPreferenceDefaults";
import {
  PUSH_TEST_TAG,
  pushTestMessage,
  pushTestPayload,
  pushTestRetryAfterSeconds,
  pushTestWindowStart,
  validPushEndpoint,
} from "../src/lib/notifications/pushTestPolicy";

/** 05/12/2026: consentimento explícito, sugestão inicial confirmada pela pessoa e teste direto ao dispositivo. */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const prefsUi = read("../src/features/notificacoes/NotificationPreferences.tsx");
const deviceUi = read("../src/features/notificacoes/PushDeviceRegistration.tsx");
const action = read("../src/features/notificacoes/actions.ts");
const route = read("../src/app/api/cron/push/route.ts");

test("sugestão inicial: Agenda e importantes ligados, administrativos comuns desligados, som e vibração ligados", () => {
  assert.deepEqual(INITIAL_SISTEMA_PREFERENCES, {
    ordinary_enabled: false, urgent_enabled: true, agenda_enabled: true, sound_enabled: true, vibration_enabled: true,
  });
});

test("avisos: sem linha e nenhum tipo marcado", () => {
  assert.equal(preferenceNotice(false, INITIAL_SISTEMA_PREFERENCES), "not_saved");
  assert.equal(preferenceNotice(true, NOTIFICATION_PREFERENCES_OFF), "no_push_type");
  assert.equal(preferenceNotice(true, INITIAL_SISTEMA_PREFERENCES), null);
});

test("consentimento explícito: ativar o dispositivo não grava preferências; primeira confirmação não sobrescreve", () => {
  assert.doesNotMatch(deviceUi, /notification_preferences/);
  assert.match(prefsUi, /if \(!saved\) \{[\s\S]*?\.upsert\(row, \{ onConflict: "profile_id,app_kind", ignoreDuplicates: true \}\)\.select\("profile_id"\)/);
  assert.match(prefsUi, /Confirmar preferências/);
});

test("textos desatualizados removidos e sininho independente das preferências", () => {
  assert.doesNotMatch(prefsUi, /ainda serão ativados em uma etapa posterior/);
  assert.doesNotMatch(deviceUi, /depende da ativação do serviço push/);
  assert.match(prefsUi, /sininho do sistema aparecem sempre/);
});

test("teste: só o dispositivo solicitado do usuário autenticado, sem fila nem categorias", () => {
  assert.match(action, /auth\.getUser\(\)/);
  assert.match(action, /\.eq\("profile_id", user\.id\)\.eq\("app_kind", "sistema"\)\.eq\("enabled", true\)\s*\.eq\("subscription_endpoint", endpoint\)/);
  assert.doesNotMatch(action, /notification_events|notification_preferences/);
  assert.match(deviceUi, /sendMyPushTestAction\(subscription\.endpoint\)/);
});

test("teste: limite atômico por janela de 2 min na tabela de limites existente, antes do envio", () => {
  assert.match(action, /from\("native_push_rate_limits"\)[\s\S]*?ignoreDuplicates: true \}\)\s*\.select\("client_hash"\)/);
  assert.ok(action.indexOf("native_push_rate_limits") < action.indexOf("sendWebPush("));
  assert.equal(pushTestWindowStart(Date.UTC(2026, 11, 5, 12, 3, 59)), "2026-12-05T12:02:00.000Z");
  assert.equal(pushTestWindowStart(Date.UTC(2026, 11, 5, 12, 2, 0)), "2026-12-05T12:02:00.000Z");
  assert.equal(pushTestRetryAfterSeconds(Date.UTC(2026, 11, 5, 12, 3, 30)), 30);
});

test("teste: identificado como teste, etiqueta fixa e mensagens sem afirmar recebimento físico", () => {
  const p = pushTestPayload();
  assert.match(p.title, /^TESTE/);
  assert.equal(p.tag, PUSH_TEST_TAG);
  const accepted = pushTestMessage({ status: "accepted", httpStatus: 201 });
  assert.equal(accepted.ok, true);
  assert.match(accepted.text, /aceitou/);
  assert.doesNotMatch(accepted.text, /recebid|entregue no aparelho/i);
  assert.equal(pushTestMessage({ status: "rate_limited", retryAfterSeconds: 40 }).ok, false);
  assert.equal(pushTestMessage({ status: "expired", httpStatus: 410 }).ok, false);
  assert.equal(validPushEndpoint("https://fcm.googleapis.com/fcm/send/abcdef123"), true);
  assert.equal(validPushEndpoint("http://fcm.googleapis.com/fcm/send/abcdef123"), false);
  assert.equal(validPushEndpoint(42), false);
});

test("sem consulta periódica nova nas telas", () => {
  for (const src of [prefsUi, deviceUi]) {
    assert.doesNotMatch(src, /setInterval|setTimeout/);
    assert.doesNotMatch(src, /\.channel\(/);
  }
});

test("servidor de rotina inalterado: sem preferência, nenhum push", () => {
  assert.match(route, /if \(!pref \|\| !optedIn\(event\.kind, pref\)\) continue;/);
});
