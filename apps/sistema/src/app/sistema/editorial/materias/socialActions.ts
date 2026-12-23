"use server";

import { revalidatePath } from "next/cache";
import { getArticleService } from "../../../../composition/editorial";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { checkModuleAction } from "../../../../lib/permissions/checkModuleAction";
import { kickSocialPublicationsAfterResponse } from "../../../../lib/social/socialKick.server";
import { runSocialPublicationsOnce, socialIntegrationConfigStatus } from "../../../../lib/social/socialPublicationRunner.server";
import { normalizeSocialMessage, socialCardDescription, validateSocialMessage } from "../../../../lib/social/socialText";
import { SOCIAL_PHOTOS_MAX, type SocialShareMode } from "../../../../lib/social/socialTypes";

const LIST_PATH = "/sistema/editorial/materias";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type SocialActionResult =
  | { ok: true; message: string; /** Instagram: pedido registrado (processamento fora da requisição). */ publicationId?: string }
  | { ok: false; error: string; needsRepublishConfirm?: boolean; notInstalled?: boolean };

function rpcFailure(error: { code?: string; message?: string } | null): SocialActionResult {
  const code = error?.code ?? "";
  if (code === "PGRST202" || code === "42883" || code === "42P01" || code === "PGRST205") {
    return { ok: false, notInstalled: true, error: "O compartilhamento em redes sociais ainda não foi instalado no banco." };
  }
  if (code === "23505" && /Confirme para publicar novamente/.test(error?.message ?? "")) {
    return { ok: false, needsRepublishConfirm: true, error: error?.message ?? "Esta matéria já foi compartilhada." };
  }
  // As RPCs devolvem mensagens próprias em português; qualquer outra coisa vira mensagem genérica (sem detalhe interno).
  const own = ["42501", "22023", "P0002", "55000", "23505"].includes(code);
  return { ok: false, error: own && error?.message ? error.message : "Não foi possível concluir a operação. Tente novamente." };
}

function revalidate(articleId: string): void {
  revalidatePath(LIST_PATH);
  revalidatePath(`${LIST_PATH}/${articleId}`);
}

/** Roda o envio já (o operador espera o resultado na tela) e resume a situação final do pedido. */
async function runNowAndDescribe(client: ReturnType<typeof createSupabaseServerClient>, id: string): Promise<SocialActionResult> {
  try {
    await runSocialPublicationsOnce(3);
  } catch {
    // O resultado é lido abaixo; nunca repetir o envio aqui.
  }
  const { data } = await client.from("social_publications").select("status,last_error,external_url").eq("id", id).maybeSingle();
  if (data?.status === "published") return { ok: true, message: "Compartilhada na Página do Facebook." };
  if (data?.status === "failed") return { ok: false, error: data.last_error ?? "O compartilhamento falhou." };
  if (data?.status === "uncertain") return { ok: false, error: "Situação incerta: confira a Página do Facebook antes de tentar novamente." };
  return { ok: true, message: "Compartilhamento enviado para processamento." };
}

/**
 * Pede (ou atualiza, se ainda programado) o compartilhamento da matéria no Facebook. A permissão é a existente de
 * publicar matérias (verificada aqui e de novo dentro da RPC). `requestKey` vem do navegador e torna o pedido idempotente.
 * O texto é opcional (vazio = só o link com o cartão). O endereço nunca vem do navegador: em homologação a RPC usa o
 * endereço original da importação (host autorizado) e o worker comprova a correspondência antes de postar; depois da
 * troca do domínio, o worker usa o endereço oficial do portal.
 */
