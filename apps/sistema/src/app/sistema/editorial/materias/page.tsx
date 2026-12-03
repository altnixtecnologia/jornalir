import Link from "next/link";
import { headers } from "next/headers";
import {
  DEFAULT_MATERIAS_SORT,
  MATERIAS_SORT_HEADER,
  parseMateriasSortPreference,
  resolveMateriasSort,
} from "../../../../lib/editorial/materiasSortPreference";
import { ARTICLE_LIST_PATH, ARTICLE_LIST_RETURN_PARAM, sanitizeArticleListQuery } from "../../../../lib/editorial/articleListReturn";
import type { ArticleStatus } from "@ir/types";
import { EditorialSummaryCards } from "../../../../features/editorial/EditorialSummaryCards";
import { getEditorialArticleStats } from "../../../../features/editorial/editorialArticleStats";
import { ModuleHeader } from "../../../../components/admin/ModuleHeader";
import { MateriasList, type MateriasListFilters } from "../../../../features/editorial/MateriasList";
import {
  getEditorialSectionService,
  getLocalityService,
  getNewspaperEditionService,
} from "../../../../composition/editorial";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { loadSocialStatesForArticles } from "../../../../lib/social/socialPanelData.server";
import {
  listArticlesAdminPageSupabase,
  type MateriasDateField,
  type MateriasSortColumn,
} from "../../../../providers/supabase/articleRepository.supabase";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function asStatus(value: string): ArticleStatus | "all" | "unpublished" {
  if (value === "unpublished") return "unpublished";
  return ["draft", "adjusting", "scheduled", "published", "archived"].includes(value)
    ? (value as ArticleStatus)
    : "all";
}

const SORT_COLUMNS: MateriasSortColumn[] = [
  "edition",
  "reference",
  "title",
  "section",
  "locality",
  "status",
  "date",
  "notification",
  "photos",
];

function isSortColumn(value: string): value is MateriasSortColumn {
  return (SORT_COLUMNS as string[]).includes(value);
}

function asDateField(value: string): MateriasDateField | undefined {
  return value === "published" || value === "scheduled" || value === "editorial" ? value : undefined;
}

function asDateOnly(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

function asEditionId(value: string): string {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : "all";
}

// Explícito (searchParams já tornaria dinâmico por padrão) para deixar
// claro que esta listagem nunca pode ser servida do Full Route Cache —
// qualquer mutação em uma matéria (destaque, status, fixação etc.) deve
// refletir aqui na primeira renderização seguinte, sem depender de cache.
export const dynamic = "force-dynamic";
export const revalidate = 0;

// "Compartilhar agora"/"Tentar novamente" (Facebook) rodam o envio na própria ação: conferência da página, re-scrape e
// publicação, cada etapa com limite próprio de tempo (≤ 50 s no total).
export const maxDuration = 60;

export default async function MateriasPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
): Promise<JSX.Element> {
  const searchParams = await props.searchParams;
  const supabase = createSupabaseServerClient();
  const savedSort = parseMateriasSortPreference((await headers()).get(MATERIAS_SORT_HEADER)) ?? DEFAULT_MATERIAS_SORT;
  const sort = resolveMateriasSort(one(searchParams?.sortBy), one(searchParams?.sortDir), savedSort, isSortColumn);
  const filters: MateriasListFilters = {
    q: one(searchParams?.q).trim(),
    status: asStatus(one(searchParams?.status)),
    sectionId: one(searchParams?.section) || "all",
    localityId: one(searchParams?.locality) || "all",
    origin: "all",
    editionId: asEditionId(one(searchParams?.edition)),
    includeArchived: one(searchParams?.includeArchived) === "1",
    sortBy: sort.sortBy,
    sortDir: sort.sortDir,
    sortExplicit: sort.explicit,
    savedSort,
    dateField: asDateField(one(searchParams?.dateField)),
    dateFrom: asDateOnly(one(searchParams?.dateFrom)),
    dateTo: asDateOnly(one(searchParams?.dateTo)),
  };
  // Consulta atual da listagem, levada para a nova matéria (o Voltar retorna a esta mesma página e filtros).
  const currentQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) currentQuery.append(key, item);
  }
  const listQuery = sanitizeArticleListQuery(currentQuery.toString());
  const newArticleHref = `${ARTICLE_LIST_PATH}/nova${listQuery ? `?${ARTICLE_LIST_RETURN_PARAM}=${encodeURIComponent(listQuery)}` : ""}`;
  const requestedPage = Math.max(1, Number(one(searchParams?.page)) || 1);
  const requestedPageSize = Number(one(searchParams?.pageSize)) || 48;

  // Ordenação no banco, antes da paginação: preferência salva do usuário (padrão: publicação, mais recente primeiro).
  const [articlePage, sections, localities, editions, stats] = await Promise.all([
    listArticlesAdminPageSupabase(supabase, {
      page: requestedPage, pageSize: requestedPageSize, search: filters.q,
      status: filters.status, sectionId: filters.sectionId,
      localityId: filters.localityId, origin: filters.origin,
      editionId: filters.editionId === "all" ? undefined : filters.editionId,
      includeArchived: filters.includeArchived,
      sortBy: filters.sortBy, sortDir: filters.sortDir,
      dateField: filters.dateField,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
    }),
    getEditorialSectionService(supabase).list(),
    getLocalityService(supabase).list(),
    getNewspaperEditionService(supabase).list(),
    getEditorialArticleStats(supabase),
  ]);

  // Compartilhamento no Facebook: uma consulta só para as matérias desta página (sem a migration, nenhuma indicação).
  const socialStates = await loadSocialStatesForArticles(supabase, articlePage.articles.map((article) => article.id));

  return (
    <div className="materias-mobile-page">
      <ModuleHeader
        eyebrow="EDITORIAL / MATÉRIAS"
        title="Matérias"
        description="Consulte e organize as matérias na listagem, com todos os filtros e ordenações."
        eyebrowAction={<Link className="secondary-link" href="/sistema/editorial/audiencia">Ver audiência do portal</Link>}
        middle={<EditorialSummaryCards stats={stats} />}
        action={
          <Link className="header-action" href={newArticleHref}>
            + Nova matéria
          </Link>
        }
      />
      <MateriasList
        articles={articlePage.articles}
        sections={sections}
        localities={localities}
        editions={editions}
        total={articlePage.total}
        page={articlePage.page}
        pageSize={articlePage.pageSize}
        totalPages={articlePage.totalPages}
        filters={filters}
        socialStates={socialStates}
        photoCounts={articlePage.photoCounts}
      />
    </div>
  );
}
