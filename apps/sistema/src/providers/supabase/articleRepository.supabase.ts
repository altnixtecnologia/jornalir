import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Article,
  ArticleMedia,
  ArticleMediaRole,
  ArticleOrigin,
  ArticleStatus,
  EditorialPlacement,
  EditorialPlacementType,
  EditorialTextStyle,
  NotificationMode,
} from "@ir/types";
import type {
  ArticleChanges,
  ArticleFilters,
  ArticleRepository,
  NewArticleRecord,
} from "@ir/core";
import { isLocalPreviewEnabled } from "../../lib/auth/localPreview";

const PREVIEW_ARTICLES: Article[] = [
  {
    id: "preview-materia-1",
    reference: "IR-MAT-2026-000001",
    title: "Matéria de exemplo (visualização local)",
    body: "<p>Conteúdo de exemplo para visualização local do painel.</p>",
    sectionId: "preview-geral",
    localityId: "preview-sjs",
    status: "published",
    placement: { type: "none" },
    urgent: false,
    notificationMode: "none",
    media: [],
    origin: "manual",
    authorName: "Redação (visualização local)",
    publishedAt: new Date(0).toISOString(),
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    createdBy: "00000000-0000-0000-0000-000000000000",
  },
];

const ARTICLES_TABLE = "articles";
const PLACEMENTS_TABLE = "article_placements";
const ARTICLE_MEDIA_TABLE = "article_media";

const ARTICLE_COLUMNS =
  "id, internal_reference, slug, title, title_style, subtitle, subtitle_style, body, source_url, section_id, locality_id, status, notification_mode, origin, author_name, newspaper_edition_id, newspaper_page, urgent, scheduled_at, published_at, archived_at, created_by, created_at, updated_at";

// Listagem administrativa (milhares de linhas por página renderizada):
// MateriasList nunca exibe o corpo da matéria, só a edição/detalhe precisa
// dele — igual a ARTICLE_COLUMNS, sem `body`, pra não ler/transportar texto
// grande que a tela não usa.
const ARTICLE_LIST_COLUMNS =
  "id, internal_reference, slug, title, title_style, subtitle, subtitle_style, section_id, locality_id, status, notification_mode, origin, author_name, newspaper_edition_id, newspaper_page, urgent, scheduled_at, published_at, archived_at, created_by, created_at, updated_at";

