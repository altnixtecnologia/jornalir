import type { Metadata } from "next";
import Link from "../../../../components/site/PortalLink";
import { cache } from "react";
import { notFound } from "next/navigation";
import { formatDateBR, formatEditorialDateTimeBR, isEditoriallyEdited } from "../../../../components/site/date";
import { AdSlotColumn } from "../../../../components/site/AdSlotColumn";
import { AdSlotPairRow } from "../../../../components/site/AdSlotPairRow";
import type { AdSlot } from "../../../../components/site/adSlots";
import { GlobalAdRotation } from "../../../../components/site/GlobalAdRotation";
import { buildSponsorPool, buildSponsorPositions } from "../../../../components/site/sponsorConveyor";
import { ArticleMediaViewer } from "../../../../components/site/ArticleMediaViewer";
import { ArticleCopyNotice } from "../../../../components/site/ArticleCopyNotice";
import { ArticleShareActions } from "../../../../components/site/ArticleShareActions";
import { PublicReadAlsoCard } from "../../../../components/site/public/PublicReadAlsoCard";
import { SiteHeader } from "../../../../components/site/SiteHeader";
import { estimateReadingMinutes, readingTimeLabel } from "../../../../components/site/readingTime";
import { buildNewsArticleJsonLd, serializeJsonLd } from "../../../../lib/public/articleJsonLd";
import { siteBaseUrl } from "../../../../lib/public/portalFeeds";
import { getCachedArticle, getCachedReadAlso, getCachedSiteAds } from "../../../../lib/public/cachedPublicContent";

// Módulo 1 (cache inteligente): ISR por matéria. Publicar/editar/despublicar/arquivar/trocar fotos avisa o portal
// (tag pub:articles) e renova na hora; a matéria que vira pública pelo pg_cron (agendamento, Fase 30) aparece pelo
// aviso do banco ou, no máximo, pela expiração de segurança de 60 s. Só lê a view public_articles (status published):
// rascunho/programada nunca entram no cache.
export const revalidate = 60;
// Nenhuma matéria é gerada no build: cada uma entra no cache no primeiro acesso (ISR sob demanda). Sem esta função,
// o Next trata a rota dinâmica como renderização a cada requisição.
export const dynamicParams = true;
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

// Mesma leitura para a página e suas tags de compartilhamento.
const loadArticle = cache(getCachedArticle);

