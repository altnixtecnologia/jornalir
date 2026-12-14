// Mensagens ao operador para erros de banco/PostgREST (13/12/2026).
// O operador nunca vê texto técnico em inglês (ex.: "Could not find the function ... in the schema cache"): ele recebe uma
// frase em português; o diagnóstico (código, tabela/função) vai para o log do servidor, sem dados de clientes.

export type DatabaseErrorLike = { code?: string | null; message?: string | null; details?: string | null; hint?: string | null };

/** Recurso (função/tabela/coluna) ausente no banco ou no cache do PostgREST: migration pendente ou cache desatualizado. */
const MISSING_RESOURCE = new Set(["PGRST202", "PGRST204", "PGRST205", "42883", "42P01", "42703", "PGRST200", "PGRST201"]);
const AUTH_EXPIRED = new Set(["PGRST301", "PGRST302", "PGRST303"]);
/** Códigos que o próprio banco levanta de propósito com texto em português (RAISE EXCEPTION das migrations do Jornal IR). */
const OWN_MESSAGE = new Set(["22023", "55000", "55P03", "P0001", "P0002"]);

export function isMissingResourceError(error: DatabaseErrorLike | null | undefined): boolean {
  return Boolean(error?.code && MISSING_RESOURCE.has(error.code));
}

/** Parece texto escrito em português (acentos ou palavras comuns) e não uma mensagem técnica em inglês. */
function looksPortuguese(text: string): boolean {
  return /[áàâãéêíóôõúç]/i.test(text) || /(^|[^a-z])(não|para|este|esta|informe|cadastro|link|já|inválid[ao]s?|obrigatóri[ao]s?|permissão)([^a-z]|$)/i.test(text);
}

/** Registra o diagnóstico sem dados pessoais: só código, contexto e a primeira linha da mensagem técnica (limitada). */
export function logDatabaseError(context: string, error: DatabaseErrorLike | null | undefined): void {
  if (!error) return;
  const first = String(error.message ?? "").split("\n")[0].slice(0, 200);
  console.error(`[db-error] ${context} code=${error.code ?? "?"} msg=${first}`);
}

export interface DatabaseErrorOptions {
  /** Nome do contexto para o log (ex.: "pre-cadastro.salvar"). */
  context: string;
  /** Texto genérico quando não há mensagem melhor. */
  fallback: string;
  /** Nome da funcionalidade para a frase de migration/cache pendente (ex.: "Pré-cadastro"). */
  feature?: string;
}

/** Converte qualquer erro de banco/PostgREST em frase em português para o operador. */
export function databaseErrorMessage(error: DatabaseErrorLike | null | undefined, options: DatabaseErrorOptions): string {
  if (!error) return options.fallback;
  logDatabaseError(options.context, error);
  const code = error.code ?? "";
  const feature = options.feature ?? "Este recurso";
  if (MISSING_RESOURCE.has(code)) {
    return `${feature} ainda não está disponível neste ambiente: a atualização do banco de dados está pendente ou ainda não foi reconhecida. Nada foi alterado; avise a equipe técnica.`;
  }
  if (AUTH_EXPIRED.has(code)) return "Sua sessão expirou. Entre novamente e repita a ação.";
  if (code === "42501") return "Seu usuário não tem permissão para esta ação.";
  if (code === "23505") return "Já existe um registro com estes dados. Confira antes de repetir.";
  if (code === "23503") return "Este registro depende de outro que não foi encontrado. Atualize a página e tente de novo.";
  if (code === "23514" || code === "23502") return "Algum dado informado não é aceito. Confira os campos e tente de novo.";
  if (code === "57014" || code === "40001" || code === "40P01") return "O sistema está ocupado agora. Aguarde alguns instantes e tente de novo.";
  if (OWN_MESSAGE.has(code) && error.message && looksPortuguese(error.message)) return error.message;
  return options.fallback;
}
