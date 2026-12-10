"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { createTabLeadership } from "../../lib/browser/tabLeadership";
import { useAuth } from "../../lib/auth/AuthProvider";
import {
  BELL_EXACT_LIMIT, BELL_TOAST_FETCH_MAX, BellSignalState, ChannelHealth, bellTopics, createCoalescer, parseBellSignal,
  resolveBellSignalMode, BELL_PILOT_STORAGE_KEY, BELL_FALLBACK_STORAGE_KEY, BELL_FALLBACK_AFTER_REFUSAL_MS,
  BELL_FALLBACK_AFTER_CONTROL_OFF_MS, BELL_RECOUNT_JITTER_MS, fallbackActive, type ParsedSignal,
} from "../../lib/notifications/bellSignals";

type BellToast = { title: string; message: string; href?: string };
type BellMessage = (
  | { t: "state"; count: number }
  | { t: "toast"; toast: BellToast; at: number }
  | { t: "hello" }
  | { t: "leader-hidden" }
) & { u?: string };

/**
 * Sininho da equipe — otimização de 04/12/2026 (D1/D2), preservando todos os avisos:
 *
 * - Som/vibração com o funcionário em outra aba ou com o sistema fechado vêm do Web Push (`public/sw.js`), que não
 *   depende desta tela nem do Realtime — nada muda ali.
 * - UMA aba por navegador (a líder, via Web Locks) mantém o Realtime e faz as contagens; as outras abas recebem
 *   contador e avisos por BroadcastChannel. A aba que fica visível assume a liderança e atualiza na hora.
 * - Com o Realtime conectado, a consulta periódica só cobre o que não chega por Realtime (convites da agenda); as
 *   contagens completas rodam por evento, ao voltar à aba/foco, ao reconectar e a cada 5 min como rede de segurança.
 *   Desconectado, volta à consulta completa a cada 30 s (comportamento anterior).
 * - Nenhuma aba do sistema visível por mais de 10 min (aba esquecida aberta, noite): o Realtime é desligado — cada
 *   assinatura mantém o Supabase lendo o WAL ~2x/s (93% do tempo do banco medido). Ao voltar: reconecta e recalcula.
 * - Aviso visual que chega com a aba oculta fica guardado e aparece quando o funcionário voltar (antes sumia sem ser
 *   visto após 8 s).
 * - Sem Web Locks/BroadcastChannel (navegador antigo): cada aba trabalha sozinha, como antes.
 *
 * Campainha experimental (04/12/2026, NEXT_PUBLIC_BELL_SIGNAL_MODE=broadcast, ou =pilot só nos navegadores com a opção
 * local `ir:bell-signal-mode=broadcast`; sem a variável = modo acima, que é também o desligamento emergencial): a aba líder entra em 2 canais PRIVADOS do Broadcast do banco (`staff-bell` e
 * `staff-user:<id>`, autorizados por RLS) em vez de `postgres_changes`. Os avisos trazem só ids e transições: o
 * contador muda sem consulta; o texto do aviso visual é lido sob RLS; convites recontam só os da pessoa (agrupados em
 * 1 s); o push da equipe recebido pelo service worker também dispara essa recontagem. Sem consulta de 30 s enquanto
 * os canais estão ativos; contagem completa de segurança a cada 5 min mantida. Canal recusado 3 vezes seguidas →
 * volta à consulta completa de 30 s e tenta de novo no próximo ciclo de segurança ou ao voltar à aba.
 * Identidade: trava e mensagens entre abas são por usuário (outra sessão no mesmo navegador nunca recebe o contador
 * de outra pessoa); trocar de usuário ou sair encerra canais e zera o contador.
 */
export const BELL_FALLBACK_POLL_MS = 30_000;
export const BELL_SAFETY_FULL_REFRESH_MS = 5 * 60_000;
export const BELL_HIDDEN_REALTIME_GRACE_MS = 10 * 60_000;
const BELL_TOAST_MS = 8_000;
const BELL_PENDING_TOAST_MAX_AGE_MS = 10 * 60_000;