interface ArticleRow {
  id: string;
  internal_reference: string;
  slug: string;
  title: string;
  title_style: EditorialTextStyle | null;
  subtitle: string | null;
  subtitle_style: EditorialTextStyle | null;
  body: string;
  source_url: string | null;
  section_id: string;
  locality_id: string;
  status: ArticleStatus;
  notification_mode: NotificationMode;
  origin: "manual" | "pdf" | "legacy_site";
  author_name: string | null;
  newspaper_edition_id: string | null;
  newspaper_page: number | null;
  urgent: boolean;
  scheduled_at: string | null;
  published_at: string | null;
  archived_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface ArticleMediaRow {
  id: string;
  article_id: string;
  media_id: string;
  role: ArticleMediaRole;
  sort_order: number;
  caption_override: string | null;
  credit_override: string | null;
}

interface PlacementRow {
  id: string;
  article_id: string;
  type: EditorialPlacementType;
  starts_at: string | null;
  ends_at: string | null;
  pinned: boolean;
  pinned_rank: number | null;
  active: boolean;
  created_at: string;
}

const PLACEMENT_COLUMNS = "id, article_id, type, starts_at, ends_at, pinned, pinned_rank, active, created_at";

const ORIGIN_TO_DOMAIN: Record<ArticleRow["origin"], ArticleOrigin> = {
  manual: "manual",
  pdf: "pdfImport",
  legacy_site: "legacySite",
};
const ORIGIN_TO_DB: Record<ArticleOrigin, ArticleRow["origin"]> = {
  manual: "manual",
  pdfImport: "pdf",
  legacySite: "legacy_site",
};

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Slug é gerado só na criação, a partir do título — nunca regenerado numa
 * edição posterior (mudar o slug de uma matéria já publicada quebraria a
 * URL). Unicidade garantida tentando sufixos `-2`, `-3`... contra o banco
 * (mais simples e confiável que reservar/depender de extensão `unaccent`
 * no Postgres, que este projeto não tem instalada).
 */
async function generateUniqueSlug(client: SupabaseClient, title: string): Promise<string> {
  const base = slugify(title) || "materia";
  let candidate = base;
  let attempt = 1;
  // Loop finito na prática (nº de títulos idênticos é sempre pequeno); sem
  // limite artificial porque nunca há entrada de usuário não confiável aqui.
  for (;;) {
    const { data, error } = await client.from(ARTICLES_TABLE).select("id").eq("slug", candidate).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return candidate;
    attempt += 1;
    candidate = `${base}-${attempt}`;
  }
}

function placementToDomain(row: PlacementRow | null): EditorialPlacement {
  if (!row) return { type: "none" };
  return {
    type: row.type,
    pinned: row.pinned,
    pinnedRank: row.pinned ? row.pinned_rank ?? undefined : undefined,
    startsAt: row.starts_at ?? undefined,
    endsAt: row.ends_at ?? undefined,
    setAt: row.created_at,
  };
}

function articleMediaToDomain(row: ArticleMediaRow): ArticleMedia {
  return {
    mediaAssetId: row.media_id,
    role: row.role,
    order: row.sort_order,
    caption: row.caption_override ?? undefined,
    credit: row.credit_override ?? undefined,
  };
}

function toDomain(row: ArticleRow, placement: PlacementRow | null, media: ArticleMedia[]): Article {
  return {
    id: row.id,
    reference: row.internal_reference,
    title: row.title,
    titleStyle: row.title_style ?? undefined,
    subtitle: row.subtitle ?? undefined,
    subtitleStyle: row.subtitle_style ?? undefined,
    body: row.body,
    sourceUrl: row.source_url ?? undefined,
    sectionId: row.section_id,
    localityId: row.locality_id,
    status: row.status,
    placement: placementToDomain(placement),
    urgent: row.urgent,
    notificationMode: row.notification_mode,
    media,
    origin: ORIGIN_TO_DOMAIN[row.origin],
    authorName: row.author_name ?? undefined,
    editionId: row.newspaper_edition_id ?? undefined,
    editionPageNumber: row.newspaper_page ?? undefined,
    publishedAt: row.published_at ?? undefined,
    scheduledAt: row.scheduled_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by ?? "",
  };
}

async function fetchActivePlacements(
  client: SupabaseClient,
  articleIds: string[],
): Promise<Map<string, PlacementRow>> {
  const map = new Map<string, PlacementRow>();
  if (articleIds.length === 0) return map;
  const { data, error } = await client
    .from(PLACEMENTS_TABLE)
    .select(PLACEMENT_COLUMNS)
    .in("article_id", articleIds)
    .eq("active", true);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as PlacementRow[]) {
    map.set(row.article_id, row);
  }
  return map;
}

