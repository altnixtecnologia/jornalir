import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { isLocalPreviewEnabled } from "../auth/localPreview";
import { publicSiteDisplayHost } from "./publicSiteUrl";
import { latestSocialByArticle } from "./socialPublicationState";
import { readSocialSettings, socialIntegrationConfigStatus, socialModeFromSettings } from "./socialPublicationRunner.server";
import { SOCIAL_PUBLICATION_COLUMNS, type SocialIntegrationMode, type SocialPublicationRow } from "./socialTypes";

type HistoryRow = SocialPublicationRow & { requested_by_name?: string | null };

/**
 * Dados da seção "Redes sociais" do editor: histórico da matéria, situação da integração e permissão. Leitura com o
 * cliente do próprio usuário (RLS). Se a migration ainda não estiver aplicada, a seção aparece como "não instalada".
 */
export async function loadSocialPanelData(client: SupabaseClient, articleId: string): Promise<{
  history: HistoryRow[];
  integration: {
    installed: boolean; mode: SocialIntegrationMode; enabled: boolean; credentials: boolean; domainOk: boolean; domainReason?: string;
    displayHost: string; homologationHosts: string[];
    /** Homologação: endereço original da importação que será compartilhado (null se a matéria não tiver). */
    homologationLink: string | null;
  };
  canShare: boolean;
}> {
  const config = socialIntegrationConfigStatus();
  if (isLocalPreviewEnabled()) {
    const history = await previewSocialRows(articleId);
    return {
      history: history.map((row) => ({ ...row, requested_by_name: "Visualização Local" })),
      integration: {
        installed: true, mode: "homologation", enabled: false, credentials: false, domainOk: false, domainReason: config.domain.reason,
        displayHost: publicSiteDisplayHost(null), homologationHosts: ["www.informativoregional.net", "informativoregional.net"],
        homologationLink: "https://www.informativoregional.net/geral/exemplo-de-materia.15490948",
      },
      canShare: true,
    };
  }
  const [historyResult, settingsResult, permission, sourceResult] = await Promise.all([
    client.from("social_publications").select(SOCIAL_PUBLICATION_COLUMNS)
      .eq("article_id", articleId).eq("network", "facebook").order("created_at", { ascending: false }).limit(50),
    readSocialSettings(client),
    client.rpc("staff_can_module_action", { p_module: "editorial", p_action: "facebook_publicar" }),
    client.from("article_external_sources").select("source_url")
      .eq("article_id", articleId).eq("provider", "informativo_regional_legacy").not("source_url", "is", null).limit(1).maybeSingle(),
  ]);
  const installed = !historyResult.error && settingsResult !== null;
  const mode = socialModeFromSettings(settingsResult);
  const history = (installed ? historyResult.data ?? [] : []) as unknown as HistoryRow[];
  const requesterIds = [...new Set(history.map((row) => row.requested_by))];
  if (requesterIds.length) {
    const { data } = await client.from("profiles").select("id,name").in("id", requesterIds);
    const names = new Map((data ?? []).map((profile: { id: string; name: string | null }) => [profile.id, profile.name]));
    for (const row of history) row.requested_by_name = names.get(row.requested_by) ?? null;
  }
  return {
    history,
    integration: {
      installed,
      mode,
      enabled: mode === "production",
      homologationHosts: settingsResult?.homologation_hosts ?? [],
      credentials: config.credentials,
      domainOk: config.domain.ok,
      domainReason: config.domain.reason,
      displayHost: publicSiteDisplayHost(config.domain.baseUrl ?? null),
      homologationLink: (sourceResult.data as { source_url?: string } | null)?.source_url ?? null,
    },
    canShare: !permission.error && permission.data === true,
  };
}

/** Uma consulta por página da listagem (somente as matérias exibidas); sem a migration, devolve vazio. */
export async function loadSocialStatesForArticles(client: SupabaseClient, articleIds: string[]): Promise<Record<string, SocialPublicationRow>> {
  if (!articleIds.length) return {};
  if (isLocalPreviewEnabled()) {
    const rows = (await Promise.all(articleIds.map(previewSocialRows))).flat();
    return Object.fromEntries(latestSocialByArticle(rows));
  }
  const { data, error } = await client.from("social_publications").select(SOCIAL_PUBLICATION_COLUMNS)
    .in("article_id", articleIds).eq("network", "facebook").order("created_at", { ascending: false }).limit(articleIds.length * 3);
  if (error || !data) return {};
  return Object.fromEntries(latestSocialByArticle(data as unknown as SocialPublicationRow[]));
}

