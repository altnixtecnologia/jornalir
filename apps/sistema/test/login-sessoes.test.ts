import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  IDLE_LIMIT_MS,
  IDLE_WARNING_MS,
  formatRemaining,
  idleDecision,
  isSessionMessage,
  latestActivity,
  parseStoredActivity,
  serializeStoredActivity,
} from "../src/lib/session/idlePolicy";
import { afterLoginDestination, loginUrl, safeInternalNext } from "../src/lib/session/safeNext";
import {
  REMEMBERED_ACCOUNTS_KEY,
  REMEMBERED_ACCOUNTS_MAX,
  forgetAccount,
  listRememberedAccounts,
  rememberAccount,
  type KeyValueStore,
} from "../src/lib/auth/rememberedAccounts";

/** 06/12/2026: login inteligente, inatividade compartilhada entre abas, continuar de onde parou e Pauta TV 24 h. */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const T0 = Date.parse("2026-12-06T12:00:00Z");
const MIN = 60_000;

test("inatividade: 15 min com aviso no último minuto; relógio decide (suspensão)", () => {
  assert.equal(IDLE_LIMIT_MS, 15 * MIN);
  assert.equal(IDLE_WARNING_MS, MIN);
  assert.deepEqual(idleDecision(T0, T0), { phase: "active", nextCheckInMs: 14 * MIN, remainingMs: 15 * MIN });
  assert.equal(idleDecision(T0 + 14 * MIN, T0).phase, "warning");
  assert.equal(idleDecision(T0 + 14 * MIN + 30_000, T0).remainingMs, 30_000);
  assert.equal(idleDecision(T0 + 15 * MIN, T0).phase, "expired");
  // Computador suspenso por 3 h: na volta, a primeira verificação já encerra (sem esperar temporizador).
  assert.equal(idleDecision(T0 + 180 * MIN, T0).phase, "expired");
  // Relógio para trás não encerra.
  assert.equal(idleDecision(T0 - 5 * MIN, T0).phase, "active");
  assert.equal(formatRemaining(59_100), "1:00");
  assert.equal(formatRemaining(44_200), "45 s");
  assert.equal(formatRemaining(75_000), "1:15");
});

test("inatividade entre abas: atividade em qualquer aba mantém todas; nenhuma atividade encerra todas", () => {
  const user = "u-1";
  let shared: string | null = serializeStoredActivity(user, T0);
  const tabs = Array.from({ length: 5 }, () => ({ local: T0 }));
  const phaseAt = (now: number) => tabs.map((tab) => {
    tab.local = latestActivity(tab.local, parseStoredActivity(shared, user));
    return idleDecision(now, tab.local).phase;
  });
  // Atividade só na aba 3, a cada 10 min, durante 1 h: ninguém expira.
  for (let minute = 10; minute <= 60; minute += 10) {
    tabs[2].local = T0 + minute * MIN;
    shared = serializeStoredActivity(user, tabs[2].local);
    assert.deepEqual(phaseAt(T0 + (minute + 9) * MIN), ["active", "active", "active", "active", "active"]);
  }
  // Depois, nenhuma interação: 15 min depois da última, as 5 expiram juntas.
  assert.deepEqual(phaseAt(T0 + 75 * MIN), ["expired", "expired", "expired", "expired", "expired"]);
});

test("inatividade: registro de outro usuário nunca vale; mensagens entre abas validadas", () => {
  const raw = serializeStoredActivity("outro", T0);
  assert.equal(parseStoredActivity(raw, "eu"), null);
  assert.equal(parseStoredActivity(raw, "outro"), T0);
  assert.equal(parseStoredActivity("{lixo", "eu"), null);
  assert.equal(isSessionMessage({ t: "ending", reason: "inatividade", u: "x" }), true);
  assert.equal(isSessionMessage({ t: "ended", reason: "saida", u: "x" }), true);
  assert.equal(isSessionMessage({ t: "continue", u: "x", at: 1 }), true);
  assert.equal(isSessionMessage({ t: "ending", reason: "outra", u: "x" }), false);
  assert.equal(isSessionMessage({ t: "continue", u: 1, at: 1 }), false);
});