function getArticleDescription(subtitle: string | undefined, body: string): string {
  // Remove marcação HTML antes de usar texto em metadados. Jamais inserir HTML cru.
  const text = (subtitle || body).replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim();
  return text.slice(0, 190) || "Notícias e informações do Informativo Regional.";
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const article = await loadArticle(slug);
  if (!article) return { title: "Matéria não encontrada | Informativo Regional", robots: { index: false } };
  const description = getArticleDescription(article.subtitle, article.body);
  const canonical = `/noticias/${encodeURIComponent(article.slug)}`;
  const image = article.cover?.url
    ? [{
      url: article.cover.url,
      alt: article.cover.altText || article.title,
      // og:image:width/height: a Meta recomenda as dimensões para a imagem aparecer já no primeiro compartilhamento.
      ...(article.cover.width && article.cover.height ? { width: article.cover.width, height: article.cover.height } : {}),
    }]
    : undefined;
  return {
    title: `${article.title} | Informativo Regional`,
    description,
    alternates: { canonical },
    openGraph: {
      type: "article", url: canonical, siteName: "Informativo Regional",
      title: article.title, description,
      publishedTime: article.publishedAt,
      ...(isEditoriallyEdited(article.publishedAt, article.editedAt) ? { modifiedTime: article.editedAt } : {}),
      ...(image ? { images: image } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: article.title, description,
      ...(image ? { images: image } : {}),
    },
  };
}

export default async function NoticiaDetalhePage({ params }: { params: Promise<{ slug: string }> }): Promise<JSX.Element> {
  const { slug } = await params;
  const current = await loadArticle(slug);
  if (!current) notFound();

  const [readAlso, siteAds] = await Promise.all([getCachedReadAlso(current, 4), getCachedSiteAds()]);
  const readMinutes = estimateReadingMinutes(current.body);
  const hasEditorialEdit = isEditoriallyEdited(current.publishedAt, current.editedAt);
  const galleryImages = current.gallery.map((item) => ({ url: item.url, caption: item.caption, credit: item.credit }));

  // Mesma esteira única da página inicial (antes, aqui cada posição ficava
  // presa na 1ª imagem do grupo — metade dos patrocinadores nunca aparecia).
  const sponsorPool = buildSponsorPool(siteAds.mediaBySlot);
  const adSlots: AdSlot[] = buildSponsorPositions(sponsorPool);
  const leftAdSlots = [adSlots[0], adSlots[2], adSlots[4]];
  const rightAdSlots = [adSlots[1], adSlots[3], adSlots[5]];
  const mobilePair: [AdSlot, AdSlot] = [adSlots[0], adSlots[1]];

  return (
    <main className="min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildNewsArticleJsonLd(current, siteBaseUrl())) }} />
      <SiteHeader active="noticias" />

      <article className="site-shell py-7">
        <GlobalAdRotation positions={adSlots} pool={sponsorPool}>
        <div className="grid grid-cols-1 gap-10 xl:grid-cols-[170px_minmax(0,1fr)_170px] 2xl:grid-cols-[200px_minmax(0,1fr)_200px] xl:items-start">
          <div className="hidden xl:block">
            <AdSlotColumn slots={leftAdSlots} side="left" />
          </div>

          <div className="min-w-0">
            <Link
              href={current.sectionSlug ? `/editoria/${current.sectionSlug}` : "/noticias"}
              className="back-link mb-5 inline-flex items-center gap-1.5"
            >
              <span aria-hidden="true">←</span> Voltar para {current.sectionSlug ? current.sectionName : "Notícias"}
            </Link>

            {/* Revisão de largura de leitura: título/subtítulo/metadados/corpo
                agora vivem na MESMA coluna (max-w-3xl) — antes o título ficava
                fora, podendo se esticar mais largo que o resto do texto em
                telas largas (xl/2xl), quebrando a leitura em dois larguras
                diferentes. */}
            <div className="mx-auto w-full max-w-3xl" data-copy-notice>
              <ArticleCopyNotice />
              <p className="kicker">{current.sectionName}</p>
              <h1 className="article-title mt-3 font-editorial text-[clamp(28px,4.6vw,52px)] font-bold leading-[1.08] text-[color:var(--site-text)]">
                {current.title}
              </h1>
              {current.subtitle ? (
                <p className="mt-4 text-lg leading-snug text-[color:var(--site-muted)] md:text-xl">{current.subtitle}</p>
              ) : null}
              <p className="article-meta mt-3">
                {hasEditorialEdit ? readingTimeLabel(readMinutes) : `${formatDateBR(current.publishedAt)} · ${readingTimeLabel(readMinutes)}`}
                {current.localityName ? ` · ${current.localityName}` : ""}
                {current.urgent ? " · Urgente" : ""}
              </p>
              {hasEditorialEdit && current.editedAt ? (
                <p className="mt-1 text-[11px] italic leading-relaxed tracking-[0.01em] text-slate-400 sm:text-xs">
                  <time dateTime={current.publishedAt}>Publicado em {formatEditorialDateTimeBR(current.publishedAt)}</time>
                  {" · "}
                  <time dateTime={current.editedAt}>Editado em {formatEditorialDateTimeBR(current.editedAt)}</time>
                </p>
              ) : null}
              <ArticleShareActions title={current.title} slug={current.slug} />

              <ArticleMediaViewer
                cover={current.cover ? { url: current.cover.url, caption: current.cover.caption, credit: current.cover.credit } : undefined}
                coverCredit={current.cover?.credit}
                gallery={galleryImages}
                bodyHtml={current.body}
              />
              {current.sourceUrl ? (
                <p className="mt-5 text-sm text-[color:var(--site-muted)]">
                  Fonte: <a href={current.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2 hover:text-[color:var(--site-text)]">Confira a publicação original</a>
                </p>
              ) : null}

              <div className="mt-10 xl:hidden">
                <AdSlotPairRow slots={mobilePair} />
              </div>
            </div>
          </div>

          <div className="hidden xl:block">
            <AdSlotColumn slots={rightAdSlots} side="right" />
          </div>
        </div>
        </GlobalAdRotation>
      </article>

      {readAlso.length > 0 ? (
        <section className="site-shell pb-14">
          <hr className="divider mb-8" />
          <div className="section-head">
            <h2>Leia também</h2>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
            {readAlso.map((item) => (
              <PublicReadAlsoCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
