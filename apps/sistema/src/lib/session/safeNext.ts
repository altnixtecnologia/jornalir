/**
 * "Continuar de onde parou" (06/12/2026): o endereço de retorno após o login é SEMPRE um caminho interno do painel.
 *
 * - Só caminhos relativos começando por /sistema, /agenda ou /tv/pauta (com a consulta da URL: filtros, página,
 *   pesquisa). Nada de esquema, domínio, `//`, barra invertida ou caracteres de controle: impede redirecionamento
 *   externo (open redirect).
 * - O retorno não concede acesso: o middleware valida de novo sessão, conta e permissão do módulo na chegada.
 * - O caminho não carrega dados da tela; nada é reenviado (formulários e operações nunca são repetidos).
 */
export const SAFE_NEXT_MAX_LENGTH = 512;
const ALLOWED_PREFIXES = ["/sistema", "/agenda", "/tv/pauta"] as const;

export function safeInternalNext(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > SAFE_NEXT_MAX_LENGTH) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  let parsed: URL;
  try {
    parsed = new URL(value, "https://ir.invalid");
  } catch {
    return null;
  }
  if (parsed.origin !== "https://ir.invalid") return null;
  const path = parsed.pathname;
  const allowed = ALLOWED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
  if (!allowed) return null;
  return path + parsed.search;
}

/** Destino após o login: o retorno seguro ou o painel. */
export function afterLoginDestination(raw: string | null | undefined): string {
  return safeInternalNext(raw) ?? "/sistema";
}

/** URL da tela de login com motivo e retorno (quando o retorno for seguro). */
export function loginUrl(reason: string, next: string | null | undefined): string {
  const params = new URLSearchParams({ erro: reason });
  const safe = safeInternalNext(next);
  if (safe && safe !== "/sistema") params.set("next", safe);
  return "/login?" + params.toString();
}
