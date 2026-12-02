/**
 * Ordenação padrão da listagem de Matérias, salva por usuário (02/12/2026).
 *
 * Armazenamento: `user_metadata.ir_materias_sort` do Supabase Auth (estrutura de preferências já existente do usuário; o Auth
 * MESCLA as chaves de `user_metadata`, então gravar o nome do colaborador não apaga a preferência). Sem tabela nova, sem
 * migration. Leitura: o middleware, que já valida a sessão com `getUser()` em toda requisição, repassa a preferência à página
 * de Matérias num cabeçalho interno — nenhuma consulta adicional.
 *
 * A ordenação pelos cabeçalhos das colunas vai na URL (`sortBy`/`sortDir`) e é temporária: não altera a preferência salva.
 */
export type MateriasPreferredSort = "date" | "edition" | "title";
export type MateriasPreferredDirection = "asc" | "desc";
export interface MateriasSortPreference {
  by: MateriasPreferredSort;
  dir: MateriasPreferredDirection;
}

export const MATERIAS_SORT_METADATA_KEY = "ir_materias_sort";
export const MATERIAS_SORT_HEADER = "x-ir-materias-sort";
export const MATERIAS_LIST_PATHNAME = "/sistema/editorial/materias";

/** Padrão inicial: data de publicação, da mais recente para a mais antiga. */
export const DEFAULT_MATERIAS_SORT: MateriasSortPreference = { by: "date", dir: "desc" };

export const MATERIAS_SORT_OPTIONS: ReadonlyArray<{ value: MateriasPreferredSort; label: string; desc: string; asc: string }> = [
  { value: "date", label: "Data de publicação", desc: "Mais recentes primeiro", asc: "Mais antigas primeiro" },
  { value: "edition", label: "Edição do jornal", desc: "Edição mais recente primeiro", asc: "Edição mais antiga primeiro" },
  { value: "title", label: "Título", desc: "Z → A", asc: "A → Z" },
];

/** Aceita somente os valores permitidos; qualquer outra coisa devolve null (o chamador usa o padrão). */
export function parseMateriasSortPreference(value: unknown): MateriasSortPreference | null {
  if (typeof value !== "string" || value.length > 20) return null;
  const parts = value.split(":");
  if (parts.length !== 2) return null;
  const [by, dir] = parts;
  if ((by === "date" || by === "edition" || by === "title") && (dir === "asc" || dir === "desc")) return { by, dir };
  return null;
}

export function serializeMateriasSortPreference(preference: MateriasSortPreference): string {
  return `${preference.by}:${preference.dir}`;
}

/** Preferência salva em `user_metadata`, ou o padrão. */
export function materiasSortFromMetadata(metadata: unknown): MateriasSortPreference {
  const raw = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>)[MATERIAS_SORT_METADATA_KEY] : null;
  return parseMateriasSortPreference(raw) ?? DEFAULT_MATERIAS_SORT;
}

/**
 * Ordenação efetiva da listagem: `sortBy`/`sortDir` da URL (cabeçalhos das colunas) valem só para aquela navegação; sem eles,
 * vale a preferência salva. `isColumn` valida as colunas aceitas pela listagem (as mesmas dos cabeçalhos).
 */
export function resolveMateriasSort<C extends string>(
  urlBy: string,
  urlDir: string,
  saved: MateriasSortPreference,
  isColumn: (value: string) => value is C,
): { sortBy: C | MateriasPreferredSort; sortDir: MateriasPreferredDirection; explicit: boolean } {
  const explicit = Boolean(urlBy || urlDir);
  if (!explicit) return { sortBy: saved.by, sortDir: saved.dir, explicit };
  return {
    sortBy: urlBy && isColumn(urlBy) ? urlBy : saved.by,
    sortDir: urlDir ? (urlDir === "asc" ? "asc" : "desc") : urlBy ? "desc" : saved.dir,
    explicit,
  };
}
