"use client";

import { useEffect, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { INSTAGRAM_WATCH, type InstagramLiveState } from "../../lib/social/instagramProgressText";

export interface InstagramWatchResult extends InstagramLiveState {
  id: string;
  last_error: string | null;
  external_url: string | null;
}

/**
 * Acompanha UM pedido do Instagram em andamento (03/12/2026). Lê só a linha do pedido, direto do banco com a sessão do
 * usuário (RLS editorial; nenhuma chamada à Vercel), a cada 3 s, no máximo ~5 min e somente enquanto o pedido está na
 * fila/processando e a tela está aberta — não é consulta permanente. Ao concluir, avisa uma única vez via `onDone`.
 */
export function useInstagramShareWatch(
  publicationId: string | null,
  onDone: (row: InstagramWatchResult) => void,
): { live: InstagramWatchResult | null; expired: boolean } {
  const [live, setLive] = useState<InstagramWatchResult | null>(null);
  const [expired, setExpired] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    setLive(null);
    setExpired(false);
    if (!publicationId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let checks = 0;
    const client = createSupabaseBrowserClient();
    const tick = async () => {
      if (stopped) return;
      checks += 1;
      const { data } = await client
        .from("social_publications")
        .select("id,status,progress,last_error,external_url")
        .eq("id", publicationId)
        .maybeSingle();
      if (stopped) return;
      const row = (data ?? null) as InstagramWatchResult | null;
      if (row) setLive(row);
      if (row && row.status !== "scheduled" && row.status !== "processing") { stopped = true; done.current(row); return; }
      if (checks >= INSTAGRAM_WATCH.maxChecks) { stopped = true; setExpired(true); return; }
      timer = setTimeout(() => void tick(), INSTAGRAM_WATCH.intervalMs);
    };
    timer = setTimeout(() => void tick(), 1500);
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [publicationId]);

  return { live, expired };
}
