import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AGENDA_FALLBACK_AFTER_CONTROL_OFF_MS,
  AGENDA_FALLBACK_AFTER_REFUSAL_MS,
  AGENDA_FALLBACK_STORAGE_KEY,
  AGENDA_SIGNAL_TOPIC,
  openAgendaSync,
  parseAgendaSignal,
  resolveAgendaSignalMode,
  type KeyValueStore,
} from "../src/lib/notifications/agendaSignals";

/** 06/12/2026: Agenda e Pauta TV por Broadcast privado (migration 20261214100000), com volta ao modo atual. */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NOW = 1_800_000_000_000;

interface FakeChannel {
  topic: string;
  opts: unknown;
  listeners: { type: string; filter: Record<string, unknown>; cb: (m: { event: string; payload: unknown }) => void }[];
  status?: (s: string) => void;
  removed: boolean;
  on(type: string, filter: Record<string, unknown>, cb: (m: { event: string; payload: unknown }) => void): FakeChannel;
  subscribe(cb: (s: string) => void): FakeChannel;
}
function fakeClient() {
  const channels: FakeChannel[] = [];
  let setAuthCalls = 0;
  const client = {
    realtime: { setAuth: async () => { setAuthCalls += 1; } },
    channel(topic: string, opts?: unknown) {
      const ch: FakeChannel = {
        topic, opts, listeners: [], removed: false,
        on(type, filter, cb) { ch.listeners.push({ type, filter, cb }); return ch; },
        subscribe(cb) { ch.status = cb; return ch; },
      };
      channels.push(ch);
      return ch;
    },
    async removeChannel(ch: FakeChannel) { ch.removed = true; return "ok"; },
  };
  return { client: client as unknown as SupabaseClient, channels, setAuthCalls: () => setAuthCalls };
}
function memStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("modo: padrão é o atual; piloto só com opção local; volta temporária vence tudo", () => {
  assert.equal(resolveAgendaSignalMode(undefined, "broadcast", null, NOW), "postgres_changes");
  assert.equal(resolveAgendaSignalMode("pilot", null, null, NOW), "postgres_changes");
  assert.equal(resolveAgendaSignalMode("pilot", "broadcast", null, NOW), "broadcast");
  assert.equal(resolveAgendaSignalMode("broadcast", null, null, NOW), "broadcast");
  assert.equal(resolveAgendaSignalMode("broadcast", null, String(NOW + 1000), NOW), "postgres_changes");
  assert.equal(resolveAgendaSignalMode("broadcast", null, String(NOW - 1), NOW), "broadcast");
  assert.deepEqual(parseAgendaSignal("control", { v: 1, enabled: false }), { type: "control", enabled: false });
  assert.deepEqual(parseAgendaSignal("changed", { v: 1, t: "x" }), { type: "changed" });
  assert.deepEqual(parseAgendaSignal("qualquer", null), { type: "changed" }, "desconhecido = recarregar (seguro)");
});

test("modo atual: mesmo canal e mesmas tabelas de antes", () => {
  const f = fakeClient();
  const changes: number[] = [];
  const statuses: string[] = [];
  const sync = openAgendaSync(f.client, { legacyName: "agenda-equipe-u1", legacyTables: ["a", "b"], onChange: () => changes.push(1), onStatus: (s) => statuses.push(s), mode: "postgres_changes", store: null });
  assert.equal(f.channels.length, 1);
  assert.equal(f.channels[0].topic, "agenda-equipe-u1");
  assert.deepEqual(f.channels[0].listeners.map((l) => [l.type, l.filter.table]), [["postgres_changes", "a"], ["postgres_changes", "b"]]);
  f.channels[0].listeners[1].cb({ event: "UPDATE", payload: {} });
  f.channels[0].status?.("SUBSCRIBED");
  assert.deepEqual([changes.length, statuses], [1, ["SUBSCRIBED"]]);
  assert.equal(f.setAuthCalls(), 0, "modo atual não mexe na autenticação do Realtime");
  sync.stop();
  assert.equal(f.channels[0].removed, true);
});

test("piloto: canal privado staff-agenda; aviso dispara a recarga; nada de postgres_changes", async () => {
  const f = fakeClient();
  let changes = 0;
  const statuses: string[] = [];
  const sync = openAgendaSync(f.client, { legacyName: "tv-pauta-w", legacyTables: ["a"], onChange: () => { changes += 1; }, onStatus: (s) => statuses.push(s), mode: "broadcast", store: memStore() });
  await tick();
  assert.equal(f.setAuthCalls(), 1);
  assert.equal(f.channels.length, 1);
  assert.equal(f.channels[0].topic, AGENDA_SIGNAL_TOPIC);
  assert.deepEqual(f.channels[0].opts, { config: { private: true } });
  assert.deepEqual(f.channels[0].listeners.map((l) => l.type), ["broadcast"]);
  f.channels[0].status?.("SUBSCRIBED");
  f.channels[0].listeners[0].cb({ event: "changed", payload: { v: 1, t: "agenda_events", at: 1 } });
  assert.equal(changes, 1);
  assert.deepEqual(statuses, ["SUBSCRIBED"]);
  assert.equal(sync.mode(), "broadcast");
  sync.stop();
  f.channels[0].listeners[0].cb({ event: "changed", payload: {} });
  assert.equal(changes, 1, "depois de parar, nada");
});

