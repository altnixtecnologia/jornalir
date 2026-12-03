"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ARTICLE_LIST_FOCUS_STORAGE_KEY, articleEditHref } from "../../lib/editorial/articleListReturn";
import { removeUnpublishedArticle } from "../../app/sistema/editorial/materias/actions";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import type { Article, ArticleOrigin, ArticleStatus, EditorialSection, Locality, NewspaperEdition } from "@ir/types";
import type { MateriasDateField, MateriasSortColumn, SortDirection } from "../../providers/supabase/articleRepository.supabase";
import {
  articleStatusLabels,
  formatDateTime,
  hasCoverImage,
  mediaSummary,
  notificationLabels,
  placementLabels,
} from "./editorialLabels";
import { PaginationControls } from "./PaginationControls";
import { MateriasSortPreferenceButton } from "./MateriasSortPreferenceButton";
import type { MateriasSortPreference } from "../../lib/editorial/materiasSortPreference";
import { SocialShareBadge } from "./SocialShareBadge";
import type { SocialPublicationRow } from "../../lib/social/socialTypes";

export interface MateriasListFilters {
  q: string;
  status: ArticleStatus | "all" | "unpublished";
  sectionId: string;
  localityId: string;
  origin: ArticleOrigin | "all";
  editionId: string;
  includeArchived: boolean;
  sortBy: MateriasSortColumn;
  sortDir: SortDirection;
  /** true = ordenação temporária vinda dos cabeçalhos (URL); false = preferência salva do usuário (ou padrão). */
  sortExplicit: boolean;
  savedSort: MateriasSortPreference;
  dateField?: MateriasDateField;
  dateFrom: string;
  dateTo: string;
}

interface MateriasListProps {
  articles: Article[];
  sections: EditorialSection[];
  localities: Locality[];
  editions: NewspaperEdition[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: MateriasListFilters;
  /** Situação do compartilhamento no Facebook das matérias desta página (uma consulta por página). */
  socialStates?: Record<string, SocialPublicationRow>;
  /** Quantidade de fotos (capa + galeria) das matérias desta página — mesma consulta da capa. */
  photoCounts?: Record<string, number>;
}

/** Ícone do cabeçalho "Quantidade de fotos" (desenho próprio, sem arquivo externo). */
function PhotosIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" className="materia-photos-icon">
      <rect x="6" y="3" width="15" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 7v11a2 2 0 0 0 2 2h13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M8.5 13l3.2-3.4 2.3 2.4 1.6-1.6 3.4 2.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="16.5" cy="7" r="1.3" fill="currentColor" />
    </svg>
  );
}

const STATUS_OPTIONS: ArticleStatus[] = ["draft", "adjusting", "scheduled", "published", "archived"];
type HighlightFilter = "all" | "withHighlight" | "withoutHighlight";

const DATE_FIELD_OPTIONS: { value: MateriasDateField; label: string }[] = [
  { value: "editorial", label: "Data editorial" },
  { value: "published", label: "Publicação" },
  { value: "scheduled", label: "Programação" },
];

// Colunas que ordenam globalmente no banco (Ajuste pós-Fase 49, item 2) —
// mesma coluna de exibição, aria-label deixa claro pra leitor de tela.
const SORTABLE_COLUMNS: { key: MateriasSortColumn; label: string }[] = [
  { key: "reference", label: "Referência" },
  { key: "title", label: "Matéria" },
  // Coluna estreita: só o ícone no cabeçalho (o rótulo vai na dica e no leitor de tela).
  { key: "photos", label: "Quantidade de fotos" },
  { key: "edition", label: "Edição" },
  { key: "section", label: "Editoria" },
  { key: "locality", label: "Abrangência" },
  { key: "status", label: "Status" },
  { key: "date", label: "Publicação/Programação" },
  { key: "notification", label: "Notificação" },
];

/** PUBLICADA/PROGRAMADA nunca podem se confundir visualmente (badge + cor + data/hora distintas). */
function PublicationCell({ article }: { article: Article }): JSX.Element {
  if (article.status === "published") {
    return (
      <span className="pub-cell">
        <span className="pub-badge pub-badge--published">Publicada</span>
        <span className="pub-datetime">{formatDateTime(article.publishedAt)}</span>
      </span>
    );
  }
  if (article.status === "scheduled") {
    return (
      <span className="pub-cell">
        <span className="pub-badge pub-badge--scheduled">Programada</span>
        <span className="pub-datetime">{formatDateTime(article.scheduledAt)}</span>
      </span>
    );
  }
  return <span className="pub-cell pub-cell--muted">Sem data</span>;
}