function readLocal(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; /* armazenamento bloqueado */ }
}
function currentBellSignalMode(): ReturnType<typeof resolveBellSignalMode> {
  // Recusa/desligamento recente: fica no modo D1/D2 até o prazo (sem martelar entradas em canal).
  if (fallbackActive(readLocal(BELL_FALLBACK_STORAGE_KEY))) return "postgres_changes";
  return resolveBellSignalMode(process.env.NEXT_PUBLIC_BELL_SIGNAL_MODE, readLocal(BELL_PILOT_STORAGE_KEY));
}

export function AdminNotificationBell(): JSX.Element {
  const client = useMemo(() => createSupabaseBrowserClient(), []);
  const { profile } = useAuth();
  const uid = profile?.id ?? null;
  const [count, setCount] = useState(0);
  const [toast, setToast] = useState<BellToast | null>(null);

  useEffect(() => {
    // Sem sessão (ou saindo): nenhum canal, nenhuma consulta, contador zerado.
    if (!uid) { setCount(0); setToast(null); return; }
    const userId: string = uid;
    let cancelled = false;
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("ir-admin-bell-v1") : null;
    const post = (message: BellMessage) => {
      try { bus?.postMessage({ ...message, u: userId }); } catch { /* aba fechando */ }
    };
    const visible = () => document.visibilityState === "visible";

    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    let pendingToast: { toast: BellToast; at: number } | null = null;
    function showToast(next: BellToast, at: number): void {
      if (!visible()) { pendingToast = { toast: next, at }; return; }
      pendingToast = null;
      setToast(next);
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => setToast(null), BELL_TOAST_MS);
    }
    function applyCount(value: number): void {
      if (!cancelled) setCount(value);
    }

    let publishState: (() => void) | null = null;

    /** Trabalho da aba líder (modo atual, D1/D2). Devolve a limpeza (executada ao perder a liderança ou desmontar). */
    function leadPostgresChanges(): () => void {
      let active = true;
      // ALT-AUD-001: o id do usuário é resolvido UMA vez por liderança (nunca getUser() a cada atualização).
      let mineResolved = false;
      let mine: string | undefined;
      const counts = { requests: 0, notifications: 0, own: 0 };
      let channels: RealtimeChannel[] = [];
      const subscribed = new Set<string>();
      let lastFullAt = 0;
      let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

      const total = () => counts.requests + counts.notifications + counts.own;
      publishState = () => { applyCount(total()); post({ t: "state", count: total() }); };

      async function ownPending(): Promise<number> {
        if (!mineResolved) {
          const auth = await client.auth.getUser();
          mine = auth.data.user?.id;
          mineResolved = true;
        }
        // O sino contabiliza apenas convites da sessão, nunca convites de outro colaborador nem registros globais de push.
        if (!mine) return 0;
        const todayParts = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Sao_Paulo", year: "numeric",
          month: "2-digit", day: "2-digit",
        }).formatToParts(new Date());
        const local = Object.fromEntries(todayParts.map((x) => [x.type, x.value]));
        const today = [local.year, local.month, local.day].join("-");
        const invitations = await client.from("agenda_event_invitees")
          .select("event_id").eq("profile_id", mine).eq("status", "pending")
          .order("invited_at", { ascending: false }).limit(50);
        const ids = [...new Set((invitations.data ?? []).map((item) => item.event_id as string))];
        if (ids.length === 0) return 0;
        // Mesma regra da tela Agenda, sem depender de join embutido nem contar reuniões canceladas/antigas.
        const meetings = await client.from("agenda_events")
          .select("id", { count: "exact", head: true })
          .in("id", ids).eq("status", "scheduled")
          .eq("event_kind", "general").gte("event_date", today);
        return meetings.error ? 0 : (meetings.count ?? 0);
      }

      /** "all": as três contagens; "invitations": só convites (não têm Realtime). */
      async function refresh(scope: "all" | "invitations"): Promise<void> {
        if (scope === "all") {
          lastFullAt = Date.now();
          const [requests, notifications, own] = await Promise.all([
            client.from("site_interest_requests").select("id", { count: "exact", head: true }).is("attended_at", null),
            client.from("admin_notifications").select("id", { count: "exact", head: true }).is("read_at", null),
            ownPending(),
          ]);
          if (!active) return;
          counts.requests = requests.count ?? 0;
          counts.notifications = notifications.count ?? 0;
          counts.own = own;
        } else {
          const own = await ownPending();
          if (!active) return;
          counts.own = own;
        }
        publishState?.();
      }

      const realtimeUp = () => channels.length > 0 && subscribed.size === channels.length;
      const onStatus = (name: string) => (status: string) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          const reconnect = subscribed.size === 0 && lastFullAt > 0;
          subscribed.add(name);
          // Reconciliar o que possa ter chegado enquanto desconectado.
          if (reconnect && realtimeUp()) void refresh("all");
        } else {
          subscribed.delete(name);
        }
      };
      function connect(): void {
        if (channels.length) return;
        const siteChannel = client
          .channel("site-interest-notifications")
          .on("postgres_changes", { event: "*", schema: "public", table: "site_interest_requests" }, () => void refresh("all"))
          .subscribe(onStatus("site"));
        const adminChannel = client
          .channel("admin-notifications")
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "admin_notifications" }, (payload) => {
            void refresh("all");
            const row = payload.new as { title?: string; message?: string; href?: string | null };
            if (row.title && row.message) {
              const next = { title: row.title, message: row.message, href: row.href ?? undefined };
              const at = Date.now();
              showToast(next, at);
              post({ t: "toast", toast: next, at });
            }
          })
          .on("postgres_changes", { event: "UPDATE", schema: "public", table: "admin_notifications" }, () => void refresh("all"))
          .subscribe(onStatus("admin"));
        channels = [siteChannel, adminChannel];
      }
      function disconnect(): void {
        const old = channels;
        channels = [];
        subscribed.clear();
        for (const channel of old) void client.removeChannel(channel);
      }

      const timer = window.setInterval(() => {
        if (!visible()) return;
        if (!realtimeUp() || Date.now() - lastFullAt >= BELL_SAFETY_FULL_REFRESH_MS) void refresh("all");
        else void refresh("invitations");
      }, BELL_FALLBACK_POLL_MS);

      function armHiddenTimer(): void {
        if (hiddenTimer) clearTimeout(hiddenTimer);
        hiddenTimer = setTimeout(() => { if (!visible()) disconnect(); }, BELL_HIDDEN_REALTIME_GRACE_MS);
      }
      function onVisibility(): void {
        if (visible()) {
          if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = undefined; }
          connect();
          void refresh("all");
        } else {
          // Outra aba do sistema visível assume; se nenhuma estiver, desliga o Realtime após a carência.
          post({ t: "leader-hidden" });
          armHiddenTimer();
        }
      }
      function onFocus(): void {
        void refresh("all");
      }
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisibility);

      connect();
      void refresh("all");
      if (!visible()) armHiddenTimer();

      return () => {
        active = false;
        publishState = null;
        window.clearInterval(timer);
        if (hiddenTimer) clearTimeout(hiddenTimer);
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisibility);
        disconnect();
      };
    }

    /** Trabalho da aba líder na campainha experimental (Broadcast privado). */
    function leadBroadcast(): () => void {
      let active = true;
      const state = new BellSignalState();
      const health = new ChannelHealth();
      let channels: RealtimeChannel[] = [];
      const subscribed = new Set<string>();
      let lastFullAt = 0;
      let gaveUpAt = 0;
      let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
      let refreshing = false;
      let duringRefresh: ParsedSignal[] = [];

      publishState = () => { applyCount(state.total()); post({ t: "state", count: state.total() }); };

      function today(): string {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
        }).formatToParts(new Date());
        const local = Object.fromEntries(parts.map((x) => [x.type, x.value]));
        return [local.year, local.month, local.day].join("-");
      }
      /** Convites pendentes da própria pessoa para reuniões gerais futuras (mesma regra do modo atual). */
      async function ownPending(): Promise<number | null> {
        const invitations = await client.from("agenda_event_invitees")
          .select("event_id").eq("profile_id", userId).eq("status", "pending")
          .order("invited_at", { ascending: false }).limit(50);
        if (invitations.error) return null;
        const ids = [...new Set((invitations.data ?? []).map((item) => item.event_id as string))];
        if (ids.length === 0) return 0;
        const meetings = await client.from("agenda_events")
          .select("id", { count: "exact", head: true })
          .in("id", ids).eq("status", "scheduled")
          .eq("event_kind", "general").gte("event_date", today());
        return meetings.error ? null : (meetings.count ?? 0);
      }

      async function refreshAll(): Promise<void> {
        // Foco e visibilidade disparam juntos: uma recontagem em andamento basta (a próxima fica agendada).
        if (refreshing) { recount.schedule(); return; }
        lastFullAt = Date.now();
        refreshing = true;
        duringRefresh = [];
        try {
          // Ids (até 500) junto com a contagem: torna repetições e corridas com avisos inofensivas.
          const [notifications, requests, own] = await Promise.all([
            client.from("admin_notifications").select("id", { count: "exact" }).is("read_at", null).limit(BELL_EXACT_LIMIT),
            client.from("site_interest_requests").select("id", { count: "exact" }).is("attended_at", null).limit(BELL_EXACT_LIMIT),
            ownPending(),
          ]);
          if (!active) return;
          if (!notifications.error) state.notifications.reset(notifications.count ?? 0, (notifications.data ?? []).map((r) => r.id as string));
          if (!requests.error) state.requests.reset(requests.count ?? 0, (requests.data ?? []).map((r) => r.id as string));
          if (own !== null) state.own = own;
          // Avisos que chegaram durante a consulta: reaplicados (operações idempotentes sobre os conjuntos).
          for (const signal of duringRefresh) state.apply(signal, { replay: true });
        } finally {
          refreshing = false;
          duringRefresh = [];
        }
        publishState?.();
      }
      async function refreshInvitations(): Promise<void> {
        const own = await ownPending();
        if (!active || own === null) return;
        state.own = own;
        publishState?.();
      }
      const invites = createCoalescer(() => { if (active) void refreshInvitations(); });
      // Avisos novos próximos (ex.: vários em 300 ms) viram UMA leitura do texto.
      let toastIds: string[] = [];
      const toasts = createCoalescer(() => { const ids = toastIds; toastIds = []; if (active && ids.length) void toastFor(ids); }, 300);
      const recount = createCoalescer(() => { if (active) void refreshAll(); }, 1_000, BELL_RECOUNT_JITTER_MS);

      async function toastFor(ids: string[]): Promise<void> {
        if (ids.length > BELL_TOAST_FETCH_MAX) {
          const next = { title: "Novos avisos", message: `${ids.length} novos avisos administrativos.`, href: "/sistema/notificacoes" };
          const at = Date.now();
          showToast(next, at);
          post({ t: "toast", toast: next, at });
          return;
        }
        // Conteúdo lido sob RLS: permissão revogada durante a conexão não recebe o texto.
        const { data } = await client.from("admin_notifications").select("id,title,message,href").in("id", ids);
        if (!active) return;
        for (const row of data ?? []) {
          if (!row.title || !row.message) continue;
          const next = { title: row.title as string, message: row.message as string, href: (row.href as string | null) ?? undefined };
          const at = Date.now();
          showToast(next, at);
          post({ t: "toast", toast: next, at });
        }
      }

      function onSignal(event: string, payload: unknown): void {
        if (!active) return;
        const signal = parseBellSignal(event, payload);
        const result = state.apply(signal);
        if (result.duplicate) return;
        if (result.disable) { fallbackToLegacy(BELL_FALLBACK_AFTER_CONTROL_OFF_MS); return; }
        if (refreshing && signal.type === "delta") duringRefresh.push(signal);
        if (result.recount) recount.schedule();
        if (result.invites) invites.schedule();
        if (result.changed) publishState?.();
        if (result.newNotificationIds.length) { toastIds.push(...result.newNotificationIds); toasts.schedule(); }
      }

      const realtimeUp = () => channels.length > 0 && subscribed.size === channels.length;
      const onStatus = (name: string) => (status: string) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          health.ok();
          const reconnect = subscribed.size === 0 && lastFullAt > 0;
          subscribed.add(name);
          // Entrega é "no máximo uma vez": ao (re)conectar, reconciliar o que possa ter sido perdido.
          if (reconnect && realtimeUp()) recount.schedule();
          return;
        }
        subscribed.delete(name);
        if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT") && health.fail()) {
          // Canal recusado 3 vezes (desligamento emergencial, sem permissão, migration ausente, limite do Realtime):
          // não insistir; volta ao modo D1/D2 por 30 min.
          gaveUpAt = Date.now();
          disconnect();
          fallbackToLegacy(BELL_FALLBACK_AFTER_REFUSAL_MS);
        }
      }
      async function connect(): Promise<void> {
        if (channels.length || (gaveUpAt && Date.now() - gaveUpAt < BELL_SAFETY_FULL_REFRESH_MS)) return;
        gaveUpAt = 0;
        health.reset();
        // Canal privado exige o JWT atual no Realtime (renovado depois automaticamente pelo SDK).
        try { await client.realtime.setAuth(); } catch { /* segue: a entrada falha e cai na consulta */ }
        if (!active || channels.length) return;
        const topics = bellTopics(userId);
        const listen = (topic: string, name: string) => client
          .channel(topic, { config: { private: true } })
          .on("broadcast", { event: "*" }, (message: { event: string; payload: unknown }) => onSignal(message.event, message.payload))
          .subscribe(onStatus(name));
        channels = [listen(topics.shared, "shared"), listen(topics.personal, "personal")];
      }
      function disconnect(): void {
        const old = channels;
        channels = [];
        subscribed.clear();
        for (const channel of old) void client.removeChannel(channel);
      }

      // Push da equipe recebido pelo service worker (convites/agenda): segundo caminho, sem conexão própria.
      const onServiceWorkerMessage = (event: MessageEvent) => {
        const data = event.data as { type?: string } | null;
        if (data?.type === "ir-push") invites.schedule();
      };
      const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
      sw?.addEventListener("message", onServiceWorkerMessage);

      const timer = window.setInterval(() => {
        if (!visible()) return;
        if (!realtimeUp()) { void connect(); void refreshAll(); }
        else if (Date.now() - lastFullAt >= BELL_SAFETY_FULL_REFRESH_MS) void refreshAll();
        // Canais ativos: nenhuma consulta periódica além da contagem de segurança (convites chegam por aviso).
      }, BELL_FALLBACK_POLL_MS);

      function armHiddenTimer(): void {
        if (hiddenTimer) clearTimeout(hiddenTimer);
        hiddenTimer = setTimeout(() => { if (!visible()) disconnect(); }, BELL_HIDDEN_REALTIME_GRACE_MS);
      }
      function onVisibility(): void {
        if (visible()) {
          if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = undefined; }
          gaveUpAt = 0;
          void connect();
          void refreshAll();
        } else {
          post({ t: "leader-hidden" });
          armHiddenTimer();
        }
      }
      function onFocus(): void {
        void refreshAll();
      }
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisibility);

      void connect();
      void refreshAll();
      if (!visible()) armHiddenTimer();

      return () => {
        active = false;
        publishState = null;
        invites.cancel();
        recount.cancel();
        toasts.cancel();
        window.clearInterval(timer);
        if (hiddenTimer) clearTimeout(hiddenTimer);
        sw?.removeEventListener("message", onServiceWorkerMessage);
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisibility);
        disconnect();
      };
    }

    // O modo é decidido a cada início de liderança (uma aba que assume depois respeita um desligamento recente).
    const lead = () => (currentBellSignalMode() === "broadcast" ? leadBroadcast() : leadPostgresChanges());
    let leadership = createTabLeadership(`ir-admin-bell-leader:${userId}`, lead);
    let fallbackPending = false;
    /** Volta este navegador ao modo D1/D2 por `forMs` e reinicia a liderança (outras abas leem o mesmo prazo). */
    function fallbackToLegacy(forMs: number): void {
      try { window.localStorage.setItem(BELL_FALLBACK_STORAGE_KEY, String(Date.now() + forMs)); } catch { /* bloqueado */ }
      if (fallbackPending || cancelled) return;
      fallbackPending = true;
      // Fora da pilha do callback do canal: solta a liderança atual e pede de novo (já no modo D1/D2).
      setTimeout(() => {
        fallbackPending = false;
        if (cancelled) return;
        leadership.dispose();
        leadership = createTabLeadership(`ir-admin-bell-leader:${userId}`, lead);
        if (visible()) leadership.claim();
      }, 0);
    }

    if (bus) {
      bus.onmessage = (event: MessageEvent<BellMessage>) => {
        const message = event.data;
        if (!message || typeof message !== "object") return;
        // Mensagens de outra sessão/usuário no mesmo navegador são ignoradas.
        if (message.u !== userId) return;
        if (message.t === "state" && typeof message.count === "number") applyCount(message.count);
        else if (message.t === "toast" && message.toast) showToast(message.toast, message.at);
        else if (message.t === "hello") publishState?.();
        else if (message.t === "leader-hidden" && visible()) leadership.claim();
      };
      // Aba nova recebe o contador atual do líder sem consultar o banco.
      post({ t: "hello" });
    }

    function onTabVisible(): void {
      if (!visible()) return;
      // A aba em uso passa a ser a líder (atualiza na hora); aviso guardado aparece agora.
      leadership.claim();
      if (pendingToast && Date.now() - pendingToast.at <= BELL_PENDING_TOAST_MAX_AGE_MS) showToast(pendingToast.toast, pendingToast.at);
      else pendingToast = null;
    }
    document.addEventListener("visibilitychange", onTabVisible);
    if (visible()) leadership.claim();

    return () => {
      cancelled = true;
      // Troca de usuário/saída: o contador e o aviso da sessão anterior não ficam na tela.
      setCount(0);
      setToast(null);
      document.removeEventListener("visibilitychange", onTabVisible);
      if (toastTimer) clearTimeout(toastTimer);
      leadership.dispose();
      bus?.close();
    };
  }, [client, uid]);

  return (
    <>
      <Link
        href="/sistema/notificacoes"
        aria-label={count > 0 ? `${count} notificação(ões) pendente(s)` : "Notificações"}
        title="Notificações"
        style={{
          position: "relative",
          display: "inline-flex",
          width: 36,
          height: 36,
          alignItems: "center",
          justifyContent: "center",
          border: "1px solid var(--line)",
          borderRadius: "50%",
          color: "var(--ink)",
          textDecoration: "none",
          background: "var(--surface, #fff)",
        }}
      >
        <span aria-hidden="true" style={{ fontSize: 17 }}>🔔</span>
        {count > 0 ? (
          <span
            style={{
              position: "absolute",
              top: -5,
              right: -5,
              minWidth: 19,
              height: 19,
              padding: "0 5px",
              borderRadius: 999,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              background: "#c93030",
              color: "#fff",
              fontSize: 10,
              fontWeight: 900,
              border: "2px solid #fff",
            }}
          >
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </Link>

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            right: 18,
            top: 72,
            zIndex: 1000,
            width: "min(380px, calc(100vw - 36px))",
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: 14,
            background: "var(--surface, #fff)",
            boxShadow: "0 14px 36px rgba(0,0,0,.18)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <div>
              <strong>{toast.title}</strong>
              <p style={{ margin: "5px 0 0", fontSize: 13 }}>{toast.message}</p>
              {toast.href ? (
                <Link
                  href={toast.href}
                  onClick={() => setToast(null)}
                  style={{ display: "inline-block", marginTop: 8, fontSize: 12, fontWeight: 800 }}
                >
                  Abrir
                </Link>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Fechar notificação"
              onClick={() => setToast(null)}
              style={{ alignSelf: "flex-start", border: 0, background: "transparent", cursor: "pointer", fontSize: 16 }}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
