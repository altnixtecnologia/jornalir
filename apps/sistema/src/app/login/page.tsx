"use client";

import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useAuth } from "../../lib/auth/AuthProvider";
import { staffAuthRedirectUrl } from "../../lib/auth/staffAuthRedirect";
import { PasswordInput } from "../../components/PasswordInput";
import { getInitials } from "../../lib/auth/accountDisplay";
import { staffNameLabel } from "../../lib/auth/userIdentity";
import {
  browserStore,
  forgetAccount,
  listRememberedAccounts,
  normalizeEmail,
  rememberAccount,
  type RememberedAccount,
} from "../../lib/auth/rememberedAccounts";
import { afterLoginDestination } from "../../lib/session/safeNext";
import { browserSessionStore, purgeForeignDrafts } from "../../lib/session/sessionDrafts";

/**
 * Entrada do painel interno — tela de acesso, não uma landing page.
 * Supabase Auth real: e-mail + senha, sessão de verdade em cookies
 * (`@supabase/ssr`, Fase 20) — o middleware é quem de fato decide se
 * `/sistema/*` pode ser acessado; esta tela só oferece o formulário.
 *
 * 06/12/2026 — login inteligente:
 * - Contas usadas neste computador (só e-mail e nome, `rememberedAccounts.ts`): a última aparece pronta; com mais de
 *   uma, o usuário escolhe. "Usar outra conta" e "Esquecer conta neste computador" sempre disponíveis.
 * - A senha NUNCA é guardada pelo IR Controle. O formulário é um formulário real com `autocomplete="username"` e
 *   `"current-password"`, para que Chrome, Edge e Firefox ofereçam salvar e preencher — se o usuário quiser.
 * - Após o login, volta ao endereço de onde a sessão terminou (`next`, só caminho interno — `safeNext.ts`).
 */
export default function LoginPage(): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

