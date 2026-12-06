"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../lib/auth/AuthProvider";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import {
  ACTIVITY_STORAGE_KEY,
  ACTIVITY_WRITE_THROTTLE_MS,
  SESSION_CHANNEL_NAME,
  formatRemaining,
  idleDecision,
  isSessionMessage,
  latestActivity,
  parseStoredActivity,
  serializeStoredActivity,
} from "../../lib/session/idlePolicy";
import { endBrowserSession, followSessionEnd, postSessionMessage, sessionEndingReason } from "../../lib/session/sessionTermination";

/** Eventos de interação humana. Nenhum evento gerado por código (Realtime, consultas, push, token) chama `mark`. */
const HUMAN_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

/**
 * Encerramento por inatividade (15 min), compartilhado entre as abas do navegador. Montado só com sessão de equipe
 * autenticada (painel, Agenda e visualização web da Pauta TV). A TV pareada (cookie de dispositivo) não tem sessão
 * de equipe e não é afetada.
 *
 * Custo: 1 temporizador por aba (recalculado só nas mudanças de fase), 1 gravação no `localStorage` a cada 15 s no
 * máximo durante o uso, nenhuma requisição ao servidor. O contador de segundos só existe durante o aviso final.
 */
export function IdleSessionGuard(): JSX.Element | null {
  const { status, profile } = useAuth();
  const client = useMemo(() => createSupabaseBrowserClient(), []);
  const [remaining, setRemaining] = useState<number | null>(null);
  const continueRef = useRef<() => void>(() => undefined);
  const userId = status === "authenticated" ? profile?.id ?? null : null;

  useEffect(() => {
    if (!userId) return;
    const uid = userId;
    let disposed = false;
    let store: Storage | null = null;
    try { store = window.localStorage; } catch { store = null; }

    let local = Date.now();
    let lastWrite = 0;
    let trailing: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    let warningShown = false;
    let follower: { ended(): void } | null = null;

    const readStored = () => {
      try { return parseStoredActivity(store?.getItem(ACTIVITY_STORAGE_KEY), uid); } catch { return null; }
    };
    const write = (at: number) => {
      if (trailing) { clearTimeout(trailing); trailing = undefined; }
      lastWrite = Date.now();
      try { store?.setItem(ACTIVITY_STORAGE_KEY, serializeStoredActivity(uid, at)); } catch { /* bloqueado */ }
    };
    const flush = () => { if (trailing) write(local); };

    const stopWarning = () => {
      if (ticker) { clearInterval(ticker); ticker = undefined; }
      if (warningShown) { warningShown = false; setRemaining(null); }
    };
    const startWarning = (ms: number) => {
      setRemaining(ms);
      if (warningShown) return;
      warningShown = true;
      ticker = setInterval(() => {
        const left = idleDecision(Date.now(), latestActivity(local, readStored())).remainingMs;
        setRemaining(left);
      }, 1_000);
    };

    function check(): void {
      if (disposed || sessionEndingReason()) return;
      const now = Date.now();
      local = latestActivity(local, readStored());
      const decision = idleDecision(now, local);
      if (timer) { clearTimeout(timer); timer = undefined; }
      if (decision.phase === "expired") {
        stopWarning();
        void endBrowserSession(client, "inatividade", uid);
        return;
      }
      if (decision.phase === "warning") startWarning(decision.remainingMs);
      else stopWarning();
      timer = setTimeout(check, decision.nextCheckInMs + 50);
    }

    function mark(force = false): void {
      if (disposed || sessionEndingReason()) return;
      const now = Date.now();
      local = now;
      if (warningShown) { force = true; stopWarning(); check(); }
      if (force || now - lastWrite >= ACTIVITY_WRITE_THROTTLE_MS) write(now);
      else if (!trailing) trailing = setTimeout(() => write(local), lastWrite + ACTIVITY_WRITE_THROTTLE_MS - now);
    }
    const onHuman = () => mark(false);
    continueRef.current = () => {
      mark(true);
      postSessionMessage({ t: "continue", u: uid, at: Date.now() });
      check();
    };

    // Primeiro valor: a atividade compartilhada ou, se mais recente, o próprio login desta sessão (evita que um
    // registro antigo do mesmo usuário encerre um login recém-feito por convite, link ou redefinição de senha).
    void client.auth.getSession().then(({ data }) => {
      if (disposed) return;
      const signedIn = Date.parse(data.session?.user.last_sign_in_at ?? "");
      const stored = readStored();
      if (stored === null) {
        // Sem registro deste usuário (primeira carga após a publicação, outro usuário antes): começa agora.
        local = Date.now();
        write(local);
      } else {
        // Uma interação já feita nesta carga (lastWrite > 0) prevalece; senão vale o registro compartilhado.
        const base = Math.max(stored, Number.isFinite(signedIn) ? signedIn : 0);
        local = lastWrite > 0 ? Math.max(local, base) : base;
      }
      check();
    });

    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(SESSION_CHANNEL_NAME) : null;
    if (channel) {
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const message = event.data;
        if (!isSessionMessage(message) || message.u !== uid || disposed) return;
        if (message.t === "continue") {
          local = Math.max(local, message.at);
          check();
        } else if (message.t === "ending") {
          stopWarning();
          if (timer) { clearTimeout(timer); timer = undefined; }
          follower ??= followSessionEnd(client, message.reason);
        } else {
          (follower ??= followSessionEnd(client, message.reason)).ended();
        }
      };
    }
    const onStorage = (event: StorageEvent) => { if (event.key === ACTIVITY_STORAGE_KEY) check(); };
    // Retorno de suspensão, desbloqueio do celular, app em primeiro plano: valida pelo relógio, na hora.
    const onResume = () => { if (document.visibilityState === "visible") check(); };

    for (const name of HUMAN_EVENTS) window.addEventListener(name, onHuman, { passive: true, capture: true });
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onResume);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onResume);

    return () => {
      disposed = true;
      flush();
      if (timer) clearTimeout(timer);
      if (trailing) clearTimeout(trailing);
      if (ticker) clearInterval(ticker);
      for (const name of HUMAN_EVENTS) window.removeEventListener(name, onHuman, { capture: true });
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onResume);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onResume);
      channel?.close();
    };
  }, [userId, client]);

  if (remaining === null) return null;
  return (
    <div className="idle-session-warning" role="alertdialog" aria-live="assertive" aria-labelledby="idle-session-text">
      <p id="idle-session-text">
        Por inatividade, sua sessão será encerrada em <strong>{formatRemaining(remaining)}</strong>.
      </p>
      <button type="button" onClick={() => continueRef.current()}>Continuar conectado</button>
    </div>
  );
}
