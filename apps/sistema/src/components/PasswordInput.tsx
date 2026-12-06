"use client";

import { useState } from "react";

function EyeIcon({ open }: { open: boolean }): JSX.Element {
  return open ? (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.6 5.6A10.4 10.4 0 0112 5.5c5 0 9 4 10.5 6.5a12.5 12.5 0 01-2.9 3.4M6.4 6.4A13 13 0 001.5 12c1.1 1.9 3 4.3 5.9 5.7a10.4 10.4 0 004.6 1.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M1.5 12C3 9.5 7 5.5 12 5.5S21 9.5 22.5 12C21 14.5 17 18.5 12 18.5S3 14.5 1.5 12z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/**
 * Campo de senha com botão mostrar/ocultar — componente ÚNICO para login, definir/redefinir senha e Meu perfil
 * (02/12/2026). O rótulo fica fora (o chamador usa `<label htmlFor={id}>`); o botão é irmão do input, nunca dentro de um
 * label. `type="button"` não envia o formulário; `onMouseDown` com preventDefault mantém o foco e o cursor no campo
 * (não atrapalha o preenchimento automático); Tab/Enter/Espaço continuam funcionando. O estado de visibilidade é local
 * e só muda pelo botão; o valor é controlado pelo chamador e nunca é apagado ao alternar.
 *
 * A centralização vertical do botão NÃO usa `transform` (ver `.login-password-toggle` em globals.css): a regra global
 * `button:not(:disabled):active { transform: translateY(1px) }` substituía o `translateY(-50%)` no instante do clique,
 * o botão descia 19 px, saía de baixo do cursor e o clique se perdia — só a parte de baixo do botão respondia.
 */
export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  placeholder,
  name,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  placeholder?: string;
  /** Nome do campo no formulário (ajuda os gerenciadores de senha do navegador a reconhecer o login). */
  name?: string;
}): JSX.Element {
  const [show, setShow] = useState(false);
  return (
    <div className="login-password-wrap">
      <input
        id={id}
        name={name}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
      <button
        type="button"
        className="login-password-toggle"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setShow((current) => !current)}
        aria-label={show ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={show}
        aria-controls={id}
      >
        <EyeIcon open={show} />
      </button>
    </div>
  );
}
