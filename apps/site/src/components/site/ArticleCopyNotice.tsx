"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { COPY_NOTICE_STORAGE_KEY, isInsideCopyScope, shouldShowCopyNotice } from "../../lib/public/copyNotice";

function readAck(): number | null {
  try {
    const raw = localStorage.getItem(COPY_NOTICE_STORAGE_KEY);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Ao copiar um trecho da matéria, mostra um aviso: a cópia é autorizada desde que citada a fonte e os créditos das fotos.
 * A cópia NÃO é bloqueada nem alterada: o texto vai normalmente para a área de transferência; o leitor só confirma com OK.
 * Depois do OK não volta a aparecer por 6 horas neste navegador.
 */
export function ArticleCopyNotice(): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const okRef = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onCopy = () => {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || !selection.toString().trim()) return;
      if (!isInsideCopyScope(selection.anchorNode) && !isInsideCopyScope(selection.focusNode)) return;
      if (!shouldShowCopyNotice(readAck(), Date.now())) return;
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    };
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  }, []);

  const confirm = useCallback(() => {
    try { localStorage.setItem(COPY_NOTICE_STORAGE_KEY, String(Date.now())); } catch { /* modo privado: pergunta de novo, sem erro */ }
    setOpen(false);
    returnFocus.current?.focus?.();
  }, []);

  useEffect(() => {
    if (!open) return;
    okRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter") { event.preventDefault(); confirm(); }
      if (event.key === "Tab") { event.preventDefault(); okRef.current?.focus(); } // único controle: o foco fica no OK
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [open, confirm]);

  if (!open) return null;
  return (
    <div className="copy-notice-backdrop" role="dialog" aria-modal="true" aria-labelledby="copy-notice-title" aria-describedby="copy-notice-text">
      <div className="copy-notice-card">
        <div className="copy-notice-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
          </svg>
        </div>
        <h2 id="copy-notice-title">Cópia autorizada, com crédito</h2>
        <p id="copy-notice-text">
          O conteúdo do <strong>Informativo Regional</strong> pode ser copiado e reproduzido desde que seja citada a <strong>fonte</strong> e sejam mantidos os <strong>créditos das fotografias</strong>.
        </p>
        <p className="copy-notice-hint">Seu texto já foi copiado. Obrigado por respeitar o trabalho da nossa equipe.</p>
        <button ref={okRef} type="button" className="copy-notice-ok" onClick={confirm}>Ok, entendi</button>
      </div>
    </div>
  );
}