async function fetchActivePlacement(client: SupabaseClient, articleId: string): Promise<PlacementRow | null> {
  const { data, error } = await client
    .from(PLACEMENTS_TABLE)
    .select(PLACEMENT_COLUMNS)
    .eq("article_id", articleId)
    .eq("active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PlacementRow | null) ?? null;
}

/**
 * Encerra a linha ativa atual (se houver) e, quando o novo destino não é
 * "none", garante a linha certa em `article_placements` — nunca duas ativas
 * ao mesmo tempo (reforçado também por índice único parcial no banco).
 *
 * Regras (Fase 25, item 6):
 * - `none`: só encerra a linha ativa atual (ends_at=now, active=false).
 *   Nunca cria uma linha "none".
 * - destino diferente do atual: encerra a atual (se houver) e cria uma
 *   linha nova — preserva o histórico.
 * - mesmo destino (só pinned/janela mudou): atualiza a linha ativa atual
 *   no lugar — não cria histórico a cada clique.
 *
 * `starts_at` nunca fica antes de `scheduledAt` quando a matéria está
 * sendo agendada — uma matéria agendada para o futuro não pode disputar
 * vaga hoje (Fase 25, item 8): o gatilho `enforce_placement_limit` só
 * conta/expulsa quando a matéria já está `published`, então isso é reforço
 * de coerência, não a única barreira.
 */
/**
 * `pinned_rank` só importa quando fixada. Fixando sem uma ordem explícita
 * (fluxo normal do editor, fora da tela de gestão de destaques), a matéria
 * entra no fim da fila de fixadas daquele tipo — nunca `null` "furando
 * fila" à frente de quem já estava fixado.
 */
async function nextPinnedRank(client: SupabaseClient, type: EditorialPlacementType): Promise<number> {
  const { data, error } = await client
    .from(PLACEMENTS_TABLE)
    .select("pinned_rank")
    .eq("type", type)
    .eq("active", true)
    .eq("pinned", true)
    .order("pinned_rank", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const maxRank = (data as { pinned_rank: number | null }[] | null)?.[0]?.pinned_rank ?? -1;
  return maxRank + 1;
}

async function syncPlacement(
  client: SupabaseClient,
  articleId: string,
  next: EditorialPlacement,
  effectiveStatus: ArticleStatus,
  scheduledAt: string | null | undefined,
): Promise<void> {
  const current = await fetchActivePlacement(client, articleId);

  let startsAt = next.startsAt ?? null;
  if (effectiveStatus === "scheduled" && scheduledAt) {
    startsAt = startsAt && startsAt > scheduledAt ? startsAt : scheduledAt;
  }

  if (next.type === "none") {
    if (current) {
      const { error } = await client
        .from(PLACEMENTS_TABLE)
        .update({ active: false, ends_at: new Date().toISOString() })
        .eq("id", current.id);
      if (error) throw new Error(error.message);
    }
    return;
  }

  const isPinned = next.pinned ?? false;
  const pinnedRank = isPinned ? next.pinnedRank ?? (await nextPinnedRank(client, next.type)) : null;

  if (!current || current.type !== next.type) {
    if (current) {
      const { error: closeError } = await client
        .from(PLACEMENTS_TABLE)
        .update({ active: false, ends_at: new Date().toISOString() })
        .eq("id", current.id);
      if (closeError) throw new Error(closeError.message);
    }
    const { error: insertError } = await client.from(PLACEMENTS_TABLE).insert({
      article_id: articleId,
      type: next.type,
      pinned: isPinned,
      pinned_rank: pinnedRank,
      starts_at: startsAt,
      ends_at: next.endsAt ?? null,
      active: true,
    });
    if (insertError) throw new Error(insertError.message);
    return;
  }

  const { error } = await client
    .from(PLACEMENTS_TABLE)
    .update({
      pinned: isPinned,
      pinned_rank: pinnedRank,
      starts_at: startsAt,
      ends_at: next.endsAt ?? null,
    })
    .eq("id", current.id);
  if (error) throw new Error(error.message);
}

/**
 * Reafirma a linha ativa atual (mesmos valores, sem mudar destino) — força
 * o trigger `enforce_placement_limit` a reavaliar a disputa com o status
 * novo da matéria (ex.: acabou de ser publicada agora). Sem isso, publicar
 * uma matéria com destino já escolhido em rascunho nunca faria a linha
 * disputar vaga de verdade, porque o trigger só roda em INSERT/UPDATE de
 * `article_placements`, nunca por causa de um UPDATE em `articles`.
 */
async function touchActivePlacement(client: SupabaseClient, articleId: string): Promise<void> {
  const current = await fetchActivePlacement(client, articleId);
  if (!current) return;
  const { error } = await client.from(PLACEMENTS_TABLE).update({ active: true }).eq("id", current.id);
  if (error) throw new Error(error.message);
}

async function closeActivePlacement(client: SupabaseClient, articleId: string): Promise<void> {
  const current = await fetchActivePlacement(client, articleId);
  if (!current) return;
  const { error } = await client
    .from(PLACEMENTS_TABLE)
    .update({ active: false, ends_at: new Date().toISOString() })
    .eq("id", current.id);
  if (error) throw new Error(error.message);
}

/**
 * Listagem: só a capa (thumbnail) — suficiente para tabela/cartão, evita
 * carregar galeria completa de toda a lista (Fase 26, item 7).
 */
async function fetchCoverMediaByArticle(
  client: SupabaseClient,
  articleIds: string[],
): Promise<Map<string, ArticleMedia[]>> {
  const map = new Map<string, ArticleMedia[]>();
  if (articleIds.length === 0) return map;
  const { data, error } = await client
    .from(ARTICLE_MEDIA_TABLE)
    .select("id, article_id, media_id, role, sort_order, caption_override, credit_override")
    .in("article_id", articleIds)
    .eq("role", "cover");
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as ArticleMediaRow[]) {
    map.set(row.article_id, [articleMediaToDomain(row)]);
  }
  return map;
}

/**
 * Listagem administrativa: a MESMA consulta da capa, ampliada para capa + galeria das matérias da página, devolve a
 * capa (como antes) e a quantidade de fotos de cada matéria. article_media é única por (matéria, mídia) e só admite
 * uma capa, então a capa nunca é contada duas vezes. Nenhuma imagem é carregada; uma consulta para a página inteira.
 */
async function fetchListMediaByArticle(
  client: SupabaseClient,
  articleIds: string[],
): Promise<{ cover: Map<string, ArticleMedia[]>; photoCounts: Record<string, number> }> {
  const cover = new Map<string, ArticleMedia[]>();
  const photoCounts: Record<string, number> = Object.fromEntries(articleIds.map((id) => [id, 0]));
  if (articleIds.length === 0) return { cover, photoCounts };
  const { data, error } = await client
    .from(ARTICLE_MEDIA_TABLE)
    .select("id, article_id, media_id, role, sort_order, caption_override, credit_override")
    .in("article_id", articleIds)
    .in("role", ["cover", "gallery"]);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as ArticleMediaRow[]) {
    photoCounts[row.article_id] = (photoCounts[row.article_id] ?? 0) + 1;
    if (row.role === "cover") cover.set(row.article_id, [articleMediaToDomain(row)]);
  }
  return { cover, photoCounts };
}

