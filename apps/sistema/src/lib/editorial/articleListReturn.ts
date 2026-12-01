/**
 * Contexto de retorno da matéria para a listagem (01/12/2026).
 *
 * A listagem de matérias já guarda página, tamanho da página, pesquisa, filtros e ordenação na URL. A matéria recebe
 * esses parâmetros no próprio link (`?lista=`) e volta exatamente para eles — sem depender de `router.back()`, que
 * falha em acessos diretos, notificações e favoritos. Nada é gravado no banco.
 *
 * Segurança: o endereço recebido é sempre reconstruído como `/sistema/editorial/materias?<parâmetros>`; nunca aceita
 * outro caminho, outro host, protocolo, `//` ou fragmento. Qualquer valor inválido cai na listagem padrão.
 */

export const ARTICLE_LIST_PATH = "/sistema/editorial/materias";
/** Parâmetro do editor que carrega a consulta da listagem de origem. */
export const ARTICLE_LIST_RETURN_PARAM = "lista";
/** Guarda (por aba do navegador) o contexto de cada matéria, para sobreviver aos redirecionamentos após salvar. */
export const ARTICLE_LIST_RETURN_STORAGE_PREFIX = "ir:materias:lista:";
/** Matéria a ser trazida para a vista ao voltar para a listagem. */
export const ARTICLE_LIST_FOCUS_STORAGE_KEY = "ir:materias:foco";

const MAX_QUERY_LENGTH = 1500;
const MAX_PARAMS = 30;
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const MAX_VALUE_LENGTH = 300;

/**
 * Normaliza a consulta da listagem (com ou sem "?", ou um caminho da própria listagem) para `?a=1&b=2`.
 * Devolve "" quando não há nada válido. Só parâmetros com nome simples e valores curtos, sem caracteres de controle.
 */
export function sanitizeArticleListQuery(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  let value = raw.trim();
  if (!value || value.length > MAX_QUERY_LENGTH) return "";
  if (value.startsWith("/")) {
    // Somente o próprio caminho da listagem (nunca "//host" nem outro caminho interno).
    const [path, ...rest] = value.split("?");
    if (path.replace(/\/+$/, "") !== ARTICLE_LIST_PATH || value.includes("#")) return "";
    value = rest.join("?");
  } else if (value.startsWith("?")) {
    value = value.slice(1);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.includes("#")) {
    return "";
  }
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(value);
  } catch {
    return "";
  }
  const clean = new URLSearchParams();
  let count = 0;
  for (const [key, val] of params) {
    if (!PARAM_NAME.test(key) || key === ARTICLE_LIST_RETURN_PARAM) continue;
    // eslint-disable-next-line no-control-regex
    if (val.length > MAX_VALUE_LENGTH || /[\u0000-\u001f\u007f]/.test(val)) continue;
    clean.append(key, val);
    if (++count >= MAX_PARAMS) break;
  }
  const query = clean.toString();
  return query ? `?${query}` : "";
}

/** Destino seguro de retorno: sempre a listagem de matérias, com a consulta saneada (ou a listagem padrão). */
export function articleListHref(rawQuery: string | null | undefined): string {
  return ARTICLE_LIST_PATH + sanitizeArticleListQuery(rawQuery);
}

/** Link da listagem para a matéria, levando a consulta atual da listagem. Sem consulta, o link fica como antes. */
export function articleEditHref(articleId: string, listQuery: string | null | undefined): string {
  const base = `${ARTICLE_LIST_PATH}/${encodeURIComponent(articleId)}`;
  const query = sanitizeArticleListQuery(listQuery);
  return query ? `${base}?${ARTICLE_LIST_RETURN_PARAM}=${encodeURIComponent(query)}` : base;
}
