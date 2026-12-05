"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { createTabLeadership } from "../../lib/browser/tabLeadership";

type BellToast = { title: string; message: string; href?: string };
type BellMessage =
  | { t: "state"; count: number }
  | { t: "toast"; toast: BellToast; at: number }
  | { t: "hello" }
  | { t: "leader-hidden" };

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
 */
export const BELL_FALLBACK_POLL_MS = 30_000;
export const BELL_SAFETY_FULL_REFRESH_MS = 5 * 60_000;
export const BELL_HIDDEN_REALTIME_GRACE_MS = 10 * 60_000;
const BELL_TOAST_MS = 8_000;
const BELL_PENDING_TOAST_MAX_AGE_MS = 10 * 60_000;

export function AdminNotificationBell(): JSX.Element {
  const client = useMemo(() => createSupabaseBrowserClient(), []);
  const [count, setCount] = useState(0);
  const [toast, setToast] = useState<BellToast | null>(null);

  useEffect(() => {
    let cancelled = false;
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("ir-admin-bell-v1") : null;
    const post = (message: BellMessage) => {
      try { bus?.postMessage(message); } catch { /* aba fechando */ }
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

    /** Trabalho da aba líder. Devolve a limpeza (executada ao perder a liderança ou desmontar). */
    function lead(): () => void {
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

    const leadership = createTabLeadership("ir-admin-bell-leader", lead);

    if (bus) {
      bus.onmessage = (event: MessageEvent<BellMessage>) => {
        const message = event.data;
        if (!message || typeof message !== "object") return;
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
      document.removeEventListener("visibilitychange", onTabVisible);
      if (toastTimer) clearTimeout(toastTimer);
      leadership.dispose();
      bus?.close();
    };
  }, [client]);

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
