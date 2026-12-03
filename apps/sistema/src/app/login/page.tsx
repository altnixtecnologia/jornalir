"use client";

import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useAuth } from "../../lib/auth/AuthProvider";
import { staffAuthRedirectUrl } from "../../lib/auth/staffAuthRedirect";
import { PasswordInput } from "../../components/PasswordInput";

/**
 * Entrada do painel interno — tela de acesso, não uma landing page.
 * Supabase Auth real: e-mail + senha, sessão de verdade em cookies
 * (`@supabase/ssr`, Fase 20) — o middleware é quem de fato decide se
 * `/sistema/*` pode ser acessado; esta tela só oferece o formulário.
 */
export default function LoginPage(): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm(): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status } = useAuth();
  const client = useMemo(() => createSupabaseBrowserClient(), []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resetRequested, setResetRequested] = useState(false);
  const [pending, setPending] = useState(false);

  const afterLogin = searchParams.get("next")==="/tv/pauta" ? "/tv/pauta" : "/sistema";

  useEffect(() => {
    if (status === "authenticated") router.replace(afterLogin);
  }, [status, router, afterLogin]);

  useEffect(() => {
    const errorCode = searchParams.get("erro");
    if (errorCode === "inativo") {
      setError("Seu acesso ao painel não está autorizado ou foi desativado. Consulte a administração.");
    } else if(errorCode==="pendente"){
      setError("Seu e-mail ainda não foi confirmado. Abra o convite enviado ou solicite novo acesso à administração.");
    } else if (errorCode === "sessao") {
      setError("Sua sessão expirou. Entre novamente para continuar.");
    } else if (errorCode === "link-invalido") {
      setError("Não foi possível validar o link de acesso. Abra novamente o link mais recente do e-mail ou solicite outro em “Esqueci minha senha”.");
    }
  }, [searchParams]);

  async function handleForgotPassword(): Promise<void> {
    if (!email.trim() || !email.includes("@")) {
      setError("Informe seu e-mail no campo acima para recuperar a senha.");
      return;
    }
    setError(null);
    setResetRequested(false);
    setPending(true);
    let redirectTo: string;
    try {
      redirectTo = staffAuthRedirectUrl({
        configuredBaseUrl: process.env.NEXT_PUBLIC_SISTEMA_URL,
        production: process.env.NODE_ENV === "production",
        recovery: true,
      });
    } catch {
      setPending(false);
      setError("Não foi possível solicitar a redefinição. Tente novamente.");
      return;
    }
    const { error: resetError } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    setPending(false);
    if (resetError) {
      setError("Não foi possível solicitar a redefinição. Tente novamente.");
      return;
    }
    setResetRequested(true);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!email.trim() || !password.trim()) {
      setError("Informe usuário/e-mail e senha para continuar.");
      return;
    }
    setError(null);
    setResetRequested(false);
    setPending(true);
    const { error: signInError } = await client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setPending(false);
    if (signInError) {
      setError(signInError.code==="email_not_confirmed"
       ? "Confirme o e-mail pelo convite recebido antes de entrar."
       : "E-mail ou senha inválidos.");
      return;
    }
    router.push(afterLogin);
    router.refresh();
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <img src="/brand/logo-ir.png" alt="Informativo Regional" className="login-logo" />
        <p className="login-title">Acesso ao painel</p>
        <p className="login-subtitle">Área restrita da equipe do Informativo Regional.</p>

        <form onSubmit={handleSubmit}>
          <div className="login-field">
            <label htmlFor="login-email">Usuário ou e-mail</label>
            <input
              id="login-email"
              type="text"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nome@informativoregional.com.br"
            />
          </div>
          <div className="login-field">
            <label htmlFor="login-password">Senha</label>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
              placeholder="••••••••"
            />
          </div>

          {error ? (
            <p className="login-error" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="login-submit" disabled={pending}>
            {pending ? "Entrando…" : "Entrar"}
          </button>
        </form>

        {resetRequested ? (
          <p role="status" className="login-subtitle">Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha.</p>
        ) : null}
        <button type="button" className="login-forgot" onClick={() => void handleForgotPassword()} disabled={pending}>
          Esqueci minha senha
        </button>
      </div>
    </div>
  );
}
