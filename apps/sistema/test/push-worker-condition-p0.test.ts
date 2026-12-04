import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agendaInvitationDedupeKey } from "../src/lib/notifications/agendaInvitationPolicy";

/** P0 (04/12/2026): a condição do cron em SQL precisa espelhar o que a rota de push processa. */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const sql = read("../../../supabase/migrations/20261209100000_push_worker_condition_and_event_kick.sql");
const route = read("../src/app/api/cron/push/route.ts");
const orchestrator = read("../src/app/api/cron/agenda-telegram/route.ts");
const coverage = read("../src/lib/notifications/coverageReminderPolicy.ts");

test("a rota chamada pelo cron continua executando Telegram, Web Push e push nativo juntos", () => {
  assert.match(orchestrator, /sendTelegramReminders\(request\),\n\s+runPushCron\(request\),\n\s+runNativePushCron\(request\),/);
  assert.match(sql, /url := 'https:\/\/controle\.altnix\.com\.br\/api\/cron\/agenda-telegram'/);
});

test("job por minuto: condições antigas preservadas e trabalho de push acrescentado (nenhum cron novo)", () => {
  assert.match(sql, /create or replace function public\.invoke_agenda_telegram_cron\(\)/);
  assert.match(sql, /site_request_telegram_dispatches d where d\.status in \('pending','failed'\) and d\.attempts < 3/);
  assert.match(sql, /\+ interval '11 minutes' > cur/);
  assert.match(sql, /and not public\.push_work_pending\(\) then/);
  assert.doesNotMatch(sql, /cron\.schedule\(/);
});

test("prazos da fila da equipe iguais aos da rota (agenda 10 min, urgente 60 min, demais 24 h) e preferências iguais ao optedIn", () => {
  assert.match(route, /event\.kind === "agenda" && ageMs > 10 \* 60 \* 1000/);
  assert.match(route, /event\.kind === "urgent" && ageMs > 60 \* 60 \* 1000/);
  assert.match(route, /const since = new Date\(Date\.now\(\) - 24 \* 60 \* 60 \* 1000\)/);
  assert.match(sql, /when 'agenda' then interval '10 minutes'\s+when 'urgent' then interval '60 minutes'\s+else interval '24 hours'/);
  assert.match(route, /if \(kind === "agenda"\) return preference\.agenda_enabled;\n\s+if \(kind === "urgent"\) return preference\.urgent_enabled;\n\s+return preference\.ordinary_enabled;/);
  assert.match(sql, /case e\.kind when 'agenda' then p\.agenda_enabled when 'urgent' then p\.urgent_enabled else p\.ordinary_enabled end/);
});

test("deduplicação usa os mesmos formatos de chave da rota (convite, cobertura, atraso)", () => {
  const key = agendaInvitationDedupeKey({ event_id: "E", profile_id: "P", invited_at: "T", status: "pending" } as never);
  assert.equal(key, "agenda:invite:E:P:T");
  assert.match(sql, /'agenda:invite:' \|\| i\.event_id \|\| ':' \|\| i\.profile_id \|\| ':%'/);
  assert.match(coverage, /\["coverage",kind,event\.id,due,state\.attendance_owner_id,state\.revision\]\.join\(":"\)/);
  assert.match(sql, /'coverage:' \|\| k\.kind \|\| ':' \|\| a\.id \|\| ':%:' \|\| r\.owner \|\| ':' \|\| r\.rev/);
  assert.match(route, /\["agenda",category,agenda\.id,timeKey,recipient\.profile_id\]\.join\(":"\)/);
  assert.match(sql, /'agenda:overdue:' \|\| a\.id \|\| ':%'/);
  // janelas: cobertura 10 min; atraso 60 min (mesmos valores da rota/política)
  assert.match(coverage, /shiftCoverageLocalMinute\(due,10\)<=nowLocal/);
  assert.match(route, /addMinutes\(overdueAt,60\) > now/);
});

test("campainha: 1 por transação, intervalo de 20 s sem espera, sem laço com a rota e sem quebrar a gravação", () => {
  assert.match(sql, /if jwt_role = 'service_role' then return null; end if;/);
  assert.match(sql, /current_setting\('ir\.push_kick_sent', true\)/);
  assert.match(sql, /last_kick_at < now\(\) - interval '20 seconds'\s+for update skip locked/);
  assert.match(sql, /exception when others then\s+raise warning 'kick_agenda_push_worker/);
  assert.match(sql, /r\.scheduled_at <= now\(\) \+ interval '1 minute'/);
  assert.match(sql, /after insert on public\.notification_events\s+referencing new table as new_rows\s+for each statement/);
  for (const fn of ["push_work_pending()", "call_agenda_push_worker(text)", "kick_agenda_push_worker()"]) {
    assert.ok(sql.includes("revoke all on function public." + fn + " from public, anon, authenticated"), fn);
  }
});

test("lotes por execução da rota inalterados", () => {
  assert.match(route, /const MAX_SEND_PER_RUN = 20;/);
  assert.match(route, /rpc\("claim_site_push_deliveries", \{ p_limit: 20 \}\)/);
});
