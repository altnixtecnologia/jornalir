"use client";

import Link from "../../../../components/site/PortalLink";
import { useMemo, useRef, useState } from "react";
import { useEffect, type MouseEvent } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import { SiteHeader } from "../../../../components/site/SiteHeader";
import { calameoEditions } from "../../../../components/site/calameoEditions";
import {mergeNewspaperEditions} from "../../../../lib/public/jornalOnlineEditionMerge";

const FlipbookReader = dynamic(
  () => import("../../../../components/site/FlipbookReader").then((m) => m.FlipbookReader),
  { ssr: false }
);

const MobilePdfReader = dynamic(
  () => import("../../../../components/site/MobilePdfReader").then((m) => m.MobilePdfReader),
  { ssr: false }
);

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

export default function JornalOnlineReaderPage(): JSX.Element {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const [zoom, setZoom] = useState(100);
  const [remoteEditions, setRemoteEditions] = useState<OnlineEdition[]>([]);
  const [remoteStatus, setRemoteStatus] = useState<"loading" | "ready" | "error">("loading");
  const [isMobile, setIsMobile] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const frameWrapRef = useRef<HTMLDivElement | null>(null);
  const fullscreenHistoryEntryRef = useRef(false);
  const readerFullscreen = isFullscreen || fallbackFullscreen;

  useEffect(() => {
    void (async () => {
      try {
        // P1 (04/12/2026): edição do acervo R2 (id UUID) busca só ela mesma — sem a lista inteira e sem a pasta do
        // Drive. Qualquer falha cai no caminho anterior, completo.
        if (/^[0-9a-f-]{8,64}$/i.test(id)) {
          const response = await fetch(`/api/jornal-online/editions?id=${encodeURIComponent(id)}`, { cache: "no-store" });
          const single = await response.json().catch(() => null);
          if (single?.ok && Array.isArray(single.items) && single.items.length === 1) {
            setRemoteEditions(single.items as OnlineEdition[]);
            setRemoteStatus("ready");
            return;
          }
          // UUID é edição oficial. Não fazer uma segunda carga de todo o
          // acervo/Drive quando o serviço direto estiver indisponível.
          setRemoteStatus(response.status === 404 ? "ready" : "error");
          return;
        }
        const [archiveResult, driveResult] = await Promise.allSettled([
          fetch("/api/jornal-online/editions", { cache: "no-store" }).then((response) => response.json()),
          fetch("/api/jornal-online/drive", { cache: "no-store" }).then((response) => response.json()),
        ]);

        const archiveItems =
          archiveResult.status === "fulfilled" &&
          archiveResult.value?.ok &&
          Array.isArray(archiveResult.value.items)
            ? (archiveResult.value.items as OnlineEdition[])
            : [];
        const driveItems =
          driveResult.status === "fulfilled" &&
          driveResult.value?.ok &&
          Array.isArray(driveResult.value.items)
            ? (driveResult.value.items as OnlineEdition[])
            : [];

        setRemoteEditions(mergeNewspaperEditions(archiveItems,driveItems,
          calameoEditions.map(item=>({...item}))));
        const archiveOk=archiveResult.status==="fulfilled"&&archiveResult.value?.ok===true;
        const driveOk=driveResult.status==="fulfilled"&&driveResult.value?.ok===true;
        setRemoteStatus(archiveOk||driveOk?"ready":"error");
      } catch {
        setRemoteStatus("error");
      }
    })();
  }, [id]);

  useEffect(() => {
    const onResize = (): void => setIsMobile(window.innerWidth < 900);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onScroll = (): void => setShowScrollTop(window.scrollY > 280);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onFullscreenChange = (): void => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      // Android pode sair do fullscreen nativo pelo botão Voltar.
      // Nesse caso, consumimos a entrada temporária do histórico também.
      if (!active && fullscreenHistoryEntryRef.current && window.history.state?.__irPdfFullscreen) {
        fullscreenHistoryEntryRef.current = false;
        window.history.back();
      }
    };
    const onPopState = (): void => {
      // Entrada de histórico própria do leitor: Voltar sai da tela cheia,
      // sem abandonar o Jornal Online nem fechar o aplicativo Capacitor.
      if (!fullscreenHistoryEntryRef.current) return;
      fullscreenHistoryEntryRef.current = false;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      setFallbackFullscreen(false);
      setIsFullscreen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" && event.key !== "Backspace") return;
      if (!document.fullscreenElement && !fullscreenHistoryEntryRef.current) return;
      event.preventDefault();
      void closeReaderFullscreen();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!fallbackFullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [fallbackFullscreen]);

  const edition = useMemo<OnlineEdition | undefined>(() => {
    const remote = remoteEditions.find((item) => item.id === id);
    if (remote) return remote;
    const legacy = calameoEditions.find((item) => item.id === id);
    return legacy ? { ...legacy } : undefined;
  }, [remoteEditions, id]);

  // Edições do banco/R2 e do Drive chegam de forma assíncrona. Enquanto
  // as duas fontes remotas não terminarem, não tratamos a ausência como 404.
  const isDriveId = id.startsWith("drive-");
  const editionPending = !edition && remoteStatus === "loading";
  const editionLoadError = !edition && remoteStatus === "error";

  // "Abrir PDF" sempre prefere sourceUrl quando ele existe; para as edições
  // do fallback local (todas com sourceUrl no Calaméo), isso faz "Abrir PDF"
  // e "Fonte Calaméo" apontarem para o mesmo destino. Nesse caso, mostramos
  // só um botão (rotulado como a fonte real) em vez de duplicar a ação.
  const hasCalameoSource =
    Boolean(edition?.sourceUrl) &&
    !edition?.id.startsWith("drive-") &&
    !edition?.archiveProvider;

  const legacyDriveReader = isDriveId || edition?.archiveProvider === "drive";
  const pdfRenderUrl = edition?.pdfPath ?? "";
  function handleBackClick(event: MouseEvent<HTMLAnchorElement>): void {
    if (document.fullscreenElement || fallbackFullscreen) {
      event.preventDefault();
      void closeReaderFullscreen();
    }
  }

  async function closeReaderFullscreen(): Promise<void> {
    // Primeiro desarmar a entrada de histórico; a saída nativa gera outro
    // fullscreenchange, que não deve disparar um segundo history.back().
    const hadHistoryEntry = fullscreenHistoryEntryRef.current;
    fullscreenHistoryEntryRef.current = false;
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { /* Segue com o modo normal. */ }
    }
    setFallbackFullscreen(false);
    setIsFullscreen(false);
    if (hadHistoryEntry && window.history.state?.__irPdfFullscreen) window.history.back();
  }

  async function toggleFullscreen(): Promise<void> {
    if (readerFullscreen || document.fullscreenElement) {
      await closeReaderFullscreen();
      return;
    }
    const el = frameWrapRef.current;
    if (!el) return;
    // Voltar físico do Android sempre tem uma entrada para consumir antes
    // de sair da página. Funciona tanto no fullscreen nativo quanto no CSS.
    window.history.pushState({ ...window.history.state, __irPdfFullscreen: true }, "", window.location.href);
    fullscreenHistoryEntryRef.current = true;
    try {
      await el.requestFullscreen();
      setIsFullscreen(true);
    } catch {
      // Alguns WebViews não suportam a API nativa. Em vez de abrir um PDF
      // em outra janela sem saída, usamos um overlay com o mesmo botão Sair.
      setFallbackFullscreen(true);
    }
  }

  function zoomOut(): void {
    setZoom((z) => Math.max(50, z - 10));
  }

  function zoomIn(): void {
    setZoom((z) => Math.min(220, z + 10));
  }

  function resetZoom(): void {
    setZoom(100);
  }

  const secondaryButtonClass =
    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition hover:bg-[color:var(--site-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
  const secondaryButtonStyle = { borderColor: "var(--site-line)", color: "var(--site-text)" };
  const primaryButtonClass =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
  const primaryButtonStyle = { background: "var(--brand-navy)" };
  const zoomButtonClass =
    "inline-flex h-9 min-w-[2.25rem] items-center justify-center rounded-md px-2 text-sm font-semibold transition hover:bg-[color:var(--site-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

  if (!edition) {
    if (editionPending) {
      return (
        <main className="min-h-screen" style={{ background: "var(--site-bg)" }}>
          <SiteHeader />
          <section className="site-shell py-7">
            <p className="animate-pulse text-sm" style={{ color: "var(--site-muted)" }}>
              Carregando edição...
            </p>
          </section>
        </main>
      );
    }

    if (editionLoadError) {
      return (
        <main className="min-h-screen" style={{ background: "var(--site-bg)" }}>
          <SiteHeader />
          <section className="site-shell py-7">
            <h1 className="font-editorial text-4xl">Não foi possível carregar esta edição</h1>
            <p className="mt-2 text-sm" style={{ color: "var(--site-muted)" }}>
              Tente novamente em alguns instantes.
            </p>
            <Link href="/jornal-online" className={`mt-4 ${primaryButtonClass}`} style={primaryButtonStyle}>
              Voltar ao acervo
            </Link>
          </section>
        </main>
      );
    }

    return (
      <main className="min-h-screen" style={{ background: "var(--site-bg)" }}>
        <SiteHeader />
        <section className="site-shell py-7">
          <h1 className="font-editorial text-4xl">Edição não encontrada</h1>
          <Link href="/jornal-online" className={`mt-4 ${primaryButtonClass}`} style={primaryButtonStyle}>
            Voltar ao acervo
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen" style={{ background: "var(--site-bg)" }}>
      <SiteHeader />
      <section className="site-shell py-5">
        <div
          className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
          style={{ borderColor: "var(--site-line)", background: "var(--site-surface)" }}
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--site-muted)" }}>
              {edition.category}
            </p>
            <h1 className="font-editorial text-2xl">{edition.title}</h1>
            <p className="text-sm" style={{ color: "var(--site-muted)" }}>{edition.dateLabel}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/jornal-online" onClick={handleBackClick} className={secondaryButtonClass} style={secondaryButtonStyle}>
              Voltar ao acervo
            </Link>
            {hasCalameoSource ? (
              <Link
                href={edition.sourceUrl as string}
                target="_blank"
                rel="noopener noreferrer"
                className={secondaryButtonClass}
                style={secondaryButtonStyle}
                aria-label="Abrir fonte original no Calaméo (nova aba)"
              >
                Fonte Calaméo
              </Link>
            ) : (
              <Link
                href={edition.sourceUrl ?? edition.pdfPath}
                target="_blank"
                rel="noopener noreferrer"
                className={secondaryButtonClass}
                style={secondaryButtonStyle}
              >
                Abrir PDF
              </Link>
            )}
            {edition.archiveProvider === "r2" ? (
              <Link
                href={`${edition.pdfPath}?download=1`}
                className={secondaryButtonClass}
                style={secondaryButtonStyle}
              >
                Baixar PDF
              </Link>
            ) : null}
            <button
              type="button"
              onClick={toggleFullscreen}
              className={primaryButtonClass}
              style={primaryButtonStyle}
              aria-pressed={readerFullscreen}
            >
              {readerFullscreen ? "Sair da tela cheia" : "Tela cheia"}
            </button>
          </div>
        </div>

        {legacyDriveReader ? (
          <p className="mb-3 text-center text-xs" style={{ color: "var(--site-muted)" }}>
            Acervo histórico carregado diretamente pelo visualizador do Google Drive, sem transportar o PDF pela Vercel.
          </p>
        ) : isMobile ? (
          <p className="mb-3 text-center text-xs" style={{ color: "var(--site-muted)" }}>
            Leitura vertical com páginas carregadas conforme você avança. Use pinça ou os controles para ampliar.
          </p>
        ) : (
          <div
            className="mb-3 flex w-fit flex-wrap items-center justify-center gap-1 rounded-lg border p-1"
            style={{ borderColor: "var(--site-line)", background: "var(--site-surface)" }}
            role="group"
            aria-label="Controles de zoom"
          >
            <button type="button" onClick={zoomOut} className={zoomButtonClass} aria-label="Diminuir zoom" title="Diminuir zoom">
              −
            </button>
            <span className="min-w-[3.5rem] px-1 text-center text-sm font-semibold" aria-live="polite">
              {zoom}%
            </span>
            <button type="button" onClick={zoomIn} className={zoomButtonClass} aria-label="Aumentar zoom" title="Aumentar zoom">
              +
            </button>
            <button type="button" onClick={resetZoom} className={`${zoomButtonClass} px-3`} title="Voltar ao tamanho inicial">
              Tamanho inicial
            </button>
          </div>
        )}

        <div
          ref={frameWrapRef}
          // A saída fica DENTRO do elemento fullscreen. Antes estava fora,
          // invisível quando a WebView expandia o PDF.
          className={readerFullscreen ? "fixed inset-0 z-[100] overflow-hidden" : isMobile ? "-mx-4" : undefined}
          style={readerFullscreen ? {
            height: "100dvh",
            width: "100vw",
            background: "#e5e7eb",
            display: "flex",
            flexDirection: "column",
            paddingTop: "calc(54px + env(safe-area-inset-top, 0px))",
          } : undefined}
        >
          {readerFullscreen ? (
            <button
              type="button"
              onClick={() => void closeReaderFullscreen()}
              aria-label="Sair da tela cheia e continuar no Jornal Online"
              className="absolute right-3 z-[110] rounded-full px-4 py-2 text-sm font-bold text-white shadow-lg"
              style={{ top: "calc(8px + env(safe-area-inset-top, 0px))", background: "var(--brand-navy)" }}
            >
              × Sair da tela cheia
            </button>
          ) : null}
          {!pdfRenderUrl ? (
            <div className="rounded-xl border p-6 text-center text-sm" style={{ borderColor: "var(--site-line)", color: "var(--site-muted)" }}>
              O arquivo desta edição não está disponível para leitura.
            </div>
          ) : legacyDriveReader ? (
            <iframe
              src={pdfRenderUrl}
              title={`Leitura de ${edition.title}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              allowFullScreen
              className="min-h-[75vh] w-full flex-1 border-0"
            />
          ) : isMobile ? (
            <MobilePdfReader pdfUrl={pdfRenderUrl} title={edition.title} fullscreen={readerFullscreen} />
          ) : (
            <FlipbookReader pdfUrl={pdfRenderUrl} title={edition.title} zoomPercent={zoom} />
          )}
        </div>
        <p className="mt-2 text-center text-xs" style={{ color: "var(--site-muted)" }}>
          {legacyDriveReader
            ? "O arquivo histórico é entregue diretamente pelo Google Drive ao dispositivo."
            : isMobile
              ? "No celular, role verticalmente; as páginas são carregadas sob demanda."
              : "No desktop, deslize/clique para virar as páginas."}
        </p>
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
