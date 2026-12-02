import "server-only";
import { createSupabaseAdminClient, hasServiceRoleKey } from "../supabase/admin";
import { createFacebookPublisher, facebookConfigFromEnv } from "./facebookGraph";
import { resolvePublicSiteBaseUrl } from "./publicSiteUrl";
import { createPublicPageChecker, processSocialPublications, type SocialWorkerReport } from "./socialPublicationWorker";
import type { SocialPublicationRow } from "./socialTypes";

export type SocialRunResult =
  | { status: "ok"; report: SocialWorkerReport }
  | { status: "disabled" | "not_configured" | "not_installed"; reason: string };

/** Situação da integração para a interface — somente booleanos/motivos, nunca valores de credenciais. */
export function socialIntegrationConfigStatus(): { credentials: boolean; domain: { ok: boolean; reason?: string; baseUrl?: string } } {
  const domain = resolvePublicSiteBaseUrl(process.env.JORNALIR_SOCIAL_PUBLIC_SITE_URL);
  return {
    credentials: facebookConfigFromEnv() !== null,
    domain: domain.ok ? { ok: true, baseUrl: domain.baseUrl } : { ok: false, reason: domain.reason },
  };
}

/**
 * Uma rodada do worker. Usada pela rota /api/cron/social-publications (pg_cron, só quando há trabalho) e pelo disparo
 * imediato depois de "Publicar agora"/"Compartilhar agora". Antes de reservar qualquer item confere chave de ativação,
 * credenciais e domínio oficial — sem isso nada é reservado nem enviado.
 */
export async function runSocialPublicationsOnce(limit = 5): Promise<SocialRunResult> {
  const config = facebookConfigFromEnv();
  if (!config) return { status: "not_configured", reason: "Credenciais da Página do Facebook ausentes." };
  const domain = resolvePublicSiteBaseUrl(process.env.JORNALIR_SOCIAL_PUBLIC_SITE_URL);
  if (!domain.ok) return { status: "not_configured", reason: domain.reason };
  if (!hasServiceRoleKey()) return { status: "not_configured", reason: "Banco sem credencial de serviço neste ambiente." };

  const db = createSupabaseAdminClient();
  const settings = await db.from("social_publication_settings").select("facebook_enabled").maybeSingle();
  if (settings.error) return { status: "not_installed", reason: "Estrutura de compartilhamento ainda não instalada no banco." };
  if (!settings.data?.facebook_enabled) return { status: "disabled", reason: "Compartilhamento real desativado." };

  const report = await processSocialPublications({
    async claim(max) {
      const { data, error } = await db.rpc("claim_social_publications", { p_limit: max });
      if (error) throw new Error("Falha ao reservar compartilhamentos: " + error.message);
      return (data ?? []) as SocialPublicationRow[];
    },
    async loadArticle(id) {
      const { data, error } = await db.from("articles").select("slug,status,published_at").eq("id", id).maybeSingle();
      if (error) throw new Error("Falha ao carregar a matéria.");
      return data;
    },
    async finish(id, input) {
      const { error } = await db.rpc("finish_social_publication", {
        p_id: id,
        p_outcome: input.outcome,
        p_external_post_id: input.externalPostId ?? null,
        p_external_url: input.externalUrl ?? null,
        p_link_url: input.linkUrl ?? null,
        p_error_kind: input.errorKind ?? null,
        p_error: input.error ?? null,
        p_retry_at: input.retryAt ?? null,
      });
      if (error) throw new Error("Falha ao registrar o resultado do compartilhamento.");
    },
    checkPublicPage: createPublicPageChecker(),
    publisher: createFacebookPublisher(config),
    baseUrl: domain.baseUrl,
  }, limit);
  return { status: "ok", report };
}