test("continuar de onde parou: só caminho interno do painel (sem redirecionamento externo)", () => {
  assert.equal(safeInternalNext("/sistema/financeiro?status=aberto&pagina=3"), "/sistema/financeiro?status=aberto&pagina=3");
  assert.equal(safeInternalNext("/agenda?view=pauta"), "/agenda?view=pauta");
  assert.equal(safeInternalNext("/tv/pauta?date=2026-12-06&formato=16x9"), "/tv/pauta?date=2026-12-06&formato=16x9");
  for (const bad of [
    "https://evil.example/sistema", "//evil.example/sistema", "/\\evil.example", "javascript:alert(1)",
    "/sistemax", "/login", "/api/cron/push", "/assinar-contrato/abc", "", null, undefined,
    "/sistema/\u0000", "/sistema/" + "a".repeat(600), "/sistema/../api/cron/push",
  ]) assert.equal(safeInternalNext(bad as string), null, String(bad));
  assert.equal(afterLoginDestination("//evil.example"), "/sistema");
  assert.equal(loginUrl("inatividade", "/sistema/clientes?q=ana"), "/login?erro=inatividade&next=%2Fsistema%2Fclientes%3Fq%3Dana");
  assert.equal(loginUrl("sessao", "https://evil.example"), "/login?erro=sessao");
  assert.equal(loginUrl("sessao", "/sistema"), "/login?erro=sessao");
  assert.equal(loginUrl("sessao", "/tv/pauta"), "/login?erro=sessao&next=%2Ftv%2Fpauta", "TV mantém o retorno de antes");
});

test("contas lembradas: só e-mail e nome; máximo 5; esquecer; nunca senha", () => {
  const data = new Map<string, string>();
  const store: KeyValueStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  rememberAccount(store, { email: "Ana@IR.com.br ", name: "Ana Souza" }, 1);
  rememberAccount(store, { email: "bia@ir.com.br", name: "Bia" }, 2);
  rememberAccount(store, { email: "ana@ir.com.br", name: "Ana Souza" }, 3);
  assert.deepEqual(listRememberedAccounts(store).map((a) => a.email), ["ana@ir.com.br", "bia@ir.com.br"]);
  for (let i = 0; i < 8; i += 1) rememberAccount(store, { email: `p${i}@ir.com.br`, name: `P${i}` }, 10 + i);
  assert.equal(listRememberedAccounts(store).length, REMEMBERED_ACCOUNTS_MAX);
  assert.equal(listRememberedAccounts(store)[0].email, "p7@ir.com.br");
  forgetAccount(store, "P7@ir.com.br");
  assert.equal(listRememberedAccounts(store).some((a) => a.email === "p7@ir.com.br"), false);
  rememberAccount(store, { email: "nao-e-email", name: "x" }, 99);
  assert.equal(listRememberedAccounts(store).some((a) => a.email === "nao-e-email"), false);
  const raw = data.get(REMEMBERED_ACCOUNTS_KEY) ?? "";
  assert.doesNotMatch(raw, /password|senha|token|role/i);
  for (const a of JSON.parse(raw)) assert.deepEqual(Object.keys(a).sort(), ["email", "lastUsedAt", "name"]);
  // Armazenamento corrompido ou bloqueado: lista vazia, sem erro.
  data.set(REMEMBERED_ACCOUNTS_KEY, "{");
  assert.deepEqual(listRememberedAccounts(store), []);
  assert.deepEqual(listRememberedAccounts(null), []);
});

test("login: formulário real para os gerenciadores de senha; senha nunca guardada pelo app", () => {
  const page = read("../src/app/login/page.tsx");
  assert.match(page, /autoComplete="username"/);
  assert.match(page, /autoComplete="current-password"/);
  assert.match(page, /name="password"/);
  assert.match(page, /Lembrar minha conta neste computador/);
  assert.match(page, /Usar outra conta/);
  assert.match(page, /Esquecer conta neste computador/);
  assert.match(page, /Esqueci minha senha/);
  assert.match(page, /resetPasswordForEmail/, "recuperação de senha preservada");
  assert.match(page, /<PasswordInput/, "mostrar/ocultar senha reaproveitado");
  assert.match(page, /afterLoginDestination\(searchParams\.get\("next"\)\)/);
  assert.doesNotMatch(page, /(localStorage|sessionStorage|indexedDB|document\.cookie)[^\n]*password/i);
  assert.doesNotMatch(page, /rememberAccount\([^)]*password/);
  assert.doesNotMatch(page, /captcha|turnstile/i, "Turnstile não ativado nesta etapa");
});

