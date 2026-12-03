/** Lógica pura de `/auth/confirm` (Fase 20 — correção de ativação),
 * separada do Route Handler só para poder testar sem subir Next.js/Supabase.
 *
 * O destino nunca vem de parâmetro de URL fornecido por quem gerou o link
 * — só do `type` que o próprio Supabase valida ao emitir o token. Isso
 * elimina qualquer superfície de redirecionamento aberto nesta rota.
 */
export type AuthConfirmType = "invite" | "recovery";

const SUCCESS_DESTINATION: Record<AuthConfirmType, string> = {
  invite: "/definir-senha",
  recovery: "/definir-senha?recovery=1",
};

const ERROR_DESTINATION: Record<AuthConfirmType, string> = {
  invite: "/definir-senha?erro=link-expirado",
  recovery: "/definir-senha?recovery=1&erro=link-expirado",
};

export const INVALID_LINK_DESTINATION = "/login?erro=link-invalido";

/** Token hash do Supabase: recusa valores curtos, enormes ou não seguros
 * para interpolação em HTML/rotas, sem registrar o token em logs. */
export function isValidAuthTokenHash(value: string | null): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9._~-]{32,1024}$/.test(value);
}

export function parseAuthConfirmType(value: string | null): AuthConfirmType | null {
  return value === "invite" || value === "recovery" ? value : null;
}

export function authConfirmSuccessDestination(type: AuthConfirmType): string {
  return SUCCESS_DESTINATION[type];
}

export function authConfirmErrorDestination(type: AuthConfirmType): string {
  return ERROR_DESTINATION[type];
}

/**
 * Proteção do POST de `/auth/confirm` contra CSRF (02/12/2026).
 *
 * A tela de confirmação usa `Referrer-Policy: no-referrer` (o token nunca vaza pelo Referer). Com essa política, os
 * navegadores enviam `Origin: null` no POST legítimo do próprio formulário (comprovado em Chromium, Firefox e WebKit,
 * todos com `Sec-Fetch-Site: same-origin`). A regra antiga recusava `Origin: null` e devolvia toda recuperação/convite
 * ao login sem chamar o verifyOtp. Agora a prova principal é um token aleatório gravado num cookie HttpOnly,
 * SameSite=Strict e restrito a `/auth/confirm`, repetido num campo oculto (double submit): um site de terceiros não lê
 * nem envia esse cookie. Origem diferente explícita e `Sec-Fetch-Site` diferente de same-origin continuam recusados.
 */
export const AUTH_CONFIRM_NONCE_COOKIE = "ir_auth_confirm";
export const AUTH_CONFIRM_NONCE_MAX_AGE = 3600; // mesma validade padrão do link do Supabase

export function isValidAuthConfirmNonce(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type AuthConfirmPostDecision =
  | "verify" // pode chamar verifyOtp
  | "reconfirm" // pedido do próprio site, mas sem o cookie (expirou/foi limpo): mostrar a confirmação de novo
  | "reject"; // origem estranha: link inválido, sem tocar no token

export function decideAuthConfirmPost(input: {
  origin: string | null;
  secFetchSite: string | null;
  ownOrigin: string;
  cookieNonce: string | null | undefined;
  formNonce: string | null | undefined;
}): AuthConfirmPostDecision {
  const { origin, secFetchSite, ownOrigin } = input;
  // Origem explícita de outro site: sempre recusada. "null" é o valor opaco enviado sob no-referrer.
  if (origin !== null && origin !== "null" && origin !== ownOrigin) return "reject";
  // Fetch Metadata (não é afetado pela política de referenciador): só o próprio site pode confirmar.
  if (secFetchSite !== null && secFetchSite !== "same-origin") return "reject";
  // Navegador sem Fetch Metadata e com Origin opaco não prova a origem por si só; o token decide.
  const nonceOk = isValidAuthConfirmNonce(input.cookieNonce) && isValidAuthConfirmNonce(input.formNonce)
    && constantTimeEqual(input.cookieNonce, input.formNonce);
  if (nonceOk) return "verify";
  return "reconfirm";
}
