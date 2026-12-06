"use client";

import { useEffect, type ReactNode } from "react";
import { useAuth } from "../../lib/auth/AuthProvider";
import { IdleSessionGuard } from "../session/IdleSessionGuard";
import { loginUrl } from "../../lib/session/safeNext";
import { sessionEndingReason } from "../../lib/session/sessionTermination";

/**
 * Camada de UX do lado do cliente (Fase 20) — NÃO é a proteção real.
 * `/sistema/*` já está protegido de verdade pelo middleware
 * (`src/middleware.ts`, server-side, valida a sessão a cada requisição
 * antes de qualquer conteúdo ser enviado). Este componente só evita um
 * flash de conteúdo enquanto o React hidrata e reage a mudanças de sessão
 * que acontecem depois da carga inicial (ex.: logout, expiração).
 *
 * 06/12/2026: monta o encerramento por inatividade (15 min, compartilhado entre abas) e devolve o caminho atual no
 * `next` do login, para continuar de onde parou. Se a sessão está sendo encerrada por esta aplicação (inatividade ou
 * "Sair"), quem navega é o encerramento, com o motivo correto.
 */
export function AuthGate({ children }: { children: ReactNode }): JSX.Element | null {
  const { status } = useAuth();
  useEffect(() => {
    if (sessionEndingReason()) return;
    const here = window.location.pathname + window.location.search;
    if (status === "unauthenticated") {
      window.location.replace(loginUrl("sessao", here));
    } else if (status === "inactive") {
      window.location.replace("/login?erro=inativo");
    } else if(status==="unconfirmed"){
      window.location.replace("/login?erro=pendente");
    }
  }, [status]);

  if (status !== "authenticated") return null;
  return <><IdleSessionGuard />{children}</>;
}
