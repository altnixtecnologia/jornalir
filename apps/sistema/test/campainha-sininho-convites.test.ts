import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BELL_EXACT_LIMIT, BellSignalState, ChannelHealth, RecentIds, bellTopics, createCoalescer, fallbackActive, parseBellSignal, resolveBellSignalMode,
  type ParsedSignal,
} from "../src/lib/notifications/bellSignals";

/** Campainha experimental (04/12/2026): sininho e convites por Broadcast privado do banco. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const U = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
let seq = 0;
const delta = (changes: Array<[string, number]>, at: number, id = `m${++seq}`): ParsedSignal =>
  parseBellSignal("delta", { v: 1, id, at, changes: changes.map(([k, r]) => ({ k, rid: U(r) })) });

test("modo: padrão é o funcionamento atual e ignora opção local (desligamento emergencial); piloto só com opção local", () => {
  assert.equal(resolveBellSignalMode(undefined), "postgres_changes");
  assert.equal(resolveBellSignalMode(undefined, "broadcast"), "postgres_changes", "sem variável, opção local não liga");
  assert.equal(resolveBellSignalMode("postgres_changes", "broadcast"), "postgres_changes");
  assert.equal(resolveBellSignalMode("BROADCAST"), "postgres_changes");
  assert.equal(resolveBellSignalMode("pilot"), "postgres_changes");
  assert.equal(resolveBellSignalMode("pilot", "broadcast"), "broadcast");
  assert.equal(resolveBellSignalMode("broadcast"), "broadcast");
  assert.deepEqual(bellTopics(U(1)), { shared: "staff-bell", personal: `staff-user:${U(1)}` });
});

test("validação: payload fora do contrato v1 vira 'invalid' (e pede recontagem), nunca é aplicado", () => {
  for (const [event, payload] of [
    ["delta", null], ["delta", { v: 2, id: "a", at: 1, changes: [{ k: "n+", rid: U(1) }] }],
    ["delta", { v: 1, id: "a", at: 1, changes: [] }], ["delta", { v: 1, id: "a", at: 1, changes: [{ k: "x", rid: U(1) }] }],
    ["delta", { v: 1, id: "a", at: 1, changes: [{ k: "n+", rid: "1; drop" }] }], ["delta", { v: 1, id: "a", changes: [{ k: "n+", rid: U(1) }] }],
    ["outro", { v: 1, id: "a" }], ["delta", { v: 1, at: 1, changes: [{ k: "n+", rid: U(1) }] }],
  ] as const) assert.equal(parseBellSignal(event, payload).type, "invalid", JSON.stringify(payload));
  const state = new BellSignalState();
  assert.equal(state.apply(parseBellSignal("delta", { v: 9 })).recount, "all");
  const inv = parseBellSignal("invites", { v: 1, id: "i1", events: [U(1), "lixo", U(2)] });
  assert.deepEqual(inv, { type: "invites", id: "i1", events: [U(1), U(2)], more: false });
  assert.deepEqual(parseBellSignal("recount", { v: 1, id: "r", scope: "requests" }), { type: "recount", id: "r", scope: "requests" });
});

test("contagem sem consulta: n+/n-/r+/r- mudam o contador; avisos novos pedem o texto (lido sob RLS)", () => {
  const s = new BellSignalState();
  s.notifications.reset(2, [U(1), U(2)]); s.requests.reset(1, [U(9)]); s.own = 1;
  assert.equal(s.total(), 4);
  const r = s.apply(delta([["n+", 3]], 10));
  assert.equal(r.changed, true); assert.deepEqual(r.newNotificationIds, [U(3)]); assert.equal(s.total(), 5);
  s.apply(delta([["n-", 1], ["r-", 9], ["r+", 10]], 11));
  assert.equal(s.notifications.count, 2); assert.equal(s.requests.count, 1);
});

test("duplicados: o mesmo aviso (reconexão/dois caminhos) é descartado pelo id; a mesma transição repetida não conta duas vezes", () => {
  const s = new BellSignalState();
  s.notifications.reset(0, []);
  const sig = delta([["n+", 1]], 10, "dup");
  s.apply(sig);
  assert.equal(s.apply(sig).duplicate, true);
  s.apply(delta([["n+", 1]], 11)); // outra mensagem, mesma transição
  assert.equal(s.notifications.count, 1);
  // modo aproximado (mais de 500 não lidos)
  const a = new BellSignalState();
  a.notifications.reset(BELL_EXACT_LIMIT + 10, null);
  a.apply(delta([["n+", 1]], 10)); a.apply(delta([["n+", 1]], 11));
  assert.equal(a.notifications.count, BELL_EXACT_LIMIT + 11);
  assert.equal(a.notifications.isExact, false);
});

test("fora de ordem: transição mais antiga da mesma linha é ignorada; contador nunca fica negativo", () => {
  const s = new BellSignalState();
  s.notifications.reset(0, []);
  s.apply(delta([["n+", 1]], 10)); s.apply(delta([["n-", 1]], 20)); s.apply(delta([["n+", 1]], 15)); // n+ atrasado
  assert.equal(s.notifications.count, 0);
  const a = new BellSignalState();
  a.notifications.reset(0, null);
  for (let i = 0; i < 5; i++) a.apply(delta([["n-", 100 + i]], 10));
  assert.equal(a.notifications.count, 0);
});

test("recontagem: lote grande vira 1 recount; aviso que chega durante a consulta é reaplicado sem duplicar", () => {
  const s = new BellSignalState();
  assert.equal(s.apply(parseBellSignal("recount", { v: 1, id: "rc", scope: "notifications" })).recount, "notifications");
  const during = delta([["n+", 7]], 50);
  s.apply(during);
  s.notifications.reset(1, [U(7)]); // a consulta já incluía o 7
  s.apply(during, { replay: true });
  assert.equal(s.notifications.count, 1);
  assert.deepEqual(s.apply(during, { replay: true }).newNotificationIds, [], "reaplicação não repete aviso visual");
});

test("simulação com falhas: duplicação e desordem nunca desviam o contador exato; perda é corrigida pela recontagem", () => {
  let rnd = 42; const rand = () => ((rnd = (rnd * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let round = 0; round < 50; round++) {
    const truth = new Set<string>(); const sent: ParsedSignal[] = []; let at = 0;
    for (let i = 0; i < 80; i++) {
      const rid = Math.floor(rand() * 15); const on = rand() < 0.6; const key = U(rid);
      if (on === truth.has(key)) continue; // gatilho só envia transições reais
      if (on) truth.add(key); else truth.delete(key);
      sent.push(delta([[on ? "n+" : "n-", rid]], ++at));
    }
    // entrega: duplicações e trocas de vizinhos (sem perda)
    const delivered: ParsedSignal[] = [];
    for (const m of sent) { delivered.push(m); if (rand() < 0.2) delivered.push(m); }
    for (let i = 0; i + 1 < delivered.length; i++) if (rand() < 0.2) [delivered[i], delivered[i + 1]] = [delivered[i + 1], delivered[i]];
    const s = new BellSignalState(); s.notifications.reset(0, []);
    for (const m of delivered) s.apply(m);
    assert.equal(s.notifications.count, truth.size, `rodada ${round}`);
    // perda: pode divergir, e a recontagem de segurança corrige
    const lossy = new BellSignalState(); lossy.notifications.reset(0, []);
    for (const m of sent) if (rand() > 0.3) lossy.apply(m);
    lossy.notifications.reset(truth.size, [...truth]);
    assert.equal(lossy.notifications.count, truth.size);
  }
});

test("ids recentes limitados (memória constante) e saúde do canal desiste após 3 falhas seguidas", () => {
  const r = new RecentIds(3);
  assert.equal(r.remember("a"), true); r.remember("b"); r.remember("c"); r.remember("d");
  assert.equal(r.remember("a"), true, "o mais antigo saiu da janela");
  assert.equal(r.remember("d"), false);
  const h = new ChannelHealth(3);
  assert.equal(h.fail(), false); h.ok(); assert.equal(h.fail(), false); assert.equal(h.fail(), false); assert.equal(h.fail(), true);
});

test("desligamento emergencial: aviso control desliga; prazo local de volta ao D1/D2", () => {
  const off = parseBellSignal("control", { v: 1, id: "c1", enabled: false });
  assert.deepEqual(off, { type: "control", id: "c1", enabled: false });
  const s = new BellSignalState();
  assert.equal(s.apply(off).disable, true);
  assert.equal(s.apply(parseBellSignal("control", { v: 1, id: "c2", enabled: true })).disable, false);
  assert.equal(parseBellSignal("control", { v: 1, id: "c3", enabled: "no" }).type, "invalid");
  assert.equal(fallbackActive(String(Date.now() + 60_000)), true);
  assert.equal(fallbackActive(String(Date.now() - 1)), false);
  assert.equal(fallbackActive(null), false);
  assert.equal(fallbackActive("lixo"), false);
});

test("recontagem espalhada: atraso entre 1 e 4 s conforme o sorteio", async () => {
  const delays: number[] = [];
  const realSetTimeout = globalThis.setTimeout;
  (globalThis as any).setTimeout = (fn: () => void, ms: number) => { delays.push(ms); return realSetTimeout(fn, 0); };
  try {
    createCoalescer(() => {}, 1_000, 3_000, () => 0).schedule();
    createCoalescer(() => {}, 1_000, 3_000, () => 0.999).schedule();
  } finally { (globalThis as any).setTimeout = realSetTimeout; }
  assert.deepEqual(delays, [1_000, 3_997]);
});

test("agrupamento: vários avisos de convite em sequência viram uma recontagem", async () => {
  let n = 0;
  const c = createCoalescer(() => { n += 1; }, 20);
  for (let i = 0; i < 10; i++) c.schedule();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(n, 1);
  c.schedule(); c.cancel();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(n, 1);
});

test("sininho: canais privados, identidade por usuário, sem consulta de 30 s com canais ativos, segurança de 5 min mantida", () => {
  const bell = read("../src/components/admin/AdminNotificationBell.tsx");
  const broadcast = bell.slice(bell.indexOf("function leadBroadcast()"), bell.indexOf("const lead = () =>"));
  assert.ok(broadcast.length > 1000);
  assert.match(broadcast, /\.channel\(topic, \{ config: \{ private: true \} \}\)/);
  assert.match(broadcast, /\.on\("broadcast", \{ event: "\*" \}/);
  assert.doesNotMatch(broadcast, /postgres_changes/, "a campainha não usa postgres_changes");
  assert.doesNotMatch(broadcast, /\.send\(|httpSend\(/, "cliente nunca emite avisos");
  assert.match(broadcast, /else if \(Date\.now\(\) - lastFullAt >= BELL_SAFETY_FULL_REFRESH_MS\) void refreshAll\(\);/);
  assert.match(broadcast, /if \(reconnect && realtimeUp\(\)\) recount\.schedule\(\);/);
  assert.match(broadcast, /health\.fail\(\)\) \{[\s\S]*?disconnect\(\);/);
  assert.match(broadcast, /BELL_HIDDEN_REALTIME_GRACE_MS/);
  assert.match(broadcast, /data\?\.type === "ir-push"\) invites\.schedule\(\)/);
  assert.match(broadcast, /select\("id,title,message,href"\)\.in\("id", ids\)/, "texto do aviso lido sob RLS");
  assert.match(broadcast, /toastIds\.push\(\.\.\.result\.newNotificationIds\); toasts\.schedule\(\);/, "avisos próximos agrupados");
  assert.match(bell, /if \(!uid\) \{ setCount\(0\); setToast\(null\); return; \}/);
  assert.match(bell, /if \(message\.u !== userId\) return;/);
  assert.match(bell, /\}, \[client, uid\]\);/);
  // modo atual intacto como desligamento emergencial
  assert.match(bell, /function leadPostgresChanges\(\)/);
  assert.match(bell, /const lead = \(\) => \(currentBellSignalMode\(\) === "broadcast" \? leadBroadcast\(\) : leadPostgresChanges\(\)\);/);
  // desligamento emergencial sem deploy: aviso control e recusas voltam ao D1/D2 por um prazo
  assert.match(broadcast, /if \(result\.disable\) \{ fallbackToLegacy\(BELL_FALLBACK_AFTER_CONTROL_OFF_MS\); return; \}/);
  assert.match(broadcast, /fallbackToLegacy\(BELL_FALLBACK_AFTER_REFUSAL_MS\);/);
  assert.match(bell, /if \(fallbackActive\(readLocal\(BELL_FALLBACK_STORAGE_KEY\)\)\) return "postgres_changes";/);
  assert.match(broadcast, /createCoalescer\(\(\) => \{ if \(active\) void refreshAll\(\); \}, 1_000, BELL_RECOUNT_JITTER_MS\)/);
});

test("service worker: notificação/som inalterados; abas avisadas só com o tipo, falha isolada", () => {
  const sw = read("../public/sw.js");
  assert.match(sw, /const shown = self\.registration\.showNotification\(title/);
  assert.match(sw, /postMessage\(\{ type: "ir-push", kind:/);
  assert.doesNotMatch(sw.slice(sw.indexOf("const relay")), /body|title/, "sem texto no repasse");
  assert.match(sw, /\.catch\(\(\) => undefined\);\n\s+event\.waitUntil\(Promise\.all\(\[shown, relay\]\)\);/);
});

test("migration: só leitura para authenticated, avisos privados sem conteúdo, lote de 20, sem laço, rollback completo", () => {
  const sql = read("../../../supabase/migrations/20261212100000_bell_private_signals.sql");
  assert.equal((sql.match(/create policy/g) ?? []).length, 2);
  assert.equal((sql.match(/for select to authenticated/g) ?? []).length, 2);
  assert.doesNotMatch(sql, /for (insert|update|delete|all) to/i);
  assert.match(sql, /'staff-user:' \|\| \(select auth\.uid\(\)\)::text/);
  assert.match(sql, /p_event, p_topic, true\)/, "sempre privado");
  assert.match(sql, /select 20/);
  assert.doesNotMatch(sql, /'title'|'message'|'name'|'phone'|'email'/, "sem conteúdo nos avisos");
  assert.match(sql, /and \(select public\.bell_signals_enabled\(\)\)\n\s+and \(select public\.is_active_staff\(\)\)/);
  assert.equal((sql.match(/\(select public\.bell_signals_enabled\(\)\)/g) ?? []).length, 2, "as duas políticas respeitam o desligamento");
  assert.match(sql, /if not public\.bell_signals_enabled\(\) then\n/);
  // desligado: o próximo acontecimento reenvia o "control" (navegador inscrito que perdeu o aviso), no máximo 1/min
  assert.match(sql, /last_off_notice_at < now\(\) - interval '60 seconds'\n\s+and updated_at > now\(\) - interval '6 hours'[^\n]*\n\s+for update skip locked\);/);
  // 06/12/2026: instalada DESLIGADA — aplicar a migration não ativa nada (ligar é decisão separada).
  assert.match(sql, /values \(1, false, 'epoch'\) on conflict \(id\) do nothing;/);
  assert.equal((sql.match(/'control', 'staff-bell', true\)/g) ?? []).length, 2);
  assert.match(sql, /'control', 'staff-bell', true\)/);
  assert.match(sql, /revoke all on public\.bell_signal_control from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.bell_signals_enabled\(\) to authenticated;/);
  for (const fn of ["bell_signal_control_changed()", "bell_signal_send(text, text, jsonb)", "bell_signal_admin_notifications()", "bell_signal_site_requests()", "bell_signal_invitees()", "bell_signal_invite_events()", "bell_signal_invite_pairs(jsonb)", "bell_signal_batch_limit()"])
    assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
  assert.equal((sql.match(/for each statement/g) ?? []).length, 10);
  assert.doesNotMatch(sql, /on realtime\.messages\s+(referencing|for each)/);
  const rb = read("../../../supabase/rollback/20261212100000_bell_private_signals.rollback.sql");
  assert.equal((rb.match(/drop trigger if exists/g) ?? []).length, 11);
  assert.equal((rb.match(/drop function if exists/g) ?? []).length, 9);
  assert.match(rb, /drop table if exists public\.bell_signal_control;/);
  assert.equal((rb.match(/drop policy if exists/g) ?? []).length, 2);
});
