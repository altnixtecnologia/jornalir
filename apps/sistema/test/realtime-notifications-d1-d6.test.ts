import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTabLeadership } from "../src/lib/browser/tabLeadership";

/** Otimização do Realtime/notificações (04/12/2026, D1/D2/D3/D6), preservando avisos, som (push), contador e PWA. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };

/** Simulação do Web Locks API: um nome, fila, `signal` cancela pedido na fila, `steal` toma a trava e rejeita o dono. */
class FakeLocks {
  holder: { token: object; reject: (e: unknown) => void } | null = null;
  queue: Array<{ cb: () => unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void }> = [];
  request(_name: string, options: { steal?: boolean; signal?: AbortSignal }, cb: () => unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const entry = { cb, resolve, reject };
      options.signal?.addEventListener("abort", () => {
        const i = this.queue.indexOf(entry);
        if (i >= 0) { this.queue.splice(i, 1); reject(new Error("AbortError")); }
      });
      if (options.steal) {
        const old = this.holder; this.holder = null;
        old?.reject(new Error("AbortError"));
        this.grant(entry);
      } else if (!this.holder) this.grant(entry);
      else this.queue.push(entry);
    });
  }
  private grant(entry: { cb: () => unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void }): void {
    const token = {};
    this.holder = { token, reject: entry.reject };
    void Promise.resolve().then(entry.cb).then((v) => {
      if (this.holder?.token !== token) return; // roubada: já liberada
      this.holder = null; entry.resolve(v);
      const next = this.queue.shift(); if (next) this.grant(next);
    });
  }
}

test("liderança entre abas: uma líder, a visível toma a frente, a que perdeu volta para a fila e assume ao fechar", async () => {
  const locks = new FakeLocks();
  const log: string[] = [];
  const tab = (name: string) => createTabLeadership("bell", () => { log.push(name + "+"); return () => log.push(name + "-"); }, locks);
  const a = tab("A"); await flush();
  const b = tab("B"); await flush();
  assert.deepEqual(log, ["A+"], "só uma aba trabalha");
  assert.ok(a.isLeader() && !b.isLeader());
  b.claim(); await flush();
  // steal concede na hora e o dono anterior encerra logo em seguida (sobreposição de milissegundos, como no navegador)
  assert.deepEqual([...log].sort(), ["A+", "A-", "B+"].sort(), "a aba que ficou visível assume e a anterior encerra (Realtime solto)");
  assert.ok(b.isLeader() && !a.isLeader());
  b.dispose(); await flush();
  assert.deepEqual(log.slice(3), ["B-", "A+"], "fechar a líder devolve a liderança para a fila");
  a.claim(); await flush();
  assert.equal(log.length, 5, "claim da própria líder não reinicia nada");
  a.dispose(); await flush();
  assert.deepEqual(log.slice(-1), ["A-"]);
});

test("liderança: navegador sem Web Locks mantém o comportamento anterior (toda aba trabalha)", () => {
  const log: string[] = [];
  const t = createTabLeadership("bell", () => { log.push("+"); return () => log.push("-"); }, undefined);
  assert.ok(t.isLeader()); t.claim(); t.dispose();
  assert.deepEqual(log, ["+", "-"]);
});

