import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INITIAL_SISTEMA_PREFERENCES,
  NOTIFICATION_PREFERENCES_OFF,
  initialPreferenceRow,
  preferenceNotice,
} from "../src/lib/notifications/notificationPreferenceDefaults";

/** 05/12/2026: nenhum funcionário tinha preferências; sem linha o push não é enviado (regra do servidor mantida). */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const prefsUi = read("../src/features/notificacoes/NotificationPreferences.tsx");
const deviceUi = read("../src/features/notificacoes/PushDeviceRegistration.tsx");
const route = read("../src/app/api/cron/push/route.ts");

test("configuração inicial liga só a Agenda (não ativa todos os tipos de push)", () => {
  assert.deepEqual(
    { ordinary: INITIAL_SISTEMA_PREFERENCES.ordinary_enabled, urgent: INITIAL_SISTEMA_PREFERENCES.urgent_enabled, agenda: INITIAL_SISTEMA_PREFERENCES.agenda_enabled },
    { ordinary: false, urgent: false, agenda: true },
  );
  const row = initialPreferenceRow("11111111-1111-1111-1111-111111111111", "2026-12-05T00:00:00.000Z");
  assert.equal(row.app_kind, "sistema");
  assert.equal(row.profile_id, "11111111-1111-1111-1111-111111111111");
});

test("avisos: sem linha, nenhum tipo marcado e teste que depende de administrativos", () => {
  assert.equal(preferenceNotice(false, INITIAL_SISTEMA_PREFERENCES), "not_saved");
  assert.equal(preferenceNotice(true, NOTIFICATION_PREFERENCES_OFF), "no_push_type");
  assert.equal(preferenceNotice(true, INITIAL_SISTEMA_PREFERENCES), null);
  assert.equal(preferenceNotice(true, INITIAL_SISTEMA_PREFERENCES, true), "test_needs_ordinary");
  assert.equal(preferenceNotice(true, { ...INITIAL_SISTEMA_PREFERENCES, ordinary_enabled: true }, true), null);
});

test("ativação do dispositivo cria a configuração inicial sem sobrescrever preferências salvas", () => {
  assert.match(deviceUi, /from\("notification_preferences"\)\s*\.upsert\(initialPreferenceRow\(profile\.id, new Date\(\)\.toISOString\(\)\), \{ onConflict: "profile_id,app_kind", ignoreDuplicates: true \}\)/);
  // o registro do dispositivo continua antes e independente
  assert.ok(deviceUi.indexOf('from("notification_devices").upsert') < deviceUi.indexOf("initialPreferenceRow(profile.id"));
});

test("textos desatualizados removidos e sininho independente das preferências", () => {
  assert.doesNotMatch(prefsUi, /ainda serão ativados em uma etapa posterior/);
  assert.doesNotMatch(deviceUi, /depende da ativação do serviço push/);
  assert.match(prefsUi, /sininho do sistema aparecem sempre/);
});

test("sem consulta periódica nova: só eventos da própria página", () => {
  for (const src of [prefsUi, deviceUi]) {
    assert.doesNotMatch(src, /setInterval|setTimeout/);
    assert.doesNotMatch(src, /\.channel\(/);
  }
});

test("servidor inalterado: sem preferência, nenhum push", () => {
  assert.match(route, /if \(!pref \|\| !optedIn\(event\.kind, pref\)\) continue;/);
});
