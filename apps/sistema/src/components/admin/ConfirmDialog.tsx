"use client";

import { useEffect, useRef, type JSX, type ReactNode } from "react";

/**
 * Modal de confirmação reutilizável — `<dialog>` nativo (mesmo elemento já
 * usado em `AdminShell.tsx` pro menu mobile, não um componente novo do
 * zero): `showModal()`/`close()` dão foco preso no modal, Escape fecha
 * (evento `cancel` nativo) e foco volta ao elemento de origem de graça,
 * sem reimplementar nada disso à mão. Nunca `window.confirm()`.
 *
 * Aplicado nesta tarefa somente em Aniversariantes — o mesmo componente
 * poderá ser reutilizado por Cadastros/Anexos/Assinaturas/etc. depois,
 * sem alterá-los agora.
 */
/** Intervalo após abrir em que um clique no fundo não cancela (duplo clique/toque no botão de origem). */
export const BACKDROP_CLICK_GUARD_MS = 350;

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Ação em andamento: botões travados e Escape/fundo não fecham (evita duplo envio). Opcional; padrão falso. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  const openedAtRef = useRef(0);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      openedAtRef.current = performance.now();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ir-modal ir-modal--confirm"
      aria-labelledby="ir-confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onClick={(event) => {
        // Clique no fundo = cancelar. Ignorado logo após abrir: o 2º clique de um duplo clique (ou toque repetido) no
        // botão que abriu a confirmação cai no fundo e a fechava sozinho, como se o usuário escolhesse "cancelar".
        if (!busy && event.target === ref.current && performance.now() - openedAtRef.current > BACKDROP_CLICK_GUARD_MS) onCancel();
      }}
    >
      <h2 id="ir-confirm-title">{title}</h2>
      <div className="ir-confirm-body">{description}</div>
      <div className="ir-confirm-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button type="button" className={destructive ? "form-action-danger" : "form-action-primary"} onClick={onConfirm} disabled={busy} aria-busy={busy || undefined} autoFocus>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
