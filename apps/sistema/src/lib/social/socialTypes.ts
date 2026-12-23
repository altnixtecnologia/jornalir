/**
 * Compartilhamento de matérias em redes sociais (02/12/2026).
 *
 * Estrutura comum a todas as redes: um pedido (`social_publications`) tem matéria, rede, modalidade, texto, situação,
 * tentativas, ID/URL externos e erro sanitizado. Cada rede implementa um `SocialPublisher`. Hoje existe somente o Facebook
 * (Página oficial, publicação de link com cartão nativo). Instagram (03/12/2026): mesma tabela, histórico e duplicidade,
 * com RPCs/worker próprios (somente "Compartilhar agora", fotos da matéria em 4:5) — ver instagramWorker.ts.
 */
export type SocialNetwork = "facebook" | "instagram";

export const SOCIAL_NETWORK_LABELS: Record<SocialNetwork, string> = { facebook: "Facebook", instagram: "Instagram" };

/** off: nada liberado; homologation: só "agora" com endereço comprovado; production: completo (domínio oficial). */
export type SocialIntegrationMode = "off" | "homologation" | "production";

export type SocialShareMode = "on_publish" | "scheduled" | "manual";

export type SocialPublicationStatus = "scheduled" | "processing" | "published" | "failed" | "uncertain" | "cancelled";

export type SocialErrorKind =
  | "auth"
  | "permission"
  | "rate_limit"
  | "temporary"
  | "rejected"
  | "site_unavailable"
  | "domain_not_allowed"
  | "not_configured"
  | "uncertain"
  | "interrupted";

export interface SocialPublicationRow {
  id: string;
  article_id: string;
  network: SocialNetwork;
  mode: SocialShareMode;
  status: SocialPublicationStatus;
  message: string;
  scheduled_for: string | null;
  link_url: string | null;
  /** Homologação: endereço público informado pelo operador (host autorizado); nulo em produção. */
  link_override: string | null;
  homologation: boolean;
  republish_of: string | null;
  requested_by: string;
  attempts: number;
  next_attempt_at: string | null;
  external_post_id: string | null;
  external_url: string | null;
  shared_at: string | null;
  error_kind: SocialErrorKind | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  /** Presente nas linhas reservadas pelo worker (`select *`): tipo do pedido e fotos (preview.kind = 'photos'). */
  preview?: Record<string, unknown> | null;
}

/** Pedido "só fotos": fotos da própria matéria, sem link nem cartão (preview.kind = 'photos' + preview.mediaIds). */
export const SOCIAL_PHOTOS_MAX = 10;
export function socialPhotoMediaIds(preview: unknown): string[] | null {
  if (!preview || typeof preview !== "object") return null;
  const record = preview as Record<string, unknown>;
  if (record.kind !== "photos" || !Array.isArray(record.mediaIds)) return null;
  const ids = record.mediaIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));
  return ids.length >= 1 && ids.length <= SOCIAL_PHOTOS_MAX && ids.length === record.mediaIds.length ? ids : null;
}

/** Colunas lidas pelo sistema (nunca há token na tabela). */
export const SOCIAL_PUBLICATION_COLUMNS =
  "id,article_id,network,mode,status,message,scheduled_for,link_url,link_override,homologation,republish_of,requested_by,attempts,next_attempt_at," +
  "external_post_id,external_url,shared_at,error_kind,last_error,created_at,updated_at";

/** Resultado de uma tentativa de publicação numa rede. `uncertain` = não se sabe se a rede recebeu: nunca reenviar sozinho. */
export type SocialPublishOutcome =
  | { kind: "published"; externalId: string; externalUrl: string }
  | { kind: "retry"; errorKind: SocialErrorKind; message: string }
  | { kind: "failed"; errorKind: SocialErrorKind; message: string }
  | { kind: "uncertain"; errorKind: SocialErrorKind; message: string };

export interface SocialPublisher {
  network: SocialNetwork;
  /** Pede à rede para reler as tags Open Graph do link (cartão atualizado). Não publica nada. */
  refreshLinkPreview(link: string): Promise<{ kind: "ok" } | { kind: "retry" | "failed"; errorKind: SocialErrorKind; message: string }>;
  /** Publica o texto com o link (cartão nativo da rede). */
  publishLink(input: { message: string; link: string }): Promise<SocialPublishOutcome>;
  /** Publica só as imagens (URLs públicas https), com legenda opcional e sem link. Uma foto = post de foto; várias = um post com várias fotos. */
  publishPhotos(input: { caption: string; urls: string[] }): Promise<SocialPublishOutcome>;
}