export function MateriasList({
  articles,
  sections,
  localities,
  editions,
  total,
  page,
  pageSize,
  totalPages,
  filters,
  socialStates,
  photoCounts,
}: MateriasListProps): JSX.Element {
  // Destaques são filtrados apenas na página atual; demais filtros rodam no banco.
  const [highlightFilter, setHighlightFilter] = useState<HighlightFilter>("all");
  const [dateFrom, setDateFrom] = useState(filters.dateFrom);
  const [dateTo, setDateTo] = useState(filters.dateTo);
  // Só afeta mobile (ver CSS — no desktop o painel de filtros sempre
  // aparece, igual a antes). Fechado por padrão: a listagem aparece de
  // imediato em vez dos filtros tomarem a primeira tela inteira.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const router = useRouter();
  // Consulta atual da listagem (página, tamanho, pesquisa, filtros, ordenação): vai no link da matéria para o Voltar
  // retornar exatamente aqui.
  const listQuery = useSearchParams()?.toString() ?? "";
  // Ao voltar de uma matéria, traz para a vista a linha (ou o cartão, no celular) da matéria que estava aberta.
  useEffect(() => {
    let focusId: string | null = null;
    try {
      focusId = window.sessionStorage.getItem(ARTICLE_LIST_FOCUS_STORAGE_KEY);
      if (focusId) window.sessionStorage.removeItem(ARTICLE_LIST_FOCUS_STORAGE_KEY);
    } catch {
      return;
    }
    if (!focusId) return;
    const target = Array.from(document.querySelectorAll<HTMLElement>("[data-materia-id]"))
      .find((element) => element.dataset.materiaId === focusId && element.getClientRects().length > 0);
    target?.scrollIntoView({ block: "center" });
  }, [articles]);
  const [removing, startRemoving] = useTransition();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLFormElement | null>(null);

  // Cabeçalho da tabela travado logo abaixo da barra de filtros (que já é
  // fixa sob o menu): a altura real da barra vira --materias-toolbar-height.
  useEffect(() => {
    const toolbar = toolbarRef.current;
    const root = rootRef.current;
    if (!toolbar || !root || typeof ResizeObserver === "undefined") return;
    const update = (): void => root.style.setProperty("--materias-toolbar-height", `${toolbar.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);

  function canRemove(article: Article): boolean {
    return article.status === "draft" || article.status === "adjusting" || article.status === "scheduled";
  }

  async function handleRemove(article: Article): Promise<void> {
    const confirmed = await confirmDialog({
      title: `Remover "${article.title}"?`,
      description: "A matéria sai da listagem (fica arquivada, com registro no histórico).",
      confirmLabel: "Remover",
    });
    if (!confirmed) return;
    setRemovingId(article.id);
    startRemoving(async () => {
      const result = await removeUnpublishedArticle(article.id);
      setRemovingId(null);
      if ("error" in result) {
        notify.error("Não foi possível remover a matéria", result.error);
        return;
      }
      notify.success("Matéria removida", "Ela continua consultável no filtro Status → Arquivado.");
      router.refresh();
    });
  }

  function renderRemoveButton(article: Article): JSX.Element | null {
    if (!canRemove(article)) return null;
    return (
      <button
        type="button"
        className="materia-remove-button"
        onClick={() => handleRemove(article)}
        disabled={removing}
      >
        {removingId === article.id ? "Removendo…" : "Remover"}
      </button>
    );
  }

  const activeFilterCount = [
    filters.q.length > 0,
    filters.status !== "all",
    filters.sectionId !== "all",
    filters.localityId !== "all",
    filters.editionId !== "all",
    filters.includeArchived,
    Boolean(filters.dateField),
    filters.dateFrom.length > 0,
    filters.dateTo.length > 0,
    highlightFilter !== "all",
  ].filter(Boolean).length;

  const sectionById = useMemo(() => new Map(sections.map((section) => [section.id, section])), [sections]);
  const localityById = useMemo(() => new Map(localities.map((locality) => [locality.id, locality])), [localities]);
  const editionById = useMemo(() => new Map(editions.map((edition) => [edition.id, edition])), [editions]);

  const filtered = useMemo(
    () =>
      articles.filter((article) => {
        if (highlightFilter === "withHighlight" && article.placement.type === "none") return false;
        if (highlightFilter === "withoutHighlight" && article.placement.type !== "none") return false;
        return true;
      }),
    [articles, highlightFilter],
  );

  // A ordenação só vai na URL quando é temporária (cabeçalho clicado). Sem ela, o servidor aplica a preferência salva.
  function buildHref(
    targetPage: number,
    targetPageSize = pageSize,
    overrides: { sortBy?: MateriasSortColumn; sortDir?: SortDirection; dropSort?: boolean } = {},
  ): string {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.status !== "all") params.set("status", filters.status);
    if (filters.sectionId !== "all") params.set("section", filters.sectionId);
    if (filters.localityId !== "all") params.set("locality", filters.localityId);
    if (filters.editionId !== "all") params.set("edition", filters.editionId);
    if (filters.includeArchived) params.set("includeArchived", "1");
    if (filters.dateField) params.set("dateField", filters.dateField);
    if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
    if (filters.dateTo) params.set("dateTo", filters.dateTo);
    const explicitSort = !overrides.dropSort && (Boolean(overrides.sortBy) || filters.sortExplicit);
    if (explicitSort) {
      params.set("sortBy", overrides.sortBy ?? filters.sortBy);
      params.set("sortDir", overrides.sortDir ?? filters.sortDir);
    }
    params.set("page", String(targetPage));
    params.set("pageSize", String(targetPageSize));
    return `/sistema/editorial/materias?${params.toString()}`;
  }

  // Clique num cabeçalho ordenável: 1º clique ordena por ele (desc — mais
  // recente/maior primeiro), 2º clique inverte; sempre volta pra página 1,
  // preservando os demais filtros/pageSize (Ajuste pós-Fase 49, item 2).
  function buildSortHref(column: MateriasSortColumn): string {
    const nextDir: SortDirection = filters.sortBy === column && filters.sortDir === "desc" ? "asc" : "desc";
    return buildHref(1, pageSize, { sortBy: column, sortDir: nextDir });
  }

  function sortIndicator(column: MateriasSortColumn): string {
    if (filters.sortBy !== column) return "";
    return filters.sortDir === "asc" ? " ▲" : " ▼";
  }

  // A edição é o critério inicial, mas não é uma coluna da tabela. Exibir
  // a ordenação atual separadamente também resolve a ausência de indicação
  // no celular, onde o cabeçalho da tabela não aparece.
  const activeSortName = filters.sortBy === "edition"
    ? "Edição"
    : SORTABLE_COLUMNS.find((column) => column.key === filters.sortBy)?.label ?? "Data";
  const activeSortDirection = filters.sortDir === "asc" ? "↑" : "↓";
  const activeSortInfo = (
    <>Ordenação: <strong>{activeSortName} {activeSortDirection}</strong>
      {filters.sortExplicit
        ? <span> · temporária · <a href={buildHref(1, pageSize, { dropSort: true })}>usar padrão</a></span>
        : <span> · padrão</span>}
    </>
  );

  return (
    <div className="materias-list-root" ref={rootRef}>
      <div className="materias-filters-toggle-row">
        <button
          type="button"
          className="materias-filters-toggle"
          aria-expanded={filtersOpen}
          aria-controls="materias-filters-panel"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          {filtersOpen ? "Fechar filtros" : "Filtros"}
          {!filtersOpen && activeFilterCount > 0 ? (
            <span className="materias-filters-badge" aria-label={`${activeFilterCount} filtro(s) ativo(s)`}>
              {activeFilterCount}
            </span>
          ) : null}
        </button>
      </div>
      <div className="materias-mobile-active-order" aria-label="Ordenação atual">{activeSortInfo}</div>

      <form
        ref={toolbarRef}
        id="materias-filters-panel"
        className={`materias-toolbar-compact${filtersOpen ? " is-open" : ""}`}
        method="get"
        action="/sistema/editorial/materias"
      >
        {filters.includeArchived ? <input type="hidden" name="includeArchived" value="1" /> : null}
        {filters.sortExplicit ? (
          <>
            <input type="hidden" name="sortBy" value={filters.sortBy} />
            <input type="hidden" name="sortDir" value={filters.sortDir} />
          </>
        ) : null}
        <div className="materias-filters-compact">
          <label className="materias-search-compact">
            <span className="sr-only">Buscar</span>
            <input name="q" type="search" defaultValue={filters.q} placeholder="Buscar título, subtítulo ou referência" />
          </label>
          <select name="status" defaultValue={filters.status} aria-label="Status" title="Status">
            <option value="all">Status: todos</option>
            <option value="unpublished">Não publicadas</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>{articleStatusLabels[status]}</option>
            ))}
          </select>
          <select name="section" defaultValue={filters.sectionId} aria-label="Editoria" title="Editoria">
            <option value="all">Editoria: todas</option>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select>
          <select name="locality" defaultValue={filters.localityId} aria-label="Abrangência" title="Abrangência">
            <option value="all">Abrangência: todas</option>
            {localities.map((locality) => <option key={locality.id} value={locality.id}>{locality.name}</option>)}
          </select>
          <select name="edition" defaultValue={filters.editionId} aria-label="Edição" title="Filtrar por edição">
            <option value="all">Todas as edições</option>
            {[...editions].sort((a, b) => b.editionNumber - a.editionNumber).map((edition) =>
              <option key={edition.id} value={edition.id}>Edição {edition.editionNumber}</option>)}
          </select>
          <select name="dateField" defaultValue={filters.dateField ?? ""} aria-label="Tipo de data" title="Tipo de data">
            <option value="">Período: nenhum</option>
            {DATE_FIELD_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
          <label className="materias-date-compact">
            <span className="sr-only">De</span>
            <input type="date" name="dateFrom" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} aria-label="De" title="De" />
            {dateFrom ? <button className="materias-date-clear" type="button" onClick={() => setDateFrom("")} aria-label="Limpar data inicial" title="Limpar data inicial">×</button> : null}
          </label>
          <label className="materias-date-compact">
            <span className="sr-only">Até</span>
            <input type="date" name="dateTo" value={dateTo} onChange={(event) => setDateTo(event.target.value)} aria-label="Até" title="Até" />
            {dateTo ? <button className="materias-date-clear" type="button" onClick={() => setDateTo("")} aria-label="Limpar data final" title="Limpar data final">×</button> : null}
          </label>
          <select name="pageSize" defaultValue={String(pageSize)} aria-label="Por página" title="Por página">
            <option value="24">24/pág.</option>
            <option value="48">48/pág.</option>
            <option value="96">96/pág.</option>
          </select>
          <div className="materias-toolbar-actions">
            <button type="submit" className="cadastros-btn-primary">Aplicar</button>
            <Link className="secondary-link" href="/sistema/editorial/materias">Limpar</Link>
            <MateriasSortPreferenceButton saved={filters.savedSort} afterSaveHref={buildHref(1, pageSize, { dropSort: true })} />
          </div>
        </div>
        <div className="materias-toolbar-meta">
          <label className="materias-inline-select">
            Destaque nesta página
            <select value={highlightFilter} onChange={(event) => setHighlightFilter(event.target.value as HighlightFilter)}>
              <option value="all">Todos</option>
              <option value="withHighlight">Com destaque</option>
              <option value="withoutHighlight">Sem destaque</option>
            </select>
          </label>
          <span className="materias-count">
            Página {page} de {totalPages} · {total} matéria(s) · {filtered.length} de {articles.length} nesta página
          </span>
        </div>
      </form>

      {filtered.length === 0 ? (
        <div className="materias-empty">Nenhuma matéria encontrada com os filtros atuais.</div>
      ) : (
        <>
          <div className="materias-table-wrap">
            <table className="materias-table">
              <thead>
                <tr>
                  {SORTABLE_COLUMNS.map((column) => (
                    <th key={column.key}
                      data-col={column.key}
                      className={filters.sortBy === column.key ? "is-active-sort" : undefined}
                      aria-sort={filters.sortBy === column.key ? (filters.sortDir === "asc" ? "ascending" : "descending") : "none"}>
                      <a href={buildSortHref(column.key)} title={column.key === "photos" ? "Quantidade de fotos" : filters.sortBy === column.key ? "Ordenando por " + column.label + ". Clique para inverter." : "Ordenar por " + column.label} className={`materia-sort-link${filters.sortBy === column.key ? " is-active" : ""}`}>
                        {column.key === "photos" ? <><PhotosIcon /><span className="sr-only">{column.label}</span></> : column.label}
                        {sortIndicator(column.key)}
                      </a>
                    </th>
                  ))}
                  <th>Destaque</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((article) => {
                  const section = sectionById.get(article.sectionId);
                  const locality = localityById.get(article.localityId);
                  const edition = article.editionId ? editionById.get(article.editionId) : undefined;
                  const hasPlacement = article.placement.type !== "none";
                  return (
                    <tr key={article.id} data-materia-id={article.id}>
                      <td className="materia-reference">{article.reference}</td>
                      <td>
                        <Link className="materia-title materia-title-link" href={articleEditHref(article.id, listQuery)}>{article.urgent ? <span className="urgent-badge">Urgente</span> : null}{article.title}</Link>
                        {article.subtitle ? <span className="materia-subtitle">{article.subtitle}</span> : null}
                      </td>
                      <td className="materia-photos-cell" title="Quantidade de fotos">{photoCounts?.[article.id] ?? "—"}</td>
                      <td className="materia-edition-cell">
                        {edition ? (
                          <>
                            <span className="materia-edition-value">Edição {edition.editionNumber}</span>
                            {article.editionPageNumber ? <small>Página {article.editionPageNumber}</small> : null}
                          </>
                        ) : <span className="materia-edition-empty">Sem edição</span>}
                      </td>
                      <td>{section?.name ?? "—"}</td><td>{locality?.name ?? "—"}</td>
                      <td><span className={`status-pill status-pill--${article.status}`}>{articleStatusLabels[article.status]}</span></td>
                      <td><PublicationCell article={article} /></td>
                      <td>
                        <span className="notification-social-cell">
                          <span className={`notification-pill notification-pill--${article.notificationMode}`}>{notificationLabels[article.notificationMode]}</span>
                          <SocialShareBadge article={article} row={socialStates?.[article.id]} editHref={articleEditHref(article.id, listQuery)} />
                        </span>
                      </td>
                      <td><span className={`placement-pill${hasPlacement ? "" : " placement-pill--muted"}`}>{placementLabels[article.placement.type]}</span></td>
                      <td>{renderRemoveButton(article)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="materias-cards">
            {filtered.map((article) => {
              const section = sectionById.get(article.sectionId);
              const locality = localityById.get(article.localityId);
              const edition = article.editionId ? editionById.get(article.editionId) : undefined;
              const hasPlacement = article.placement.type !== "none";
              return (
                <li key={article.id} data-materia-id={article.id}>
                  <Link className="materia-card" href={articleEditHref(article.id, listQuery)}>
                    <div className="materia-card-head">
                      <span className={`status-pill status-pill--${article.status}`}>{articleStatusLabels[article.status]}</span>
                      <span className="materia-reference">{article.reference}</span>
                    </div>
                    <span className="materia-card-title">{article.urgent ? <span className="urgent-badge">Urgente</span> : null}{article.title}</span>
                    {article.subtitle ? <span className="materia-subtitle">{article.subtitle}</span> : null}
                    <div className="materia-card-meta">
                      <span>{edition ? `Edição ${edition.editionNumber}` : "Sem edição"}</span>
                      <span aria-hidden="true">·</span><span>{section?.name ?? "—"}</span>
                      <span aria-hidden="true">·</span><span>{locality?.name ?? "—"}</span>
                      {edition && article.editionPageNumber ? <><span aria-hidden="true">·</span><span>Página {article.editionPageNumber}</span></> : null}
                    </div>
                    <div className="materia-card-foot">
                      <PublicationCell article={article} />
                      {hasPlacement ? <span className="placement-pill">{placementLabels[article.placement.type]}</span> : null}
                      {article.notificationMode !== "none" ? <span className={`notification-pill notification-pill--${article.notificationMode}`}>{notificationLabels[article.notificationMode]}</span> : null}
                      <span className={`media-indicator${hasCoverImage(article) ? " media-indicator--cover" : ""}`}>{mediaSummary(article)}</span>
                      {photoCounts?.[article.id] !== undefined ? (
                        <span className="materia-photo-count" title="Quantidade de fotos"><PhotosIcon />{photoCounts[article.id]}</span>
                      ) : null}
                    </div>
                  </Link>
                  {canRemove(article) ? <div className="materia-card-remove">{renderRemoveButton(article)}</div> : null}
                  <div className="materia-card-social">
                    <SocialShareBadge article={article} row={socialStates?.[article.id]} editHref={articleEditHref(article.id, listQuery)} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {total > 0 ? <p className="materias-mobile-page-count" role="status">Página {page} de {totalPages} · {total.toLocaleString("pt-BR")} matérias</p> : null}
      <PaginationControls page={page} totalPages={totalPages} buildHref={buildHref} />
    </div>
  );
}
