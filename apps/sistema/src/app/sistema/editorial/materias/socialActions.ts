"use server";

import { revalidatePath } from "next/cache";
import { getArticleService } from "../../../../composition/editorial";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { checkModuleAction } from "../../../../lib/permissions/checkModuleAction";
import { kickSocialPublicationsAfterResponse } from "../../../../lib/social/socialKick.server";
import { readSocialSettings, runSocialPublicationsOnce, socialIntegrationConfigStatus, socialModeFromSettings } from "../../../../lib/social/socialPublicationRunner.server";
import { inspectPublicPage, validateHomologationLink, verifyHomologationPage } from "../../../../lib/social/socialLinkProof";
import { normalizeSocialMessage, socialCardDescription, validateSocialMessage } from "../../../../lib/social/socialText";
import type { SocialShareMode } from "../../../../lib/social/socialTypes";

const LIST_PATH = "/sistema/editorial/materias";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type SocialActionResult =
  | { ok: true; message: string }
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
 * Em homologação, só "agora", com `linkOverride` (endereço público comprovado num host autorizado).
 */
export async function requestSocialShare(input: {
  articleId: string;
  mode: SocialShareMode;
  message: string;
  scheduledFor?: string;
  requestKey: string;
  confirmRepublish?: boolean;
  linkOverride?: string;
}): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "materias_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(input.articleId) || !UUID.test(input.requestKey)) return { ok: false, error: "Requisição inválida." };
  if (!["on_publish", "scheduled", "manual"].includes(input.mode)) return { ok: false, error: "Modalidade inválida." };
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
  } catch {
    return { ok: false, error: "Matéria não encontrada." };
  }

  const linkOverride = input.linkOverride?.trim() || null;
  const { data, error } = await client.rpc("request_social_publication", {
    p_article_id: input.articleId,
    p_network: "facebook",
    p_mode: input.mode,
    p_message: normalizeSocialMessage(input.message),
    p_scheduled_for: scheduledFor,
    p_request_key: input.requestKey,
    p_preview: preview,
    p_confirm_republish: Boolean(input.confirmRepublish),
    p_link_override: linkOverride,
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

export type HomologationLinkCheck =
  | { ok: true; card: { title: string; description: string; image: string | null; host: string } }
  | { ok: false; error: string };

/**
 * Homologação: confere, antes de compartilhar, se o endereço informado é público e corresponde a esta matéria
 * (mesmas regras do worker). Só busca endereços em hosts autorizados no banco — nunca um endereço qualquer.
 */
export async function checkSocialHomologationLink(articleId: string, link: string): Promise<HomologationLinkCheck> {
  const permission = await checkModuleAction("editorial", "materias_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(articleId)) return { ok: false, error: "Requisição inválida." };
  const client = createSupabaseServerClient();
  const settings = await readSocialSettings(client);
  if (!settings) return { ok: false, error: "O compartilhamento em redes sociais ainda não foi instalado no banco." };
  if (socialModeFromSettings(settings) !== "homologation") return { ok: false, error: "A homologação não está ativa." };
  const invalid = validateHomologationLink(link, settings.homologation_hosts);
  if (invalid) return { ok: false, error: invalid };
  const { data: article, error } = await client.from("articles").select("title,slug,origin,status").eq("id", articleId).maybeSingle();
  if (error || !article) return { ok: false, error: "Matéria não encontrada." };
  if (article.status !== "published") return { ok: false, error: "A matéria precisa estar publicada." };
  const page = await inspectPublicPage(link.trim());
  if ("error" in page) return { ok: false, error: page.error };
  const proof = verifyHomologationPage(page, link.trim(), { title: article.title, slug: article.slug, origin: article.origin });
  if (!proof.ok) return { ok: false, error: proof.message };
  return {
    ok: true,
    card: {
      title: page.ogTitle ?? article.title,
      description: page.ogDescription ?? "",
      image: page.ogImage && page.imageOk ? page.ogImage : null,
      host: new URL(link.trim()).hostname.replace(/^www\./, "").toUpperCase(),
    },
  };
}

export async function cancelSocialShare(id: string, articleId: string): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "materias_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(id) || !UUID.test(articleId)) return { ok: false, error: "Requisição inválida." };
  const { error } = await createSupabaseServerClient().rpc("cancel_social_publication", { p_id: id });
  if (error) return rpcFailure(error);
  revalidate(articleId);
  return { ok: true, message: "Agendamento cancelado." };
}

export async function retrySocialShare(id: string, articleId: string, confirmNotPublished = false): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "materias_publicar");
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
