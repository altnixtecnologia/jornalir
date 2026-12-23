import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient, hasServiceRoleKey } from "../supabase/admin";
import { createFacebookPublisher, facebookConfigFromEnv } from "./facebookGraph";
import { loadInstagramPhotos } from "./instagramRunner.server";
import { resolvePublicSiteBaseUrl } from "./publicSiteUrl";
import { createPublicPageChecker, processSocialPublications, type SocialWorkerReport } from "./socialPublicationWorker";
import type { SocialIntegrationMode, SocialPublicationRow } from "./socialTypes";
import { isCredentialRejection } from "../credentials/credentialAlerts";
import { reportCredentialRejected } from "../credentials/credentialAlertsRuntime.server";

export type SocialRunResult =
  | { status: "ok"; mode: SocialIntegrationMode; report: SocialWorkerReport }
  | { status: "disabled" | "not_configured" | "not_installed"; reason: string };

export interface SocialSettings {
  facebook_enabled: boolean;
  facebook_homologation_enabled: boolean;
  homologation_hosts: string[];
}

export function socialModeFromSettings(settings: Partial<SocialSettings> | null | undefined): SocialIntegrationMode {
  if (settings?.facebook_enabled) return "production";
  if (settings?.facebook_homologation_enabled) return "homologation";
  return "off";
}

/** Situação da integração para a interface — somente booleanos/motivos, nunca valores de credenciais. */
export function socialIntegrationConfigStatus(): { credentials: boolean; domain: { ok: boolean; reason?: string; baseUrl?: string } } {
  const domain = resolvePublicSiteBaseUrl(process.env.JORNALIR_SOCIAL_PUBLIC_SITE_URL);
  return {
    credentials: facebookConfigFromEnv() !== null,
    domain: domain.ok ? { ok: true, baseUrl: domain.baseUrl } : { ok: false, reason: domain.reason },
  };
}

export async function readSocialSettings(db: SupabaseClient): Promise<SocialSettings | null> {
  const { data, error } = await db.from("social_publication_settings")
    .select("facebook_enabled,facebook_homologation_enabled,homologation_hosts").maybeSingle();
  if (error) return null;
  return {
    facebook_enabled: Boolean(data?.facebook_enabled),
    facebook_homologation_enabled: Boolean(data?.facebook_homologation_enabled),
    homologation_hosts: Array.isArray(data?.homologation_hosts) ? data.homologation_hosts : [],
  };
}

/**
 * Uma rodada do worker. Usada pela rota /api/cron/social-publications (pg_cron, só em produção e só com trabalho) e pelo
 * disparo imediato ("Publicar agora", "Compartilhar agora", "Tentar novamente"). Antes de reservar qualquer item confere
 * credenciais e chaves; em produção também o domínio oficial. Em homologação, o banco só entrega pedidos "agora" com
 * endereço informado, e o worker comprova a correspondência antes de publicar.
 */
export async function runSocialPublicationsOnce(limit = 5): Promise<SocialRunResult> {
  const config = facebookConfigFromEnv();
  if (!config) return { status: "not_configured", reason: "Credenciais da Página do Facebook ausentes." };
  if (!hasServiceRoleKey()) return { status: "not_configured", reason: "Banco sem credencial de serviço neste ambiente." };

  const db = createSupabaseAdminClient();
  const settings = await readSocialSettings(db);
  if (!settings) return { status: "not_installed", reason: "Estrutura de compartilhamento ainda não instalada no banco." };
  const mode = socialModeFromSettings(settings);
  if (mode === "off") return { status: "disabled", reason: "Compartilhamento real desativado." };
  const domain = resolvePublicSiteBaseUrl(process.env.JORNALIR_SOCIAL_PUBLIC_SITE_URL);
  if (mode === "production" && !domain.ok) return { status: "not_configured", reason: domain.reason };

  // Recusa de autorização/permissão da Meta numa operação normal: aviso de credencial (depois de registrar o resultado).
  let rejection: string | null = null;
  const report = await processSocialPublications({
    async claim(max) {
      const { data, error } = await db.rpc("claim_social_publications", { p_limit: max });
      if (error) throw new Error("Falha ao reservar compartilhamentos: " + error.message);
      return (data ?? []) as SocialPublicationRow[];
    },
    async loadArticle(id) {
      const { data, error } = await db.from("articles").select("slug,status,published_at,title,origin").eq("id", id).maybeSingle();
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
      if (input.outcome === "failed" && isCredentialRejection(input.errorKind)) rejection = input.error ?? "Autorização recusada pela Meta.";
    },
    async loadPhotoUrls(articleId, mediaIds) {
      // Mesmas fotos da matéria usadas no Instagram; só entram as escolhidas, na ordem escolhida, com endereço https.
      const photos = await loadInstagramPhotos(db, articleId);
      const byId = new Map(photos.map((photo) => [photo.mediaId, photo.url]));
      return mediaIds.map((id) => byId.get(id)).filter((url): url is string => typeof url === "string" && /^https:\/\/[^\s]+$/.test(url));
    },
    checkPublicPage: createPublicPageChecker(),
    publisher: createFacebookPublisher(config),
    baseUrl: mode === "production" && domain.ok ? domain.baseUrl : null,
    homologationHosts: settings.homologation_hosts,
  }, limit);
  if (rejection) {
    await reportCredentialRejected({ provider: "facebook", accountRef: config.pageId, reason: rejection, secrets: [config.pageAccessToken] });
  }
  return { status: "ok", mode, report };
}