/** Detalhe/editor: capa + galeria completa, na ordem correta. */
async function fetchArticleMedia(client: SupabaseClient, articleId: string): Promise<ArticleMedia[]> {
  const { data, error } = await client
    .from(ARTICLE_MEDIA_TABLE)
    .select("id, article_id, media_id, role, sort_order, caption_override, credit_override")
    .eq("article_id", articleId)
    .order("role", { ascending: false })
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as ArticleMediaRow[]).map(articleMediaToDomain);
}

/**
 * Sincroniza `article_media` com a seleção atual do editor (Fase 26, item
 * 6): remove vínculos que saíram, nunca apaga `media_assets` nem o arquivo
 * no Storage — só o vínculo. Troca de capa nunca perde a mídia: a capa
 * anterior, se continuar selecionada, vira o primeiro item da galeria
 * (regra decidida na UI — `setCoverMedia`, `articleMediaState.ts` — este
 * sync só grava fielmente o que chega). A capa é sempre demovida antes de
 * promover a nova, nunca duas linhas `role='cover'` ativas ao mesmo tempo
 * (índice único parcial do banco, Fase 17).
 */
async function syncArticleMedia(client: SupabaseClient, articleId: string, desired: ArticleMedia[]): Promise<void> {
  const { data, error } = await client
    .from(ARTICLE_MEDIA_TABLE)
    .select("id, article_id, media_id, role, sort_order, caption_override, credit_override")
    .eq("article_id", articleId);
  if (error) throw new Error(error.message);
  const current = (data ?? []) as ArticleMediaRow[];
  const currentByMediaId = new Map(current.map((row) => [row.media_id, row]));

  const desiredCover = desired.find((item) => item.role === "cover");
  const desiredGallery = [...desired.filter((item) => item.role === "gallery")].sort((a, b) => a.order - b.order);
  const desiredIds = new Set<string>([
    ...(desiredCover ? [desiredCover.mediaAssetId] : []),
    ...desiredGallery.map((item) => item.mediaAssetId),
  ]);

  const toDelete = current.filter((row) => !desiredIds.has(row.media_id));
  if (toDelete.length > 0) {
    const { error: deleteError } = await client
      .from(ARTICLE_MEDIA_TABLE)
      .delete()
      .in("id", toDelete.map((row) => row.id));
    if (deleteError) throw new Error(deleteError.message);
  }

  const currentCover = current.find((row) => row.role === "cover");
  if (currentCover && desiredIds.has(currentCover.media_id) && currentCover.media_id !== desiredCover?.mediaAssetId) {
    const { error: demoteError } = await client
      .from(ARTICLE_MEDIA_TABLE)
      .update({ role: "gallery", sort_order: 0 })
      .eq("id", currentCover.id);
    if (demoteError) throw new Error(demoteError.message);
  }

  if (desiredCover) {
    const existing = currentByMediaId.get(desiredCover.mediaAssetId);
    const patch = {
      role: "cover" as const,
      sort_order: 0,
      caption_override: desiredCover.caption ?? null,
      credit_override: desiredCover.credit ?? null,
    };
    const { error: coverError } = existing
      ? await client.from(ARTICLE_MEDIA_TABLE).update(patch).eq("id", existing.id)
      : await client.from(ARTICLE_MEDIA_TABLE).insert({ article_id: articleId, media_id: desiredCover.mediaAssetId, ...patch });
    if (coverError) throw new Error(coverError.message);
  }

  for (let index = 0; index < desiredGallery.length; index += 1) {
    const item = desiredGallery[index];
    const existing = currentByMediaId.get(item.mediaAssetId);
    const patch = {
      role: "gallery" as const,
      sort_order: index,
      caption_override: item.caption ?? null,
      credit_override: item.credit ?? null,
    };
    const { error: galleryError } = existing
      ? await client.from(ARTICLE_MEDIA_TABLE).update(patch).eq("id", existing.id)
      : await client.from(ARTICLE_MEDIA_TABLE).insert({ article_id: articleId, media_id: item.mediaAssetId, ...patch });
    if (galleryError) throw new Error(galleryError.message);
  }
}


