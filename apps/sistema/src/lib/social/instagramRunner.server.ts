import "server-only";
import { createSupabaseAdminClient, hasServiceRoleKey } from "../supabase/admin";
import { isCredentialRejection } from "../credentials/credentialAlerts";
import { reportCredentialRejected } from "../credentials/credentialAlertsRuntime.server";
import { createInstagramPublisher, instagramConfigFromEnv } from "./instagramGraph";
import { createR2InstagramTempStorage, fetchSourceImage, renderInstagramSlide, slideKey } from "./instagramRender.server";
import { orderInstagramPhotos, type InstagramPhoto } from "./instagramSlides";
import { processInstagramPublications, type InstagramWorkerReport, type InstagramWorkRow } from "./instagramWorker";

export type InstagramRunResult =
  | { status: "ok"; report: InstagramWorkerReport }
  | { status: "disabled" | "not_configured"; reason: string };

/** Situação para a interface (somente booleanos). */
export function instagramIntegrationConfigStatus(): { credentials: boolean; storage: boolean } {
  return {
    credentials: instagramConfigFromEnv() !== null,
    storage: ["R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_BASE_URL"].every((name) => Boolean(process.env[name])),
  };
}

type Admin = ReturnType<typeof createSupabaseAdminClient>;

/** Fotos da matéria (capa + galeria) direto do banco — a mesma regra usada na prévia do painel. */
export async function loadInstagramPhotos(db: Admin, articleId: string): Promise<InstagramPhoto[]> {
  const { data: links, error } = await db.from("article_media").select("media_id,role,sort_order").eq("article_id", articleId);
  if (error) throw new Error("Falha ao carregar as fotos da matéria.");
  const ids = [...new Set((links ?? []).map((row: { media_id: string }) => row.media_id))];
  if (!ids.length) return [];
  const { data: assets, error: assetError } = await db.from("media_assets").select("id,public_url,alt_text").in("id", ids);
  if (assetError) throw new Error("Falha ao carregar as fotos da matéria.");
  const byId = new Map((assets ?? []).map((asset: { id: string; public_url: string | null; alt_text: string | null }) => [asset.id, asset]));
  return orderInstagramPhotos((links ?? []).map((row: { media_id: string; role: string; sort_order: number | null }) => ({
    mediaId: row.media_id, role: row.role, sortOrder: row.sort_order,
    url: byId.get(row.media_id)?.public_url ?? null, alt: byId.get(row.media_id)?.alt_text ?? null,
  })));
}

/**
 * Uma execução (rota /api/cron/instagram-publications, acionada pelo banco SOMENTE quando há pedido na fila): reserva um
 * pedido e avança as etapas dentro do orçamento de tempo; o que faltar continua na execução seguinte.
 */
export async function runInstagramPublicationsOnce(options: { budgetMs?: number } = {}): Promise<InstagramRunResult> {
  const config = instagramConfigFromEnv();
  if (!config) return { status: "not_configured", reason: "Conta do Instagram não configurada (JORNALIR_INSTAGRAM_USER_ID)." };
  if (!hasServiceRoleKey()) return { status: "not_configured", reason: "Banco sem credencial de serviço neste ambiente." };
  if (!instagramIntegrationConfigStatus().storage) return { status: "not_configured", reason: "Armazenamento temporário (R2) não configurado." };
  const db = createSupabaseAdminClient();
  const { data: settings } = await db.from("social_publication_settings").select("instagram_enabled").maybeSingle();
  if (!settings?.instagram_enabled) return { status: "disabled", reason: "Compartilhamento no Instagram desativado." };

  let rejection: string | null = null;
  const report = await processInstagramPublications({
    async claim(max) {
      const { data, error } = await db.rpc("claim_instagram_publications", { p_limit: max });
      if (error) throw new Error("Falha ao reservar compartilhamentos do Instagram.");
      return (data ?? []) as InstagramWorkRow[];
    },
    async loadArticle(id) {
      const { data, error } = await db.from("articles").select("status,published_at").eq("id", id).maybeSingle();
      if (error || !data) return null;
      return { status: data.status as string, published_at: (data.published_at as string | null) ?? null, photos: await loadInstagramPhotos(db, id) };
    },
    async checkpoint(id, progress) {
      const { data, error } = await db.rpc("checkpoint_instagram_publication", { p_id: id, p_progress: progress });
      if (error) throw new Error("Falha ao gravar o progresso do compartilhamento.");
      return data === true;
    },
    async yieldStep(id, progress) {
      const { data, error } = await db.rpc("yield_instagram_publication", { p_id: id, p_progress: progress });
      if (error) throw new Error("Falha ao devolver o compartilhamento à fila.");
      return data === true;
    },
    async finish(id, input) {
      const { error } = await db.rpc("finish_social_publication", {
        p_id: id, p_outcome: input.outcome, p_external_post_id: input.externalPostId ?? null, p_external_url: input.externalUrl ?? null,
        p_link_url: null, p_error_kind: input.errorKind ?? null, p_error: input.error ?? null, p_retry_at: null,
      });
      if (error) throw new Error("Falha ao registrar o resultado do compartilhamento.");
      if (input.outcome === "failed" && isCredentialRejection(input.errorKind)) rejection = input.error ?? "Autorização recusada pela Meta.";
    },
    storage: createR2InstagramTempStorage(),
    fetchSource: (url) => fetchSourceImage(url),
    render: renderInstagramSlide,
    slideKey,
    publisher: createInstagramPublisher(config),
    budgetMs: options.budgetMs,
  }, 1);
  if (rejection) {
    await reportCredentialRejected({ provider: "instagram", accountRef: config.igUserId, reason: rejection, secrets: [config.accessToken] });
  }
  return { status: "ok", report };
}
