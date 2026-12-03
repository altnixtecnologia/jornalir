import { notFound } from "next/navigation";
import { ArticleNotFoundError } from "@ir/core";
import { ModuleHeader } from "../../../../../components/admin/ModuleHeader";
import { ArticleForm } from "../../../../../features/editorial/ArticleForm";
import { articleListHref } from "../../../../../lib/editorial/articleListReturn";
import {
  getArticleService,
  getEditorialSectionService,
  getLocalityService,
  getNewspaperEditionService,
} from "../../../../../composition/editorial";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import {
  getMediaAssetsByIdsSupabase,
  listRecentMediaAssetsSupabase,
} from "../../../../../providers/supabase/mediaAssetRepository.supabase";
import { loadInstagramPanelData, loadSocialPanelData } from "../../../../../lib/social/socialPanelData.server";
import { buildInstagramCaption } from "../../../../../lib/social/instagramCaption";
import { orderInstagramPhotos } from "../../../../../lib/social/instagramSlides";
import { socialCardDescription } from "../../../../../lib/social/socialText";

// "Compartilhar agora"/"Tentar novamente" (Facebook) rodam o envio na própria ação: conferência da página, re-scrape e
// publicação, cada etapa com limite próprio de tempo (≤ 50 s no total).
export const maxDuration = 60;

export default async function MateriaEditPage(
  props: {
    params: Promise<{ id: string }>;
    searchParams?: Promise<{ aba?: string; aviso?: string; lista?: string | string[] }>;
  }
): Promise<JSX.Element> {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const supabase = createSupabaseServerClient();
  const article = await getArticleService(supabase).getById(params.id).catch((error: unknown) => {
    if (error instanceof ArticleNotFoundError) return null;
    throw error;
  });
  if (!article) notFound();

  const linkedMediaIds = article.media.map((item) => item.mediaAssetId);
  const [sections, localities, recentMedia, linkedMedia, editions, social, instagramData] = await Promise.all([
    getEditorialSectionService(supabase).list(),
    getLocalityService(supabase).list(),
    listRecentMediaAssetsSupabase(supabase, 60),
    getMediaAssetsByIdsSupabase(supabase, linkedMediaIds),
    getNewspaperEditionService(supabase).list(),
    loadSocialPanelData(supabase, article.id),
    loadInstagramPanelData(supabase, article.id),
  ]);

  // Sempre mantém disponíveis as mídias já vinculadas à matéria, mesmo que
  // sejam antigas e estejam fora das 60 mais recentes da biblioteca.
  const mediaById = new Map([...linkedMedia, ...recentMedia].map((asset) => [asset.id, asset]));
  const mediaAssets = [...mediaById.values()];

  // Cartão do Facebook = tags Open Graph da matéria no portal (título, mesma descrição do portal e capa).
  const coverId = article.media.find((item) => item.role === "cover")?.mediaAssetId;
  const cover = coverId ? mediaById.get(coverId) : undefined;
  const socialCard = {
    title: article.title,
    description: socialCardDescription(article.subtitle, article.body),
    image: cover?.url ? { url: cover.url, alt: cover.altText || article.title } : null,
  };

  // Instagram: fotos da matéria (capa + galeria, sem repetir) e legenda automática — só dados, nenhuma imagem processada.
  const instagram = {
    ...instagramData,
    photos: orderInstagramPhotos(article.media.map((item) => ({
      mediaId: item.mediaAssetId, role: item.role, sortOrder: item.order,
      url: mediaById.get(item.mediaAssetId)?.url ?? null, alt: mediaById.get(item.mediaAssetId)?.altText ?? null,
    }))),
    autoCaption: buildInstagramCaption({ title: article.title, subtitle: article.subtitle, body: article.body }),
  };

  const initialTab =
    searchParams?.aba === "imagens" || searchParams?.aba === "publicacao"
      ? searchParams.aba
      : "conteudo";

  return (
    <>
      <ModuleHeader
        eyebrow="EDITORIAL / MATÉRIAS"
        title={article.title}
        description={`${article.reference} · edite os campos e escolha uma das ações de publicação.`}
      />
      {searchParams?.aviso === "pauta-nao-vinculada" ? (
        <p role="alert" className="form-error">
          A matéria foi salva, mas o vínculo com a pauta não foi confirmado.
          Não crie outra matéria para esta pauta. Confirme o vínculo com a equipe editorial.
        </p>
      ) : null}
      <ArticleForm
        // Remonta depois de salvar (o servidor devolve a matéria atualizada): o "sem alterações" volta a valer e o
        // Voltar não pede para "sair sem salvar" o que acabou de ser salvo.
        key={article.updatedAt}
        mode="edit"
        listReturnHref={typeof searchParams?.lista === "string" ? articleListHref(searchParams.lista) : undefined}
        article={article}
        sections={sections}
        localities={localities}
        mediaAssets={mediaAssets}
        editions={editions}
        initialTab={initialTab}
        social={{ ...social, card: socialCard, instagram }}
      />
    </>
  );
}
