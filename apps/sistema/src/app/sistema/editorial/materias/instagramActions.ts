"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { createSupabaseAdminClient, hasServiceRoleKey } from "../../../../lib/supabase/admin";
import { checkModuleAction } from "../../../../lib/permissions/checkModuleAction";
import { instagramIntegrationConfigStatus, loadInstagramPhotos, runInstagramPublicationsOnce } from "../../../../lib/social/instagramRunner.server";
import { INSTAGRAM_CAPTION_MAX } from "../../../../lib/social/instagramCaption";
import { planInstagramSlides } from "../../../../lib/social/instagramSlides";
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

async function runNow(client: ReturnType<typeof createSupabaseServerClient>, id: string): Promise<SocialActionResult> {
  try { await runInstagramPublicationsOnce(1); } catch { /* o resultado é lido abaixo; nunca repetir aqui */ }
  const { data } = await client.from("social_publications").select("status,last_error").eq("id", id).maybeSingle();
  if (data?.status === "published") return { ok: true, message: "Publicada no Instagram." };
  if (data?.status === "failed") return { ok: false, error: data.last_error ?? "O compartilhamento falhou." };
  if (data?.status === "uncertain") return { ok: false, error: "Situação incerta: confira o perfil do Instagram antes de tentar novamente." };
  return { ok: true, message: "Compartilhamento enviado para processamento." };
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
  articleId: string; caption: string; requestKey: string; confirmRepublish?: boolean; excessConfirmed?: boolean;
}): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "materias_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(input.articleId) || !UUID.test(input.requestKey)) return { ok: false, error: "Requisição inválida." };
  const caption = input.caption.replace(/\r\n?/g, "\n").trim();
  if (caption.length > INSTAGRAM_CAPTION_MAX) return { ok: false, error: `A legenda passou de ${INSTAGRAM_CAPTION_MAX.toLocaleString("pt-BR")} caracteres.` };
  const notReady = ready();
  if (notReady) return { ok: false, error: notReady };

  const plan = planInstagramSlides(await loadInstagramPhotos(createSupabaseAdminClient(), input.articleId));
  if (!plan.total) return { ok: false, error: "A matéria não tem fotografias: o Instagram exige ao menos uma imagem." };
  if (plan.excess.length && !input.excessConfirmed) {
    return { ok: false, error: `A matéria tem ${plan.total} fotos e cabem ${plan.used}. Confirme a publicação sem as ${plan.excess.length} excedentes.` };
  }
  const client = createSupabaseServerClient();
  const { data, error } = await client.rpc("request_instagram_publication", {
    p_article_id: input.articleId,
    p_caption: caption,
    p_request_key: input.requestKey,
    p_preview: { photoCount: plan.total, slideCount: plan.slides.length, singles: plan.singles, doubles: plan.doubles, excess: plan.excess.length, excessConfirmed: Boolean(input.excessConfirmed && plan.excess.length) },
    p_confirm_republish: Boolean(input.confirmRepublish),
  });
  if (error) return failure(error);
  revalidatePath(LIST_PATH);
  revalidatePath(`${LIST_PATH}/${input.articleId}`);
  const id = (data as { id?: string } | null)?.id;
  return id ? runNow(client, id) : { ok: true, message: "Compartilhamento enviado para processamento." };
}

export async function retryInstagramShare(id: string, articleId: string, confirmNotPublished = false): Promise<SocialActionResult> {
  const permission = await checkModuleAction("editorial", "materias_publicar");
  if (permission) return { ok: false, error: permission };
  if (!UUID.test(id) || !UUID.test(articleId)) return { ok: false, error: "Requisição inválida." };
  const notReady = ready();
  if (notReady) return { ok: false, error: notReady };
  const client = createSupabaseServerClient();
  const { error } = await client.rpc("retry_instagram_publication", { p_id: id, p_confirm_not_published: confirmNotPublished });
  if (error) return failure(error);
  revalidatePath(`${LIST_PATH}/${articleId}`);
  return runNow(client, id);
}