test("sair e inatividade: escopo local (não derruba outros aparelhos), Realtime fechado antes, navegação completa", () => {
  const provider = read("../src/lib/auth/AuthProvider.tsx");
  assert.doesNotMatch(provider, /auth\.signOut\(\)/, "signOut() sem opções é global no SDK");
  assert.match(provider, /endBrowserSession\(client, "saida", profile\.id\)/);
  const end = read("../src/lib/session/sessionTermination.ts");
  const body = end.slice(end.indexOf("export async function endBrowserSession"), end.indexOf("export function followSessionEnd"));
  const order = ["ending = reason", "postSessionMessage({ t: \"ending\"", "stopRealtime(client)", "signOut({ scope: \"local\" })", "postSessionMessage({ t: \"ended\"", "window.location.replace"];
  let last = -1;
  for (const step of order) {
    const at = body.indexOf(step);
    assert.ok(at > last, "ordem: " + step);
    last = at;
  }
  assert.match(end, /removeAllChannels\(\)/);
  assert.doesNotMatch(end, /scope: "global"|scope: "others"/);
  assert.doesNotMatch(end, /push_devices|notification_preferences|unsubscribe\(/, "não remove dispositivo nem preferências");
  for (const file of ["../src/components/admin/AccountMenu.tsx", "../src/components/admin/AdminShell.tsx"]) {
    assert.doesNotMatch(read(file), /router\.push\("\/login"\)/);
  }
});

test("guarda de inatividade: sem servidor, sem polling; só eventos humanos; montada no painel, Agenda e TV web", () => {
  const guard = read("../src/components/session/IdleSessionGuard.tsx");
  assert.doesNotMatch(guard, /fetch\(|\.rpc\(|\.from\(|\.channel\(|getUser\(/, "nenhuma consulta ao servidor");
  assert.equal((guard.match(/setInterval\(/g) ?? []).length, 1, "só o contador do aviso final");
  assert.match(guard, /HUMAN_EVENTS = \["pointerdown", "pointermove", "keydown", "wheel", "touchstart"\]/);
  assert.match(guard, /ACTIVITY_WRITE_THROTTLE_MS/);
  assert.match(guard, /"visibilitychange", onResume/);
  assert.match(guard, /Continuar conectado/);
  const gate = read("../src/components/admin/AuthGate.tsx");
  assert.match(gate, /<IdleSessionGuard \/>/);
  assert.match(gate, /if \(sessionEndingReason\(\)\) return;/);
  assert.match(gate, /loginUrl\("sessao", here\)/);
  const board = read("../src/features/pauta-tv/PautaTvBoard.tsx");
  assert.match(board, /\{deviceMode\?null:<IdleSessionGuard\/>\}/, "TV pareada não depende de interação; visualização com sessão sim");
  const middleware = read("../src/middleware.ts");
  assert.match(middleware, /afterLoginDestination\(request\.nextUrl\.searchParams\.get\("next"\)\)/);
  assert.match(middleware, /loginUrl\(reason,pathname\+request\.nextUrl\.search\)/);
});

test("Pauta TV: 24 h a partir da ativação, sem cron; rollback devolve a meia-noite", () => {
  const sql = read("../../../supabase/migrations/20261211100000_tv_pauta_activation_24h.sql");
  assert.match(sql, /v_until:=now\(\)\+interval '24 hours';/);
  assert.match(sql, /tv_pauta_is_manager\(\)/);
  assert.doesNotMatch(sql, /cron\.|create table|drop /i);
  assert.match(sql, /grant execute on function public\.tv_pauta_set_activation\(boolean\) to authenticated;/);
  const rollback = read("../../../supabase/rollback/20261211100000_tv_pauta_activation_24h.rollback.sql");
  assert.match(rollback, /date_trunc\('day',now\(\) at time zone 'America\/Sao_Paulo'\)\+interval '1 day'/);
  // O rollback restaura exatamente a função publicada em 20261201150000 (mesmo corpo, mesmas permissões).
  const fn = (text: string) => text.slice(text.indexOf("create or replace function public.tv_pauta_set_activation"),
    text.indexOf("grant execute on function public.tv_pauta_set_activation(boolean) to authenticated;"));
  const original = read("../../../supabase/migrations/20261201150000_tv_pauta_activation.sql");
  assert.ok(fn(original).length > 200);
  assert.equal(fn(rollback), fn(original));
  // A migration nova só troca o cálculo do prazo.
  assert.equal(fn(sql).replace("v_until:=now()+interval '24 hours';", "X"),
    fn(original).replace(/v_until:=\(\(date_trunc[\s\S]*?at time zone 'America\/Sao_Paulo'\);/, "X"));
  const control = read("../src/features/pauta-tv/PautaTvControl.tsx");
  assert.match(control, /24 horas depois de ligada/);
  assert.doesNotMatch(control, /meia-noite/);
});