export type MateriasSortColumn =
  | "edition"
  | "reference"
  | "title"
  | "origin"
  | "section"
  | "locality"
  | "status"
  | "date"
  | "notification"
  | "photos";

export type SortDirection = "asc" | "desc";

export type MateriasDateField = "published" | "scheduled" | "editorial";

// `section`/`locality` ordenam por `section_name`/`locality_name` — colunas
// cache mantidas por trigger (ver migration 20261008100100). PostgREST não
// ordena as linhas de `articles` pelo nome de um embed many-to-one (testado
// direto no banco: `order(col, {foreignTable})` simplesmente não fazia
// nada), então a coluna denormalizada é a forma real de conseguir isso.
const SORT_COLUMN_TO_DB: Record<MateriasSortColumn, string> = {
  edition: "edition_sort_number",
  reference: "internal_reference",
  title: "title",
  origin: "origin",
  section: "section_name",
  locality: "locality_name",
  status: "status",
  date: "editorial_sort_at",
  notification: "notification_mode",
  // Quantidade de fotos (capa + galeria): view articles_admin_photo_sort (migration 20261205100000), usada SÓ nesta
  // ordenação — as demais continuam direto em `articles`.
  photos: "photo_count",
};

/** View com a contagem de fotos por matéria (security_invoker), para ordenar a listagem inteira por quantidade. */
const ARTICLES_PHOTO_SORT_VIEW = "articles_admin_photo_sort";

const DATE_FIELD_TO_DB: Record<MateriasDateField, string> = {
  published: "published_at",
  scheduled: "scheduled_at",
  editorial: "editorial_sort_at",
};

// Dia final inclusivo (ex.: "2026-09-28" → tudo até 2026-09-29T00:00:00,
// exclusivo) — evita depender de fuso ao comparar só a data digitada pelo
// usuário contra uma coluna timestamptz.
function nextDayIso(dateOnly: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);
  if (!match) return null;
  const [, y, m, d] = match;
  const next = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + 1));
  return next.toISOString();
}

function isValidDateOnly(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

export interface ArticleAdminPageQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: ArticleStatus | "all" | "unpublished";
  sectionId?: string;
  localityId?: string;
  origin?: ArticleOrigin | "all";
  editionId?: string;
  includeArchived?: boolean;
  sortBy?: MateriasSortColumn;
  sortDir?: SortDirection;
  dateField?: MateriasDateField;
  dateFrom?: string;
  dateTo?: string;
}