test("sininho: Realtime só na aba líder, estado compartilhado, consultas redundantes cortadas, aba esquecida desliga", () => {
  const bell = read("../src/components/admin/AdminNotificationBell.tsx");
  // Campainha (04/12): trava por usuário (outra sessão no mesmo navegador não divide a liderança).
  assert.match(bell, /createTabLeadership\(`ir-admin-bell-leader:\$\{userId\}`, lead\)/);
  assert.match(bell, /new BroadcastChannel\("ir-admin-bell-v1"\)/);
  // contador e avisos chegam às outras abas sem consulta; aba nova pede o estado ao líder
  assert.match(bell, /post\(\{ t: "state", count: total\(\) \}\)/);
  assert.match(bell, /post\(\{ t: "toast", toast: next, at \}\)/);
  assert.match(bell, /post\(\{ t: "hello" \}\)/);
  // aba visível assume e atualiza na hora; líder oculta avisa para outra aba visível assumir
  assert.match(bell, /leadership\.claim\(\)/);
  assert.match(bell, /post\(\{ t: "leader-hidden" \}\)/);
  // com Realtime conectado, o ciclo de 30 s só consulta convites (sem Realtime); completo a cada 5 min ou desconectado
  assert.match(bell, /if \(!realtimeUp\(\) \|\| Date\.now\(\) - lastFullAt >= BELL_SAFETY_FULL_REFRESH_MS\) void refresh\("all"\);\n\s+else void refresh\("invitations"\);/);
  assert.match(bell, /BELL_FALLBACK_POLL_MS = 30_000/);
  // eventos, foco, volta à aba e reconexão continuam recalculando tudo
  assert.match(bell, /table: "site_interest_requests" \}, \(\) => void refresh\("all"\)/);
  assert.match(bell, /event: "INSERT", schema: "public", table: "admin_notifications"/);
  assert.match(bell, /event: "UPDATE", schema: "public", table: "admin_notifications" \}, \(\) => void refresh\("all"\)/);
  assert.match(bell, /if \(reconnect && realtimeUp\(\)\) void refresh\("all"\)/);
  // só desliga sem nenhuma aba visível por 10 min; reconecta ao voltar
  assert.match(bell, /BELL_HIDDEN_REALTIME_GRACE_MS = 10 \* 60_000/);
  assert.match(bell, /setTimeout\(\(\) => \{ if \(!visible\(\)\) disconnect\(\); \}, BELL_HIDDEN_REALTIME_GRACE_MS\)/);
  assert.match(bell, /connect\(\);\n\s+void refresh\("all"\);/);
  // aviso que chega com a aba oculta não se perde
  assert.match(bell, /if \(!visible\(\)\) \{ pendingToast = \{ toast: next, at \}; return; \}/);
});

test("som e vibração com o funcionário em outra aba continuam no push (service worker), sem depender do Realtime", () => {
  const sw = read("../public/sw.js");
  assert.match(sw, /self\.addEventListener\("push"/);
  assert.match(sw, /showNotification\(title/);
  assert.match(sw, /vibrate: silent \? undefined/);
  assert.match(sw, /notificationclick/);
});

test("Agenda: assinatura solta após 10 min oculta e reconciliada ao voltar; sem 'offline' na pausa", () => {
  const agenda = read("../src/features/agenda/AgendaWorkspace.tsx");
  assert.match(agenda, /const AGENDA_HIDDEN_REALTIME_GRACE_MS = 10 \* 60_000;/);
  assert.match(agenda, /pausedHidden = true;\n\s+disconnect\(\);/);
  assert.match(agenda, /if \(pausedHidden\) \{ pausedHidden = false; connect\(\); \}/);
  assert.match(agenda, /if \(subscribedOnce\) scheduleRefresh\(\);/);
  assert.match(agenda, /if \(pausedHidden\) return;\n\s+if \(status === "CHANNEL_ERROR"/);
});

test("TV dispositivo: 15 s, 1/min em segundo plano (nunca congela), consulta ao voltar; encerramento e expiração mantidos", () => {
  const board = read("../src/features/pauta-tv/PautaTvBoard.tsx");
  assert.match(board, /const TV_DEVICE_POLL_MS=15_000;/);
  assert.match(board, /const TV_DEVICE_HIDDEN_POLL_MS=60_000;/);
  assert.match(board, /document\.visibilityState==="hidden"&&Date\.now\(\)-lastFetchAt<TV_DEVICE_HIDDEN_POLL_MS\)return;/);
  assert.match(board, /document\.addEventListener\("visibilitychange",onVisible\)/);
  assert.match(board, /"inactive" in next/);
  assert.match(board, /msUntilExpiry\(activeUntil\)/);
});

test("feed público: polling pausado com a aba oculta, busca ao voltar se vencido; preflight em cache sem afrouxar CORS", () => {
  const ctx = read("../../site/src/components/site/public/notifications/NotificationCenterContext.tsx");
  assert.match(ctx, /if \(document\.visibilityState !== "hidden"\) poll\(\);/);
  assert.match(ctx, /document\.visibilityState === "visible" && Date\.now\(\) - lastFetchAt >= POLL_MS\) poll\(\)/);
  assert.match(ctx, /const POLL_MS = 120_000;/);
  const cors = read("../src/lib/publicApi/cors.ts");
  assert.match(cors, /"Access-Control-Max-Age": "600"/);
  assert.match(cors, /allowedOrigins\(\)\.has\(origin\)/);
  assert.doesNotMatch(cors, /Access-Control-Allow-Origin": "\*"/);
});
