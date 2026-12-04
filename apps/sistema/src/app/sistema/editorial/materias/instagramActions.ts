"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { createSupabaseAdminClient, hasServiceRoleKey } from "../../../../lib/supabase/admin";
import { checkModuleAction } from "../../../../lib/permissions/checkModuleAction";
import { instagramIntegrationConfigStatus, loadInstagramPhotos } from "../../../../lib/social/instagramRunner.server";
import { INSTAGRAM_CAPTION_MAX } from "../../../../lib/social/instagramCaption";
import { applyInstagramSelection, defaultInstagramSelection, planInstagramSlides } from "../../../../lib/social/instagramSlides";
import type { SocialActionResult } from "./socialActions";

const LIST_PATH = "/sistema/editorial/materias";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function failure(error: { code?: string; message?: string } | null): SocialActionResult {
  const code = error?.code ?? "";
  if (code === "PGRST202" || code === "42883") return { ok: false, notInstalled: true, error: "O compartilhamento no Instagram ainda não foi instalado no banco." };
  if (code === "23505" && /Confirme para publicar novamente/.test(error?.message ?? "")) {
    return { ok: false, needsRepublishConfirm: true, error: error?.message ?? "Esta matéria já foi compartilhada." };
  }
  const own = ["42501", "22023", "P0002", "55000", "23505"].includes(code);
  return { ok: false, error: own && error?.message ? error.message : "Não foi possível concluir a operação. Tente novamente." };
}

/**
 * O editor só REGISTRA o pedido: o processamento (imagens, Meta, publicação) roda fora desta requisição, em etapas
 * duráveis acionadas pelo banco (gatilho → /api/cron/instagram-publications). A tela acompanha a situação do pedido.
 */
function queued(id: string | undefined, retry = false): SocialActionResult {
  return {
    ok: true,
    message: retry ? "Nova tentativa iniciada. A situação aparece aqui ao concluir." : "Compartilhamento iniciado. A situação aparece aqui ao concluir.",
    ...(id ? { publicationId: id } : {}),
  };
}

function ready(): string | null {
  const status = instagramIntegrationConfigStatus();
  if (!status.credentials) return "Conta do Instagram ainda não configurada no servidor.";
  if (!status.storage) return "Armazenamento temporário das imagens não configurado no servidor.";
  if (!hasServiceRoleKey()) return "Servidor sem credencial de serviço.";
  return null;
}

/**
 * "Compartilhar agora" no Instagram. A legenda vem do navegador (pode ser a automática, editada ou não); as fotos e o
 * plano de quadros são SEMPRE recalculados no servidor a partir da matéria. Permissão: a mesma de publicar matérias.
 */
export async function requestInstagramShare(input: {
  articleId: string; caption: string; requestKey: string; confirmRepublish?: boolean;
  /** Fotos escolhidas no modal (mediaIds). Ausente: seleção inicial (as 40 primeiras). */
  selectedMediaIds?: string[];
}): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "instagram_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(input.articleId) || !UUID.test(input.requestKey)) return { ok: false, error: "Requisição inválida." };
  const caption = input.caption.replace(/\r\n?/g, "\n").trim();
  if (caption.length > INSTAGRAM_CAPTION_MAX) return { ok: false, error: `A legenda passou de ${INSTAGRAM_CAPTION_MAX.toLocaleString("pt-BR")} caracteres.` };
  const notReady = ready();
  if (notReady) return { ok: false, error: notReady };

  const photos = await loadInstagramPhotos(createSupabaseAdminClient(), input.articleId);
  if (!photos.length) return { ok: false, error: "A matéria não tem fotografias: o Instagram exige ao menos uma imagem." };
  const selectedMediaIds = input.selectedMediaIds ?? defaultInstagramSelection(photos);
  const selection = applyInstagramSelection(photos, selectedMediaIds);
  if ("error" in selection) return { ok: false, error: selection.error };
  const plan = planInstagramSlides(selection.photos);
  const client = createSupabaseServerClient();
  const { data, error } = await client.rpc("request_instagram_publication", {
    p_article_id: input.articleId,
    p_caption: caption,
    p_request_key: input.requestKey,
    // Seleção gravada no pedido, na ordem da matéria: o worker usa exatamente estas fotos em todas as etapas.
    p_preview: {
      photoCount: plan.total, articlePhotoCount: photos.length, slideCount: plan.slides.length, singles: plan.singles, doubles: plan.doubles,
      excess: photos.length - plan.total, selectedMediaIds: selection.photos.map((photo) => photo.mediaId),
    },
    p_confirm_republish: Boolean(input.confirmRepublish),
  });
  if (error) return failure(error);
  revalidatePath(LIST_PATH);
  revalidatePath(`${LIST_PATH}/${input.articleId}`);
  return queued((data as { id?: string } | null)?.id);
}

export async function retryInstagramShare(id: string, articleId: string, confirmNotPublished = false): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "instagram_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(id) || !UUID.test(articleId)) return { ok: false, error: "Requisição inválida." };
  const notReady = ready();
  if (notReady) return { ok: false, error: notReady };
  const client = createSupabaseServerClient();
  const { error } = await client.rpc("retry_instagram_publication", { p_id: id, p_confirm_not_published: confirmNotPublished });
  if (error) return failure(error);
  revalidatePath(`${LIST_PATH}/${articleId}`);
  return queued(id, true);
}