export interface ArticleAdminPageResult {
  articles: Article[];
  /** Quantidade de fotos (capa + galeria, sem repetir a capa) das matérias desta página. */
  photoCounts: Record<string, number>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function normalizePageSize(value?: number): number {
  return value === 24 || value === 96 ? value : 48;
}

function safeSearchTerm(value?: string): string {
  return (value ?? "").trim().replace(/[%_,]/g, " ");
}

function dbOrigin(origin?: ArticleOrigin | "all"): ArticleRow["origin"] | null {
  if (!origin || origin === "all") return null;
  return ORIGIN_TO_DB[origin];
}

/**
 * Listagem administrativa paginada. Diferente de ArticleRepository.list(),
 * esta função existe para telas com milhares de registros: filtros, count e
 * range são aplicados no Postgres e só a página atual recebe capa/placement.
 */
export async function listArticlesAdminPageSupabase(
  client: SupabaseClient,
  input: ArticleAdminPageQuery = {},
): Promise<ArticleAdminPageResult> {
  if (isLocalPreviewEnabled()) {
    return {
      articles: PREVIEW_ARTICLES, total: PREVIEW_ARTICLES.length, page: 1, pageSize: normalizePageSize(input.pageSize), totalPages: 1,
      photoCounts: Object.fromEntries(PREVIEW_ARTICLES.map((article) => [article.id, article.media.filter((item) => item.role === "cover" || item.role === "gallery").length])),
    };
  }
  const pageSize = normalizePageSize(input.pageSize);
  const requestedPage = Math.max(1, Math.floor(input.page ?? 1));

  const sortBy = input.sortBy ?? "date";
  const ascending = input.sortDir === "asc";

  const buildQuery = (page: number) => {
    // count: "exact" fazia o Postgres contar, sob RLS, as ~23 mil linhas de
    // `articles` a cada carregamento da página (SQLSTATE 57014 — statement
    // timeout confirmado em produção em 26/10/2026). "estimated" usa as
    // estatísticas do planner (ANALYZE) em vez de um COUNT(*) completo —
    // instantâneo, ao custo de `total`/`totalPages` passarem a ser uma
    // aproximação quando o resultado é grande, nunca um valor exato. Exato
    // quando o filtro já reduz bastante o conjunto (estimativa converge pro
    // valor real nesses casos). Documentado também em STATUS-E-HANDOFF.md.
    let query = client
      // Ordenação pela edição usa índice em articles, sem varrer todo o acervo.
      .from(sortBy === "photos" ? ARTICLES_PHOTO_SORT_VIEW : ARTICLES_TABLE)
      .select(ARTICLE_LIST_COLUMNS, { count: "estimated" })
      .order(SORT_COLUMN_TO_DB[sortBy], { ascending, ...(sortBy === "edition" ? { nullsFirst: false } : {}) });
    if (sortBy === "edition") {
      // Edição mais recente, páginas na ordem, sem edição depois.
      query = query.order("newspaper_page", { ascending: true, nullsFirst: false });
      query = query.order("editorial_sort_at", { ascending: false });
    } else if (sortBy !== "date") {
      query = query.order("editorial_sort_at", { ascending: false });
    }
    query = query.order("id", { ascending: false });

    // "Status: todos" deixa de fora as arquivadas/removidas (07/11/2026 —
    // "Remover" da listagem arquiva); elas continuam no filtro "Arquivado".
    if (input.status === "unpublished") query = query.in("status", ["draft", "adjusting"]);
    else if (input.status && input.status !== "all") query = query.eq("status", input.status);
    else if (!input.includeArchived) query = query.neq("status", "archived");
    if (input.sectionId && input.sectionId !== "all") query = query.eq("section_id", input.sectionId);
    if (input.localityId && input.localityId !== "all") query = query.eq("locality_id", input.localityId);
    const origin = dbOrigin(input.origin);
    if (origin) query = query.eq("origin", origin);
    if (input.editionId) query = query.eq("newspaper_edition_id", input.editionId);

    const term = safeSearchTerm(input.search);
    if (term) {
      const pattern = `%${term}%`;
      query = query.or(
        `title.ilike.${pattern},subtitle.ilike.${pattern},internal_reference.ilike.${pattern}`,
      );
    }

    if (input.dateField && isValidDateOnly(input.dateFrom)) {
      query = query.gte(DATE_FIELD_TO_DB[input.dateField], `${input.dateFrom}T00:00:00.000Z`);
    }
    if (input.dateField && isValidDateOnly(input.dateTo)) {
      const exclusiveEnd = nextDayIso(input.dateTo);
      if (exclusiveEnd) query = query.lt(DATE_FIELD_TO_DB[input.dateField], exclusiveEnd);
    }

    const from = (page - 1) * pageSize;
    return query.range(from, from + pageSize - 1);
  };

  let { data, error, count } = await buildQuery(requestedPage);
  if (error) throw new Error(error.message);

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // `total`/`totalPages` vêm de uma contagem aproximada (count: "estimated"
  // acima) — nunca usados para clampar a página pedida: uma subestimativa
  // clamparia o usuário pra baixo e esconderia página(s) reais mais
  // adiante. Só reage ao fato observado — a página pedida voltou vazia
  // (ex.: usuário foi direto a uma página alta pela URL, ou voltou da matéria
  // para uma página que deixou de existir depois de uma remoção) — vai para a
  // página válida mais próxima (a última estimada) e, se ainda vazia, para a 1.
  let page = requestedPage;
  if ((data ?? []).length === 0 && requestedPage > 1) {
    page = Math.max(1, Math.min(requestedPage - 1, totalPages));
    let retry = await buildQuery(page);
    if (retry.error) throw new Error(retry.error.message);
    if ((retry.data ?? []).length === 0 && page > 1) {
      page = 1;
      retry = await buildQuery(page);
      if (retry.error) throw new Error(retry.error.message);
    }
    data = retry.data;
  }

  // O select é montado em runtime (embed condicional pra ordenar por
  // editoria/abrangência) — o TS não consegue inferir a forma da linha a
  // partir de uma string dinâmica, então o cast passa por `unknown`. `body`
  // não vem mais nesta consulta (ARTICLE_LIST_COLUMNS) — a listagem nunca
  // exibe o corpo da matéria, só a edição/detalhe lê (ver
  // ARTICLE_COLUMNS/getArticleById), então aqui ele chega vazio de
  // propósito.
  const rows = ((data ?? []) as unknown as Omit<ArticleRow, "body">[]).map((row) => ({
    ...row,
    body: "",
  })) as ArticleRow[];
  const ids = rows.map((row) => row.id);
  const [placements, { cover: coverMedia, photoCounts }] = await Promise.all([
    fetchActivePlacements(client, ids),
    fetchListMediaByArticle(client, ids),
  ]);

  // Se a página devolvida está cheia e a contagem estimada diz que já é (ou
  // passou) a última página, mantém a opção de avançar mais uma — evita que
  // uma subestimativa esconda o botão "próxima" antes da hora.
  const totalPagesForUi = rows.length === pageSize && page >= totalPages ? page + 1 : totalPages;

  return {
    articles: rows.map((row) =>
      toDomain(row, placements.get(row.id) ?? null, coverMedia.get(row.id) ?? []),
    ),
    photoCounts,
    total,
    page,
    pageSize,
    totalPages: totalPagesForUi,
  };
}

export function createArticleRepositorySupabase(client: SupabaseClient): ArticleRepository {
  return {
    async list(filters?: ArticleFilters) {
      if (isLocalPreviewEnabled()) return PREVIEW_ARTICLES;
      // Destaques nunca precisam varrer todos os artigos publicados. Primeiro
      // resolve os poucos placements ativos daquele tipo e só então busca as
      // matérias correspondentes (limites atuais: 3 a 8 por bloco).
      let placementRows: PlacementRow[] | null = null;
      if (filters?.placementType && filters.placementType !== "none") {
        const { data: placementData, error: placementError } = await client
          .from(PLACEMENTS_TABLE)
          .select(PLACEMENT_COLUMNS)
          .eq("type", filters.placementType)
          .eq("active", true);
        if (placementError) throw new Error(placementError.message);
        placementRows = (placementData ?? []) as PlacementRow[];
        if (placementRows.length === 0) return [];
      }

      let query = client.from(ARTICLES_TABLE).select(ARTICLE_COLUMNS).order("updated_at", { ascending: false });
      if (placementRows) query = query.in("id", placementRows.map((row) => row.article_id));
      if (filters?.status) query = query.eq("status", filters.status);
      if (filters?.sectionId) query = query.eq("section_id", filters.sectionId);
      if (filters?.localityId) query = query.eq("locality_id", filters.localityId);
      if (filters?.editionId) query = query.eq("newspaper_edition_id", filters.editionId);

      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as ArticleRow[];

      const placementMap = new Map<string, PlacementRow>(
        placementRows?.map((row) => [row.article_id, row]) ?? [],
      );
      const [placements, coverMedia] = await Promise.all([
        placementRows ? Promise.resolve(placementMap) : fetchActivePlacements(client, rows.map((row) => row.id)),
        fetchCoverMediaByArticle(client, rows.map((row) => row.id)),
      ]);

      const articles = rows.map((row) =>
        toDomain(row, placements.get(row.id) ?? null, coverMedia.get(row.id) ?? []),
      );
      if (filters?.placementType === "none") {
        return articles.filter((article) => article.placement.type === "none");
      }
      return articles;
    },

    async getById(id: string) {
      if (isLocalPreviewEnabled()) return PREVIEW_ARTICLES.find((article) => article.id === id) ?? null;
      const { data, error } = await client.from(ARTICLES_TABLE).select(ARTICLE_COLUMNS).eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      const row = data as ArticleRow;
      const [placement, media] = await Promise.all([
        fetchActivePlacement(client, row.id),
        fetchArticleMedia(client, row.id),
      ]);
      return toDomain(row, placement, media);
    },

    async create(record: NewArticleRecord) {
      const slug = await generateUniqueSlug(client, record.title);
      const { data, error } = await client
        .from(ARTICLES_TABLE)
        .insert({
          slug,
          title: record.title,
          title_style: record.titleStyle ?? null,
          subtitle: record.subtitle ?? null,
          subtitle_style: record.subtitleStyle ?? null,
          body: record.body,
          source_url: record.sourceUrl ?? null,
          section_id: record.sectionId,
          locality_id: record.localityId,
          status: record.status,
          notification_mode: record.notificationMode,
          origin: ORIGIN_TO_DB[record.origin],
          author_name: record.authorName ?? null,
          newspaper_edition_id: record.editionId ?? null,
          newspaper_page: record.editionPageNumber ?? null,
          urgent: record.urgent,
          // `publishedAt` explícito é usado pela migração do legado (Fase
          // 33) para preservar a data original — nunca a data de
          // importação. Ausente (fluxo normal do editor): nulo, só
          // preenchido de verdade quando `publishNow`/o cron agendado
          // (Fase 25/30) publicam a matéria.
          published_at: record.publishedAt ?? null,
          // created_by/updated_by: nunca enviados — trigger `set_article_actor`
          // (Fase 25) sempre usa auth.uid() da sessão, ignora qualquer valor daqui.
        })
        .select(ARTICLE_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      const row = data as ArticleRow;

      if (record.placement.type !== "none") {
        await syncPlacement(client, row.id, record.placement, row.status, row.scheduled_at);
      }
      if (record.media.length > 0) {
        await syncArticleMedia(client, row.id, record.media);
      }

      const [placement, media] = await Promise.all([
        fetchActivePlacement(client, row.id),
        fetchArticleMedia(client, row.id),
      ]);
      return toDomain(row, placement, media);
    },

    async update(id: string, changes: ArticleChanges) {
      const patch: Record<string, unknown> = {};
      if (changes.title !== undefined) patch.title = changes.title;
      if (changes.titleStyle !== undefined) patch.title_style = changes.titleStyle ?? null;
      if (changes.subtitle !== undefined) patch.subtitle = changes.subtitle ?? null;
      if (changes.subtitleStyle !== undefined) patch.subtitle_style = changes.subtitleStyle ?? null;
      if (changes.body !== undefined) patch.body = changes.body;
      if (changes.sourceUrl !== undefined) patch.source_url = changes.sourceUrl || null;
      if (changes.sectionId !== undefined) patch.section_id = changes.sectionId;
      if (changes.localityId !== undefined) patch.locality_id = changes.localityId;
      if (changes.status !== undefined) patch.status = changes.status;
      if (changes.notificationMode !== undefined) patch.notification_mode = changes.notificationMode;
      if (changes.urgent !== undefined) patch.urgent = changes.urgent;
      if (changes.authorName !== undefined) patch.author_name = changes.authorName ?? null;
      if (changes.editionPageNumber !== undefined) patch.newspaper_page = changes.editionPageNumber ?? null;
      if (changes.scheduledAt !== undefined) patch.scheduled_at = changes.scheduledAt ?? null;
      if (changes.publishedAt !== undefined) patch.published_at = changes.publishedAt ?? null;
      if (changes.status === "archived") patch.archived_at = new Date().toISOString();

      const { data, error } =
        Object.keys(patch).length > 0
          ? await client.from(ARTICLES_TABLE).update(patch).eq("id", id).select(ARTICLE_COLUMNS).single()
          : await client.from(ARTICLES_TABLE).select(ARTICLE_COLUMNS).eq("id", id).single();
      if (error) throw new Error(error.message);
      const row = data as ArticleRow;

      if (changes.placement) {
        await syncPlacement(client, id, changes.placement, row.status, row.scheduled_at);
      } else if (changes.status === "archived") {
        await closeActivePlacement(client, id);
      } else if (changes.status === "published") {
        await touchActivePlacement(client, id);
      }

      if (changes.media !== undefined) {
        await syncArticleMedia(client, id, changes.media);
      }

      const [placement, media] = await Promise.all([
        fetchActivePlacement(client, id),
        fetchArticleMedia(client, id),
      ]);
      return toDomain(row, placement, media);
    },
  };
}
