"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import { cancelSocialShare, retrySocialShare } from "../../app/sistema/editorial/materias/socialActions";
import { SOCIAL_DISPLAY_LABELS, socialDisplayState, socialStateDetail } from "../../lib/social/socialPublicationState";
import type { SocialPublicationRow } from "../../lib/social/socialTypes";

/**
 * Indicação discreta do compartilhamento no Facebook na listagem (dentro da célula de Notificação — sem coluna nova).
 * Só aparece quando há pedido ou quando a matéria está publicada ("Não compartilhada"). Ações rápidas num painel pequeno;
 * escrever o texto e programar ficam no editor (aba Publicação → Redes sociais).
 */
export function SocialShareBadge({ article, row, editHref }: {
  article: { id: string; title: string; status: string; publishedAt?: string };
  row?: SocialPublicationRow;
  editHref: string;
}): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const router = useRouter();
  const panelId = useId();
  const articleState = { status: article.status, publishedAt: article.publishedAt };
  const state = socialDisplayState(row, articleState);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") setOpen(false); };
    // Painel fixo na tela (a tabela tem rolagem própria e cortaria um painel absoluto): fecha ao rolar ou redimensionar.
    const onScroll = (): void => setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) { setPanelPos(null); return; }
    const anchor = rootRef.current?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!anchor || !panel) return;
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const left = Math.min(Math.max(anchor.right - panel.width, 8), Math.max(8, width - 8 - panel.width));
    // Abaixo do ícone; se não couber (últimas linhas, barra inferior do celular), acima.
    const below = anchor.bottom + 6;
    const top = below + panel.height > height - 72 && anchor.top - 6 - panel.height > 8 ? anchor.top - 6 - panel.height : below;
    setPanelPos({ top: Math.round(top), left: Math.round(left) });
  }, [open]);

  if (!row && article.status !== "published") return null;

  const label = row?.status === "uncertain" ? "Falha · situação incerta" : SOCIAL_DISPLAY_LABELS[state];
  const detail = socialStateDetail(row, state, articleState);
  const shareHref = `${editHref}${editHref.includes("?") ? "&" : "?"}aba=publicacao#redes-sociais`;

  function run(action: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>): void {
    startTransition(async () => {
      const result = await action();
      if (result.ok) { notify.success(result.message); setOpen(false); router.refresh(); }
      else notify.error("Compartilhamento não realizado", result.error);
    });
  }

  async function cancel(): Promise<void> {
    if (!row) return;
    const ok = await confirmDialog({ title: "Cancelar o compartilhamento programado?", description: article.title, confirmLabel: "Cancelar agendamento", cancelLabel: "Manter", destructive: true });
    if (ok) run(() => cancelSocialShare(row.id, article.id));
  }

  return (
    <span className="social-badge-root" ref={rootRef}>
      <button
        type="button"
        className={`social-badge social-badge--${state}`}
        aria-label={`Facebook: ${label}`}
        title={`Facebook: ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen((value) => !value); }}
      >
        f
      </button>
      {open ? (
        <div ref={panelRef} id={panelId} role="dialog" aria-label="Compartilhamento no Facebook" className="social-badge-panel"
          style={panelPos ? { top: panelPos.top, left: panelPos.left } : { visibility: "hidden" }}
          onClick={(event) => event.stopPropagation()}>
          <p className="social-badge-title">Facebook · <span className={`social-badge-state social-badge-state--${state}`}>{label}</span></p>
          <p className="social-badge-detail">{detail}</p>
          <div className="social-badge-actions">
            {state === "shared" && row?.external_url ? (
              <a href={row.external_url} target="_blank" rel="noopener noreferrer">Abrir publicação no Facebook ↗</a>
            ) : null}
            {state === "not_shared" ? <Link href={shareHref}>Compartilhar…</Link> : null}
            {row?.status === "failed" ? (
              <button type="button" disabled={pending} onClick={() => run(() => retrySocialShare(row.id, article.id))}>Tentar novamente</button>
            ) : null}
            {row?.status === "scheduled" && state === "scheduled" ? (
              <button type="button" disabled={pending} onClick={() => void cancel()}>Cancelar agendamento</button>
            ) : null}
            {/* Situação incerta exige conferência da Página: só pelo editor, com confirmação explícita. */}
            <Link href={shareHref}>{row?.status === "uncertain" ? "Conferir e decidir…" : "Consultar detalhes"}</Link>
          </div>
        </div>
      ) : null}
    </span>
  );
}
