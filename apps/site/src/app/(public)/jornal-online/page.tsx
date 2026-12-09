"use client";

import Link from "../../../components/site/PortalLink";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "../../../components/site/SiteHeader";
import { calameoEditions } from "../../../components/site/calameoEditions";
import {mergeNewspaperEditions} from "../../../lib/public/jornalOnlineEditionMerge";

interface OnlineEdition {
  id: string;
  title: string;
  dateLabel: string;
  category: string;
  pdfPath: string;
  sourceUrl?: string;
  coverUrl?: string;
  pageCount?: number;
  archiveProvider?: string;
}

interface ArchivePagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

const FIRST_PAGE: ArchivePagination = { page: 1, pageSize: 24, total: 0, totalPages: 1, hasMore: false };

export default function JornalOnlinePage(): JSX.Element {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [remoteEditions, setRemoteEditions] = useState<OnlineEdition[]>([]);
  const [remoteLoaded, setRemoteLoaded] = useState(false);
  const [officialMode, setOfficialMode] = useState(true);
  const [legacyLoaded, setLegacyLoaded] = useState(false);
  const [legacyCount, setLegacyCount] = useState(0);
  const [pagination, setPagination] = useState<ArchivePagination>(FIRST_PAGE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sourceLabel, setSourceLabel] = useState("Carregando…");
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    setRemoteLoaded(false);
    void (async () => {
      try {
        const params = new URLSearchParams({ page: "1", pageSize: "24" });
        if (debouncedQuery) params.set("q", debouncedQuery);
        const result = await fetch(`/api/jornal-online/editions?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        }).then((response) => response.json());
        if (controller.signal.aborted) return;
        if (!result?.ok || !Array.isArray(result.items) || !result.pagination) throw new Error("official-unavailable");
        let items = result.items as OnlineEdition[];
        const nextPagination = result.pagination as ArchivePagination;
        if (debouncedQuery) {
          const drive = await fetch("/api/jornal-online/drive", { cache: "no-store", signal: controller.signal })
            .then((response) => response.json())
            .catch(() => null);
          if (controller.signal.aborted) return;
          const legacy = drive?.ok && Array.isArray(drive.items) ? drive.items as OnlineEdition[] : [];
          const search = debouncedQuery.toLocaleLowerCase("pt-BR");
          const matches = (edition: OnlineEdition): boolean =>
            `${edition.title} ${edition.category} ${edition.dateLabel}`.toLocaleLowerCase("pt-BR").includes(search);
          const historical = mergeNewspaperEditions([], legacy, calameoEditions.map((edition) => ({ ...edition }))).filter(matches);
          items = mergeNewspaperEditions(items, historical, []);
          setLegacyCount(Math.max(0, items.length - (result.items as OnlineEdition[]).length));
          setLegacyLoaded(true);
        } else {
          setLegacyCount(0);
          setLegacyLoaded(false);
        }
        setRemoteEditions(items);
        setPagination(nextPagination);
        setOfficialMode(true);
        setSourceLabel("Acervo oficial");
      } catch {
        if (controller.signal.aborted) return;
        const drive = await fetch("/api/jornal-online/drive", { cache: "no-store", signal: controller.signal })
          .then((response) => response.json())
          .catch(() => null);
        if (controller.signal.aborted) return;
        const legacy = drive?.ok && Array.isArray(drive.items) ? drive.items as OnlineEdition[] : [];
        setRemoteEditions(mergeNewspaperEditions([], legacy, calameoEditions.map((edition) => ({ ...edition }))));
        setPagination(FIRST_PAGE);
        setOfficialMode(false);
        setLegacyCount(0);
        setLegacyLoaded(true);
        setSourceLabel(legacy.length ? "Acervo histórico" : "Acervo local");
      } finally {
        if (!controller.signal.aborted) setRemoteLoaded(true);
      }
    })();
    return () => controller.abort();
  }, [debouncedQuery]);

  async function loadMore(): Promise<void> {
    if (!officialMode || (legacyLoaded && !pagination.hasMore) || loadingMore) return;
    setLoadingMore(true);
    try {
      if (!pagination.hasMore) {
        const drive = await fetch("/api/jornal-online/drive", { cache: "no-store" })
          .then((response) => response.json())
          .catch(() => null);
        const legacy = drive?.ok && Array.isArray(drive.items) ? drive.items as OnlineEdition[] : [];
        const merged = mergeNewspaperEditions(remoteEditions, legacy, calameoEditions.map((edition) => ({ ...edition })));
        setLegacyCount(Math.max(0, merged.length - remoteEditions.length));
        setRemoteEditions(merged);
        setLegacyLoaded(true);
        setSourceLabel("Acervo oficial + histórico");
        return;
      }
      const params = new URLSearchParams({ page: String(pagination.page + 1), pageSize: String(pagination.pageSize) });
      if (debouncedQuery) params.set("q", debouncedQuery);
      const result = await fetch(`/api/jornal-online/editions?${params}`, { cache: "no-store" }).then((response) => response.json());
      if (!result?.ok || !Array.isArray(result.items) || !result.pagination) return;
      setRemoteEditions((current) => {
        const known = new Set(current.map((item) => item.id));
        return [...current, ...(result.items as OnlineEdition[]).filter((item) => !known.has(item.id))];
      });
      setPagination(result.pagination as ArchivePagination);
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    const onScroll = (): void => {
      setShowScrollTop(window.scrollY > 320);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const editions = useMemo(() => {
    if (officialMode) return remoteEditions;
    const q = query.trim().toLowerCase();
    if (!q) return remoteEditions;
    return remoteEditions.filter((edition) => {
      return `${edition.title} ${edition.category} ${edition.dateLabel}`.toLowerCase().includes(q);
    });
  }, [officialMode, query, remoteEditions]);

  return (
    <main className="min-h-screen" style={{ background: "var(--site-bg)" }}>
      <SiteHeader />
      <section className="site-shell py-5 md:py-7">
        <div
          className="rounded-2xl border p-4 shadow-sm md:p-5"
          style={{ borderColor: "var(--site-line)", background: "var(--site-surface)" }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="font-editorial text-2xl md:text-4xl">Jornal Online</h1>
            <p className="text-xs" style={{ color: "var(--site-muted)" }}>
              {remoteLoaded ? sourceLabel : "Carregando…"}
            </p>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_auto]">
            <label
              className="group flex items-center gap-2 rounded-xl border px-3 py-2.5 focus-within:border-[color:var(--brand-red)]"
              style={{ borderColor: "var(--site-line)", background: "var(--site-surface)" }}
            >
              <span className="text-base" style={{ color: "var(--site-muted)" }}>🔎</span>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar edição por número, título ou categoria"
                className="w-full bg-transparent text-sm outline-none placeholder:text-[color:var(--site-muted)]"
              />
            </label>
          </div>

          <p className="mt-3 text-xs font-medium" style={{ color: "var(--site-muted)" }}>
            {officialMode ? pagination.total + legacyCount : editions.length} edição(ões) encontrada(s)
          </p>
        </div>

        {editions.length === 0 ? (
          <div
            className="mt-6 rounded-xl border p-6 text-center"
            style={{ borderColor: "var(--site-line)", background: "var(--site-surface)" }}
          >
            <h2 className="text-xl font-semibold">Nenhuma edição encontrada</h2>
            <p className="mt-2 text-sm" style={{ color: "var(--site-muted)" }}>Tente outro termo de busca.</p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {editions.map((edition) => (
              <article
                key={edition.id}
                className="rounded-xl border p-4"
                style={{ borderColor: "var(--site-line)", background: "var(--site-surface)" }}
              >
                <div
                  className="mb-3 overflow-hidden rounded-lg border"
                  style={{ borderColor: "var(--site-line)", background: "var(--site-bg)" }}
                >
                  <div className="group relative aspect-[3/4] w-full overflow-hidden">
                    <Link href={`/jornal-online/${edition.id}`} aria-label={`Ler ${edition.title}`} className="absolute inset-0 z-10">
                      <span className="sr-only">Ler {edition.title}</span>
                    </Link>
                    {edition.coverUrl ? (
                      <img
                        src={edition.coverUrl}
                        alt={`Capa da ${edition.title}`}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        decoding="async"
                        sizes="(min-width: 1024px) 25vw, (min-width: 768px) 50vw, 100vw"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center"
                        style={{ background: "var(--brand-navy)" }}
                        aria-hidden="true"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="h-10 w-10 text-white/80"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        >
                          <path d="M6 2.5h9l3 3V21a0.5.5 0 0 1-.5.5h-11A0.5.5 0 0 1 6 21V3a0.5.5 0 0 1 .5-.5Z" />
                          <path d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5" />
                        </svg>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                          Informativo Regional
                        </p>
                        <p className="line-clamp-2 text-sm font-semibold text-white">{edition.title}</p>
                      </div>
                    )}
                    {/* Botões sobrepostos na capa (clicar na capa também abre a edição) —
                        scrim escuro + contorno/sombra garantem contraste em qualquer cor de capa. */}
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center gap-2 p-2.5"
                      style={{ background: "linear-gradient(to top, rgba(0,0,0,.72), rgba(0,0,0,0) 85%)" }}
                    >
                      <Link
                        href={`/jornal-online/${edition.id}`}
                        className="pointer-events-auto rounded-md px-2.5 py-1.5 text-xs font-bold text-white shadow-[0_1px_3px_rgba(0,0,0,.6)] ring-1 ring-white/40"
                        style={{ background: "var(--brand-navy)" }}
                      >
                        Ler edição
                      </Link>
                      {edition.sourceUrl ?? edition.pdfPath ? (
                        <Link
                          href={(edition.sourceUrl ?? edition.pdfPath) as string}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pointer-events-auto rounded-md bg-white/90 px-2.5 py-1.5 text-xs font-bold text-black shadow-[0_1px_3px_rgba(0,0,0,.6)] ring-1 ring-black/10"
                        >
                          PDF
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </div>
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--site-muted)" }}>
                  {edition.category}
                </p>
                <h3 className="mt-1 text-base font-semibold">{edition.title}</h3>
                <p className="mt-1 text-sm" style={{ color: "var(--site-muted)" }}>{edition.dateLabel}</p>
              </article>
            ))}
          </div>
        )}
        {officialMode && (pagination.hasMore || !legacyLoaded) ? (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: "var(--brand-navy)" }}
            >
              {loadingMore ? "Carregando…" : pagination.hasMore ? "Carregar mais edições" : "Carregar acervo histórico"}
            </button>
          </div>
        ) : null}
      </section>

      {showScrollTop ? (
        <button
          type="button"
          aria-label="Voltar ao topo"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="fixed bottom-5 right-5 z-40 inline-flex h-11 w-11 items-center justify-center rounded-full text-xl font-bold text-white shadow-lg transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ background: "var(--brand-navy)" }}
        >
          ↑
        </button>
      ) : null}
    </main>
  );
}