export async function requestSocialShare(input: {
  articleId: string;
  mode: SocialShareMode;
  message: string;
  scheduledFor?: string;
  requestKey: string;
  confirmRepublish?: boolean;
  /** Modo "só fotos": ids das fotos da matéria (1 = uma foto; várias = um post com várias). Sem link e sem cartão. */
  photoMediaIds?: string[];
}): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "facebook_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(input.articleId) || !UUID.test(input.requestKey)) return { ok: false, error: "Requisição inválida." };
  if (!["on_publish", "scheduled", "manual"].includes(input.mode)) return { ok: false, error: "Modalidade inválida." };
  const photoIds = input.photoMediaIds;
  if (photoIds !== undefined) {
    if (!Array.isArray(photoIds) || photoIds.length < 1 || photoIds.length > SOCIAL_PHOTOS_MAX
        || photoIds.some((id) => typeof id !== "string" || !UUID.test(id)) || new Set(photoIds).size !== photoIds.length) {
      return { ok: false, error: `Escolha de 1 a ${SOCIAL_PHOTOS_MAX} fotos da matéria.` };
    }
  }
  const messageError = validateSocialMessage(input.message);
  if (messageError) return { ok: false, error: messageError };
  let scheduledFor: string | null = null;
  if (input.mode === "scheduled") {
    const parsed = Date.parse(input.scheduledFor ?? "");
    if (!Number.isFinite(parsed)) return { ok: false, error: "Informe a data e a hora do compartilhamento." };
    scheduledFor = new Date(parsed).toISOString();
  }
  // "Agora" precisa das credenciais da Página: sem elas, nem grava o pedido (não fica preso como "aguardando").
  if (input.mode === "manual" && !socialIntegrationConfigStatus().credentials) {
    return { ok: false, error: "Credenciais da Página do Facebook ainda não configuradas no servidor." };
  }

  const client = createSupabaseServerClient();
  // Prévia gravada para histórico a partir da matéria no servidor (não confia em dados do navegador).
  let preview: Record<string, unknown> = {};
  try {
    const article = await getArticleService(client).getById(input.articleId);
    preview = {
      title: article.title.slice(0, 300),
      description: socialCardDescription(article.subtitle, article.body),
      coverMediaId: article.media.find((item) => item.role === "cover")?.mediaAssetId ?? null,
    };
    if (photoIds) {
      // As fotos precisam ser da própria matéria (conferido aqui e de novo no banco).
      const own = new Set(article.media.map((item) => item.mediaAssetId));
      if (photoIds.some((id) => !own.has(id))) return { ok: false, error: "Alguma foto escolhida não pertence a esta matéria." };
      preview = { ...preview, kind: "photos", mediaIds: photoIds };
    }
  } catch {
    return { ok: false, error: "Matéria não encontrada." };
  }

  const { data, error } = await client.rpc("request_social_publication", {
    p_article_id: input.articleId,
    p_network: "facebook",
    p_mode: input.mode,
    p_message: normalizeSocialMessage(input.message),
    p_scheduled_for: scheduledFor,
    p_request_key: input.requestKey,
    p_preview: preview,
    p_confirm_republish: Boolean(input.confirmRepublish),
    p_link_override: null,
  });
  if (error) return rpcFailure(error);

  revalidate(input.articleId);
  if (input.mode === "manual") {
    const id = (data as { id?: string } | null)?.id;
    if (id) return runNowAndDescribe(client, id);
    kickSocialPublicationsAfterResponse();
    return { ok: true, message: "Compartilhamento enviado para processamento." };
  }
  return { ok: true, message: input.mode === "on_publish" ? "Será compartilhada quando a matéria entrar no ar." : "Compartilhamento programado." };
}

export async function cancelSocialShare(id: string, articleId: string): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "facebook_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(id) || !UUID.test(articleId)) return { ok: false, error: "Requisição inválida." };
  const { error } = await createSupabaseServerClient().rpc("cancel_social_publication", { p_id: id });
  if (error) return rpcFailure(error);
  revalidate(articleId);
  return { ok: true, message: "Agendamento cancelado." };
}

/**
 * Antecipar um compartilhamento programado (05/12/2026): passa a "agora" sem mudar texto ou fotos. Facebook: rodada
 * imediata depois da resposta (mesmo disparo do "Compartilhar agora"). Instagram: o gatilho do banco aciona o worker;
 * devolve o id para a tela acompanhar até concluir.
 */
export async function advanceSocialShare(id: string, articleId: string, network: "facebook" | "instagram"): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", network === "instagram" ? "instagram_publicar" : "facebook_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(id) || !UUID.test(articleId) || (network !== "facebook" && network !== "instagram")) return { ok: false, error: "Requisição inválida." };
  const { error } = await createSupabaseServerClient().rpc("advance_social_publication", { p_id: id });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return { ok: false, notInstalled: true, error: "Antecipar ainda não foi instalado no banco (migration pendente)." };
    return rpcFailure(error);
  }
  revalidate(articleId);
  if (network === "facebook") {
    kickSocialPublicationsAfterResponse();
    return { ok: true, message: "Compartilhamento antecipado: enviado para processamento." };
  }
  return { ok: true, message: "Compartilhamento antecipado. A situação aparece aqui ao concluir.", publicationId: id };
}

export async function retrySocialShare(id: string, articleId: string, confirmNotPublished = false): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "facebook_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(id) || !UUID.test(articleId)) return { ok: false, error: "Requisição inválida." };
  if (!socialIntegrationConfigStatus().credentials) {
    return { ok: false, error: "Credenciais da Página do Facebook ainda não configuradas no servidor." };
  }
  const client = createSupabaseServerClient();
  const { error } = await client.rpc("retry_social_publication", { p_id: id, p_confirm_not_published: confirmNotPublished });
  if (error) return rpcFailure(error);
  revalidate(articleId);
  return runNowAndDescribe(client, id);
}