test("piloto: 3 recusas seguidas → volta ao modo atual por 30 min, no mesmo componente", async () => {
  const f = fakeClient();
  const store = memStore();
  const statuses: string[] = [];
  const sync = openAgendaSync(f.client, { legacyName: "agenda-equipe-u1", legacyTables: ["a", "b"], onChange: () => {}, onStatus: (s) => statuses.push(s), mode: "broadcast", store, now: () => NOW });
  await tick();
  const priv = f.channels[0];
  priv.status?.("CHANNEL_ERROR");
  priv.status?.("TIMED_OUT");
  assert.equal(f.channels.length, 1, "2 falhas ainda insistem");
  priv.status?.("CHANNEL_ERROR");
  assert.equal(priv.removed, true);
  assert.equal(f.channels.length, 2);
  assert.equal(f.channels[1].topic, "agenda-equipe-u1");
  assert.equal(store.data.get(AGENDA_FALLBACK_STORAGE_KEY), String(NOW + AGENDA_FALLBACK_AFTER_REFUSAL_MS));
  assert.equal(sync.mode(), "postgres_changes");
  f.channels[1].status?.("SUBSCRIBED");
  assert.deepEqual(statuses, ["CHANNEL_ERROR", "TIMED_OUT", "SUBSCRIBED"], "componente reconcilia no SUBSCRIBED do modo atual");
  priv.status?.("CHANNEL_ERROR");
  assert.equal(f.channels.length, 2, "status atrasado do canal antigo é ignorado");
  sync.stop();
});

test("piloto: aviso de desligamento → modo atual por 6 h", async () => {
  const f = fakeClient();
  const store = memStore();
  const sync = openAgendaSync(f.client, { legacyName: "x", legacyTables: ["a"], onChange: () => {}, onStatus: () => {}, mode: "broadcast", store, now: () => NOW });
  await tick();
  f.channels[0].listeners[0].cb({ event: "control", payload: { v: 1, enabled: true } });
  assert.equal(f.channels.length, 1, "control ligado não muda nada");
  f.channels[0].listeners[0].cb({ event: "control", payload: { v: 1, enabled: false } });
  assert.equal(f.channels[0].removed, true);
  assert.equal(f.channels[1].topic, "x");
  assert.equal(store.data.get(AGENDA_FALLBACK_STORAGE_KEY), String(NOW + AGENDA_FALLBACK_AFTER_CONTROL_OFF_MS));
  sync.stop();
});

test("parar antes do setAuth terminar não abre canal", async () => {
  const f = fakeClient();
  const sync = openAgendaSync(f.client, { legacyName: "x", legacyTables: ["a"], onChange: () => {}, onStatus: () => {}, mode: "broadcast", store: null });
  sync.stop();
  await tick();
  assert.equal(f.channels.length, 0);
});

test("componentes: Agenda e TV usam a sincronização única; TV pareada intocada; mesmas tabelas", () => {
  const agenda = read("../src/features/agenda/AgendaWorkspace.tsx");
  assert.match(agenda, /openAgendaSync\(realtimeClient, \{\n\s+legacyName: "agenda-equipe-" \+ data\.currentUserId,\n\s+legacyTables: AGENDA_SYNC_TABLES,\n\s+onChange: scheduleRefresh,/);
  assert.doesNotMatch(agenda, /\.on\("postgres_changes"/);
  assert.match(agenda, /if \(subscribedOnce\) scheduleRefresh\(\);/, "reconciliação na reconexão preservada");
  assert.match(agenda, /AGENDA_HIDDEN_REALTIME_GRACE_MS/, "pausa da aba oculta preservada");
  const tv = read("../src/features/pauta-tv/PautaTvBoard.tsx");
  assert.match(tv, /legacyName:"tv-pauta-"\+activeSnapshot\.weekStart/);
  assert.match(tv, /TV_STAFF_SYNC_TABLES=\["weekly_pauta_items","agenda_events","agenda_event_assignees","event_coverages","event_coverage_members","event_coverage_member_transfers","pauta_week_overrides"\]/);
  assert.match(tv, /sync\.stop\(\);/);
  assert.match(tv, /if\(deviceMode\|\|halted\)return;\n\s+\/\/ Sessão autenticada/, "modo dispositivo não abre canal");
  const mig = read("../../../supabase/migrations/20261214100000_agenda_tv_broadcast_signals.sql");
  for (const table of ["agenda_events", "agenda_event_assignees", "weekly_pauta_items", "pauta_week_overrides", "event_coverages", "event_coverage_members", "event_coverage_member_transfers", "event_coverage_transfers"]) {
    assert.match(mig, new RegExp("'" + table + "'"));
  }
  assert.doesNotMatch(mig, /for insert|grant[^;]*agenda_signal_send/i, "cliente não envia");
  // 06/12/2026: instalada DESLIGADA; reaviso de desligamento só após desligamento real recente.
  assert.match(mig, /values \(1, false, 'epoch'\) on conflict \(id\) do nothing;/);
  assert.match(mig, /updated_at > now\(\) - interval '6 hours'/);
});