const ERROR_MESSAGES: Record<string, string> = {
  inativo: "Seu acesso ao painel não está autorizado ou foi desativado. Consulte a administração.",
  pendente: "Seu e-mail ainda não foi confirmado. Abra o convite enviado ou solicite novo acesso à administração.",
  sessao: "Sua sessão expirou. Entre novamente para continuar.",
  inatividade: "Sua sessão foi encerrada após 15 minutos sem atividade. Entre novamente para continuar de onde parou.",
  "link-invalido": "Não foi possível validar o link de acesso. Abra novamente o link mais recente do e-mail ou solicite outro em “Esqueci minha senha”.",
};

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
  // Contas lembradas: lidas só no navegador, depois da montagem (sem divergência de hidratação).
  const [accounts, setAccounts] = useState<RememberedAccount[]>([]);
  const [selected, setSelected] = useState<RememberedAccount | null>(null);
  const [remember, setRemember] = useState(true);

  const afterLogin = afterLoginDestination(searchParams.get("next"));

  useEffect(() => {
    const list = listRememberedAccounts(browserStore());
    setAccounts(list);
    // Uma única conta lembrada: já aparece pronta, pedindo só a senha.
    if (list.length === 1) {
      setSelected(list[0]);
      setEmail(list[0].email);
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") router.replace(afterLogin);
  }, [status, router, afterLogin]);

  useEffect(() => {
    const errorCode = searchParams.get("erro");
    if (errorCode && ERROR_MESSAGES[errorCode]) setError(ERROR_MESSAGES[errorCode]);
  }, [searchParams]);

  const [useOther, setUseOther] = useState(false);
  const choosing = accounts.length > 1 && !selected && !useOther;

  function chooseAccount(account: RememberedAccount): void {
    setSelected(account);
    setUseOther(false);
    setEmail(account.email);
    setPassword("");
    setRemember(true);
  }

  function chooseOther(): void {
    setSelected(null);
    setUseOther(true);
    setEmail("");
    setPassword("");
  }

  function backToAccounts(): void {
    setUseOther(false);
    setPassword("");
    if (accounts.length === 1) chooseAccount(accounts[0]);
    else { setSelected(null); setEmail(""); }
  }

  function forget(account: RememberedAccount): void {
    const next = forgetAccount(browserStore(), account.email);
    setAccounts(next);
    const forgotSelected = selected?.email === account.email;
    // Sobrou uma conta e nenhuma outra escolhida: ela já aparece pronta (como na abertura da tela).
    if (next.length === 1 && (forgotSelected || !selected)) chooseAccount(next[0]);
    else if (forgotSelected) {
      setPassword("");
      setSelected(null);
      setEmail("");
      setUseOther(next.length === 0);
    }
  }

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
    const { data, error: signInError } = await client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setPending(false);
      setError(signInError.code==="email_not_confirmed"
       ? "Confirme o e-mail pelo convite recebido antes de entrar."
       : "E-mail ou senha inválidos.");
      return;
    }
    // Rascunhos de recuperação de OUTRA conta nesta aba são apagados já na entrada (nunca chegam ao editor).
    if (data.user) purgeForeignDrafts(browserSessionStore(), data.user.id, Date.now());
    const store = browserStore();
    const signedEmail = normalizeEmail(data.user?.email ?? email);
    if (remember && data.user) {
      // Só o nome de exibição do próprio perfil (RLS); nenhuma permissão ou dado do painel é guardado.
      const { data: profile } = await client.from("profiles").select("name").eq("id", data.user.id).maybeSingle();
      rememberAccount(store, { email: signedEmail, name: staffNameLabel((profile?.name as string | null) ?? null, signedEmail) }, Date.now());
    } else {
      forgetAccount(store, signedEmail);
    }
    // Navegação completa: o gerenciador de senhas reconhece o envio e a aba começa limpa, sem estado de outro usuário.
    window.location.assign(afterLogin);
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <img src="/brand/logo-ir.png" alt="Informativo Regional" className="login-logo" />
        <p className="login-title">Acesso ao painel</p>
        <p className="login-subtitle">Área restrita da equipe do Informativo Regional.</p>

        {error ? (
          <p className="login-error" role="alert">
            {error}
          </p>
        ) : null}

        {choosing ? (
          <div className="login-accounts" role="group" aria-label="Contas usadas neste computador">
            <p className="login-accounts-title">Escolha uma conta</p>
            <ul>
              {accounts.map((account, index) => (
                <li key={account.email} className="login-account-row">
                  <button type="button" className="login-account" onClick={() => chooseAccount(account)}>
                    <span className="login-avatar" aria-hidden="true">{getInitials(account.name || account.email)}</span>
                    <span className="login-account-text">
                      <strong>{account.name || account.email}</strong>
                      <span>{account.email}{index === 0 ? " · última utilizada" : ""}</span>
                    </span>
                  </button>
                  <button type="button" className="login-account-forget" onClick={() => forget(account)}
                    aria-label={`Esquecer a conta ${account.email} neste computador`} title="Esquecer conta neste computador">×</button>
                </li>
              ))}
            </ul>
            <button type="button" className="login-forgot" onClick={chooseOther}>Usar outra conta</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} method="post" action="/login" autoComplete="on">
            {selected ? (
              <div className="login-selected">
                <span className="login-avatar" aria-hidden="true">{getInitials(selected.name || selected.email)}</span>
                <span className="login-account-text">
                  <strong>{selected.name || selected.email}</strong>
                  <span>{selected.email}</span>
                </span>
                {/* Campo de usuário presente (somente leitura) para o navegador associar a senha salva a esta conta. */}
                <input className="login-visually-hidden" type="email" name="username" autoComplete="username"
                  value={selected.email} readOnly tabIndex={-1} aria-hidden="true" />
              </div>
            ) : (
              <div className="login-field">
                <label htmlFor="login-email">Usuário ou e-mail</label>
                <input
                  id="login-email"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nome@informativoregional.com.br"
                />
              </div>
            )}
            <div className="login-field">
              <label htmlFor="login-password">Senha</label>
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                name="password"
                value={password}
                onChange={setPassword}
                placeholder="••••••••"
              />
            </div>

            <label className="login-remember">
              <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
              Lembrar minha conta neste computador
            </label>

            <button type="submit" className="login-submit" disabled={pending}>
              {pending ? "Entrando…" : "Entrar"}
            </button>

            <p className="login-hint">
              O IR Controle não guarda sua senha. Se quiser, o navegador pode salvá-la e preenchê-la para você.
            </p>

            <div className="login-links">
              {selected && accounts.length > 1 ? (
                <button type="button" className="login-forgot" onClick={backToAccounts}>Trocar de conta</button>
              ) : null}
              {selected ? (
                <button type="button" className="login-forgot" onClick={chooseOther}>Usar outra conta</button>
              ) : null}
              {selected ? (
                <button type="button" className="login-forgot" onClick={() => forget(selected)}>
                  Esquecer conta neste computador
                </button>
              ) : null}
              {!selected && accounts.length > 0 ? (
                <button type="button" className="login-forgot" onClick={backToAccounts}>Voltar às contas salvas</button>
              ) : null}
            </div>
          </form>
        )}

        {resetRequested ? (
          <p role="status" className="login-subtitle">Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha.</p>
        ) : null}
        {!choosing ? (
          <button type="button" className="login-forgot" onClick={() => void handleForgotPassword()} disabled={pending}>
            Esqueci minha senha
          </button>
        ) : null}
      </div>
    </div>
  );
}
