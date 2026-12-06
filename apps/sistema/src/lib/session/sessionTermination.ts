"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { SESSION_CHANNEL_NAME, type SessionEndReason, type SessionMessage } from "./idlePolicy";
import { loginUrl } from "./safeNext";
import { SESSION_ENDING_EVENT } from "./sessionDrafts";

/**
 * Encerramento da sessão do IR Controle no navegador (06/12/2026) — usado pela inatividade e pelo botão "Sair".
 *
 * Ordem (pedido do proprietário):
 *   1-3. marca a aba como encerrando (nenhuma consulta/assinatura nova pode começar), dispara o evento síncrono
 *        `SESSION_ENDING_EVENT` (o editor de matérias guarda o rascunho e solta a proteção de saída) e fecha TODAS as
 *        assinaturas Realtime (o cliente do navegador é único por aba);
 *   4.   `signOut({ scope: "local" })`: revoga no Supabase Auth os refresh tokens SÓ desta sessão e apaga os cookies.
 *        Outras sessões do mesmo usuário (outro computador, celular, portal) continuam válidas. O access token JWT
 *        já emitido não pode ser revogado e vale até expirar; por isso o middleware usa `getUser()`, que recusa a
 *        sessão encerrada já na próxima navegação;
 *   5.   avisa as outras abas e faz navegação COMPLETA para o login (descarta o JavaScript da aba: nenhuma resposta
 *        assíncrona antiga, temporizador ou requisição pendente consegue reativar consultas depois disso).
 *
 * O cadastro do dispositivo de notificação e as preferências NÃO são tocados.
 */
let ending: SessionEndReason | null = null;
let channel: BroadcastChannel | null = null;

export function sessionEndingReason(): SessionEndReason | null {
  return ending;
}

function bus(): BroadcastChannel | null {
  if (channel) return channel;
  try {
    channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(SESSION_CHANNEL_NAME) : null;
  } catch {
    channel = null;
  }
  return channel;
}

export function postSessionMessage(message: SessionMessage): void {
  try { bus()?.postMessage(message); } catch { /* aba fechando */ }
}

function currentPath(): string {
  return typeof window === "undefined" ? "/sistema" : window.location.pathname + window.location.search;
}

function destination(reason: SessionEndReason, path: string): string {
  // Saída manual recomeça do painel; inatividade volta para onde estava.
  return reason === "saida" ? "/login" : loginUrl("inatividade", path);
}

/** Avisa a própria aba (síncrono): formulários guardam rascunho e liberam a navegação antes do signOut. */
function announceEnding(reason: SessionEndReason): void {
  try { window.dispatchEvent(new CustomEvent(SESSION_ENDING_EVENT, { detail: { reason } })); } catch { /* sem ouvintes */ }
}

function stopRealtime(client: SupabaseClient): void {
  try { void client.removeAllChannels(); } catch { /* sem canais */ }
}

/** Encerra a sessão a partir DESTA aba. */
export async function endBrowserSession(client: SupabaseClient, reason: SessionEndReason, userId: string): Promise<void> {
  if (ending) return;
  ending = reason;
  const path = currentPath();
  announceEnding(reason);
  postSessionMessage({ t: "ending", reason, u: userId });
  stopRealtime(client);
  try {
    await client.auth.signOut({ scope: "local" });
  } catch {
    /* rede: o SDK apaga a sessão local mesmo quando o servidor não responde */
  }
  postSessionMessage({ t: "ended", reason, u: userId });
  window.location.replace(destination(reason, path));
}

/** Outra aba encerrou: para tudo aqui e vai ao login depois que os cookies forem apagados (ou após 5 s). */
export function followSessionEnd(client: SupabaseClient, reason: SessionEndReason): { ended(): void } {
  const path = currentPath();
  let done = false;
  if (!ending) {
    ending = reason;
    announceEnding(reason);
  }
  stopRealtime(client);
  const go = async (signOutHere: boolean) => {
    if (done) return;
    done = true;
    if (signOutHere) {
      try { await client.auth.signOut({ scope: "local" }); } catch { /* idem */ }
    }
    window.location.replace(destination(reason, path));
  };
  const fallback = window.setTimeout(() => void go(true), 5_000);
  return {
    ended() {
      window.clearTimeout(fallback);
      void go(false);
    },
  };
}

/** Somente para testes. */
export function __resetSessionTerminationForTests(): void {
  ending = null;
  channel = null;
}
