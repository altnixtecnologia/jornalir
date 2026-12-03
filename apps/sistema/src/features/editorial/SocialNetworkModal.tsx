"use client";

import { useEffect, useRef, type JSX, type ReactNode } from "react";
import { BACKDROP_CLICK_GUARD_MS } from "../../components/admin/ConfirmDialog";

/** Ícones das redes (desenho próprio, simples; sem arquivos externos). */
export function SocialNetworkIcon({ network, size = 18 }: { network: "facebook" | "instagram"; size?: number }): JSX.Element {
  if (network === "facebook") {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="social-net-icon social-net-icon--facebook">
        <rect width="24" height="24" rx="5" fill="#1877f2" />
        <path d="M15.8 12.6l.4-3h-2.9V7.8c0-.8.3-1.5 1.6-1.5h1.4V3.7c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.2H8v3h2.4V21h2.9v-8.4h2.5z" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="social-net-icon social-net-icon--instagram">
      <defs>
        <linearGradient id="ir-ig-gradient" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#f9a73e" /><stop offset=".45" stopColor="#e1306c" /><stop offset="1" stopColor="#7b3fbf" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#ir-ig-gradient)" />
      <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="16.1" cy="7.9" r="1" fill="#fff" />
    </svg>
  );
}

/**
 * Modal de uma rede social na seção "Redes sociais" (03/12/2026). Mesmo padrão `<dialog>` nativo do ConfirmDialog
 * (foco preso, Escape fecha, foco volta ao botão de origem). O conteúdo fica montado sempre (estado da legenda/edição
 * preservado ao fechar e reabrir); nada é consultado ou processado ao abrir.
 */
export function SocialNetworkModal({ open, onClose, network, title, children }: {
  open: boolean;
  onClose: () => void;
  network: "facebook" | "instagram";
  title: string;
  children: ReactNode;
}): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const openedAt = useRef(0);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) { dialog.showModal(); openedAt.current = performance.now(); }
    if (!open && dialog.open) dialog.close();
  }, [open]);
  const titleId = `social-modal-title-${network}`;
  return (
    <dialog
      ref={ref}
      className="ir-modal ir-modal--form social-modal"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === ref.current && performance.now() - openedAt.current > BACKDROP_CLICK_GUARD_MS) onClose(); }}
    >
      <div className="social-modal-head">
        <h2 id={titleId}><SocialNetworkIcon network={network} size={22} /> {title}</h2>
        <button type="button" className="social-modal-close" onClick={onClose} aria-label="Fechar">×</button>
      </div>
      <div className="social-modal-body">{children}</div>
    </dialog>
  );
}