/**
 * SOMENTE visualização local (NODE_ENV=development + SYSTEM_LOCAL_PREVIEW=1, sem banco real): situação fictícia escolhida
 * pelo cookie ir_preview_social (none|scheduled|pending|shared|failed|uncertain), para conferir a interface. Nunca em produção.
 */
async function previewSocialRows(articleId: string): Promise<SocialPublicationRow[]> {
  const state = (await cookies()).get("ir_preview_social")?.value ?? "none";
  if (!["scheduled", "pending", "shared", "failed", "uncertain"].includes(state)) return [];
  const now = Date.now();
  const base: SocialPublicationRow = {
    id: "00000000-0000-4000-8000-0000000000f1", article_id: articleId, network: "facebook", mode: "on_publish", status: "scheduled",
    message: "Texto de exemplo da publicação no Facebook.\n\nSegunda linha.", scheduled_for: null, link_url: null, link_override: null, homologation: false, republish_of: null,
    requested_by: "00000000-0000-0000-0000-000000000000", attempts: 0, next_attempt_at: null, external_post_id: null, external_url: null,
    shared_at: null, error_kind: null, last_error: null, created_at: new Date(now - 3_600_000).toISOString(), updated_at: new Date(now - 600_000).toISOString(),
  };
  if (state === "scheduled") return [{ ...base, mode: "scheduled", scheduled_for: new Date(now + 86_400_000).toISOString() }];
  if (state === "pending") return [{ ...base, status: "processing", attempts: 1 }];
  if (state === "shared") return [{ ...base, status: "published", attempts: 1, external_post_id: "1_2", external_url: "https://www.facebook.com/", shared_at: new Date(now - 600_000).toISOString() }];
  if (state === "failed") return [{ ...base, status: "failed", attempts: 1, error_kind: "auth", last_error: "Token da Página inválido ou expirado (código 190). Gere um novo token de Página." }];
  return [{ ...base, status: "uncertain", attempts: 1, error_kind: "uncertain", last_error: "Sem resposta da Meta ao publicar (TimeoutError). Confira a Página." }];
}

/**
 * Instagram (03/12/2026): histórico da matéria nesta rede e situação da integração (somente booleanos). Uma consulta ao
 * histórico e uma às chaves, só ao abrir o editor — nenhuma imagem é processada aqui (a prévia usa as fotos originais).
 */
export async function loadInstagramPanelData(client: SupabaseClient, articleId: string): Promise<{
  history: HistoryRow[];
  integration: { installed: boolean; enabled: boolean; credentials: boolean; storage: boolean };
  canShare: boolean;
}> {
  const { instagramIntegrationConfigStatus } = await import("./instagramRunner.server");
  const config = instagramIntegrationConfigStatus();
  if (isLocalPreviewEnabled()) {
    return { history: [], integration: { installed: true, enabled: true, credentials: false, storage: false }, canShare: true };
  }
  const [historyResult, settingsResult, permission] = await Promise.all([
    // preview: seleção de fotos gravada no pedido (só ids), para editar um programado sem perder a escolha anterior.
    client.from("social_publications").select(SOCIAL_PUBLICATION_COLUMNS + ",preview")
      .eq("article_id", articleId).eq("network", "instagram").order("created_at", { ascending: false }).limit(50),
    client.from("social_publication_settings").select("instagram_enabled").maybeSingle(),
    client.rpc("staff_can_module_action", { p_module: "editorial", p_action: "instagram_publicar" }),
  ]);
  const installed = !historyResult.error && !settingsResult.error;
  const history = (installed ? historyResult.data ?? [] : []) as unknown as HistoryRow[];
  const requesterIds = [...new Set(history.map((row) => row.requested_by))];
  if (requesterIds.length) {
    const { data } = await client.from("profiles").select("id,name").in("id", requesterIds);
    const names = new Map((data ?? []).map((profile: { id: string; name: string | null }) => [profile.id, profile.name]));
    for (const row of history) row.requested_by_name = names.get(row.requested_by) ?? null;
  }
  return {
    history,
    integration: { installed, enabled: installed && Boolean(settingsResult.data?.instagram_enabled), credentials: config.credentials, storage: config.storage },
    canShare: !permission.error && permission.data === true,
  };
}
