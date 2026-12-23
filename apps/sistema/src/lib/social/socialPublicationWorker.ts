import { socialPhotoMediaIds, type SocialErrorKind, type SocialPublicationRow, type SocialPublisher } from "./socialTypes";
import { articlePublicUrl } from "./publicSiteUrl";
import {
  inspectPublicPage,
  validateHomologationLink,
  verifyHomologationPage,
  verifyProductionPage,
  type ProofArticle,
  type ProofResult,
} from "./socialLinkProof";

/**
 * Processa os compartilhamentos vencidos (reservados atomicamente no banco por claim_social_publications).
 * Ordem por item: matéria publicada → página acessível no domínio oficial com og:url idêntico → Meta relê as tags
 * (scrape) → publicação do link. Qualquer falha ANTES da publicação é segura para repetir (com espera crescente, no
 * máximo 4 tentativas). Falha na publicação sem resposta conclusiva vira "uncertain" e nunca é repetida sozinha.
 *
 * Homologação (pedido com link_override, antes da troca do DNS): o link é o endereço público informado pelo operador,
 * em host autorizado, com correspondência comprovada à matéria (socialLinkProof). Sem pg_cron nessa fase, qualquer falha
 * antes da publicação vira Falha imediata (o operador decide tentar de novo).
 */
export const MAX_AUTOMATIC_ATTEMPTS = 4;
const RETRY_MINUTES = [5, 15, 60];

export function retryDelayMinutes(attempts: number): number {
  return RETRY_MINUTES[Math.min(Math.max(attempts, 1), RETRY_MINUTES.length) - 1];
}

export type FinishInput = {
  outcome: "published" | "failed" | "uncertain" | "retry";
  externalPostId?: string;
  externalUrl?: string;
  linkUrl?: string;
  errorKind?: SocialErrorKind;
  error?: string;
  retryAt?: string;
};

export interface SocialWorkerDeps {
  claim(limit: number): Promise<SocialPublicationRow[]>;
  loadArticle(id: string): Promise<{ slug: string | null; status: string; published_at: string | null; title?: string; origin?: string } | null>;
  finish(id: string, input: FinishInput): Promise<void>;
  /** Sem `proof`: regra de produção (endereço oficial). Com `proof`: regra de homologação (correspondência comprovada). */
  checkPublicPage(link: string, proof?: ProofArticle): Promise<ProofResult>;
  publisher: SocialPublisher;
  /** Endereço oficial do portal (produção); nulo enquanto o domínio não estiver liberado. */
  baseUrl: string | null;
  /** Hosts autorizados para homologação (social_publication_settings.homologation_hosts). */
  homologationHosts?: string[];
  /** Modo "só fotos": URLs públicas (https) das fotos escolhidas, na ordem do pedido; vazio/incompleto = indisponível. */
  loadPhotoUrls?(articleId: string, mediaIds: string[]): Promise<string[]>;
  now?: () => Date;
}

export interface SocialWorkerReport { claimed: number; published: number; retried: number; failed: number; uncertain: number }

export async function processSocialPublications(deps: SocialWorkerDeps, limit = 5): Promise<SocialWorkerReport> {
  const report: SocialWorkerReport = { claimed: 0, published: 0, retried: 0, failed: 0, uncertain: 0 };
  const rows = await deps.claim(limit);
  report.claimed = rows.length;
  const now = deps.now ?? (() => new Date());

  for (const row of rows) {
    // Falhas antes da publicação: nova tentativa programada, até o limite; depois, falha visível ao operador.
    const retryOrFail = async (kind: SocialErrorKind, message: string, linkUrl?: string): Promise<void> => {
      if (row.homologation) {
        await deps.finish(row.id, { outcome: "failed", errorKind: kind, error: message, linkUrl });
        report.failed++;
        return;
      }
      if (row.attempts >= MAX_AUTOMATIC_ATTEMPTS) {
        await deps.finish(row.id, { outcome: "failed", errorKind: kind, error: message + " (tentativas esgotadas)", linkUrl });
        report.failed++;
        return;
      }
      const retryAt = new Date(now().getTime() + retryDelayMinutes(row.attempts) * 60_000).toISOString();
      await deps.finish(row.id, { outcome: "retry", errorKind: kind, error: message, retryAt, linkUrl });
      report.retried++;
    };

    try {
      const article = await deps.loadArticle(row.article_id);
      // O banco já só reserva matérias no ar; esta conferência cobre a corrida "despublicada entre a reserva e o envio".
      if (!article || article.status !== "published" || !article.slug
          || (article.published_at && Date.parse(article.published_at) > now().getTime())) {
        if (row.homologation) {
          await deps.finish(row.id, { outcome: "failed", errorKind: "site_unavailable", error: "A matéria não está publicada no sistema." });
          report.failed++;
        } else {
          await deps.finish(row.id, { outcome: "retry", errorKind: "site_unavailable", error: "A matéria não está publicada no portal.", retryAt: new Date(now().getTime() + 60 * 60_000).toISOString() });
          report.retried++;
        }
        continue;
      }

      // "Só fotos": sem link, sem prova de página, sem domínio — só as imagens da própria matéria na Página.
      if (row.preview && (row.preview as Record<string, unknown>).kind === "photos") {
        const mediaIds = socialPhotoMediaIds(row.preview);
        const urls = mediaIds && deps.loadPhotoUrls ? await deps.loadPhotoUrls(row.article_id, mediaIds) : [];
        if (!mediaIds || urls.length !== mediaIds.length) {
          await deps.finish(row.id, { outcome: "failed", errorKind: "rejected", error: "As fotos escolhidas não estão mais disponíveis na matéria. Refaça a seleção." });
          report.failed++;
          continue;
        }
        const posted = await deps.publisher.publishPhotos({ caption: row.message, urls });
        if (posted.kind === "published") {
          await deps.finish(row.id, { outcome: "published", externalPostId: posted.externalId, externalUrl: posted.externalUrl });
          report.published++;
        } else if (posted.kind === "retry") {
          await retryOrFail(posted.errorKind, posted.message);
        } else if (posted.kind === "uncertain") {
          await deps.finish(row.id, { outcome: "uncertain", errorKind: posted.errorKind, error: posted.message });
          report.uncertain++;
        } else {
          await deps.finish(row.id, { outcome: "failed", errorKind: posted.errorKind, error: posted.message });
          report.failed++;
        }
        continue;
      }

      let link: string;
      let proof: ProofArticle | undefined;
      if (row.link_override) {
        const invalid = validateHomologationLink(row.link_override, deps.homologationHosts ?? []);
        if (invalid || !row.homologation) {
          await deps.finish(row.id, { outcome: "failed", errorKind: "domain_not_allowed", error: invalid ?? "Endereço avulso só é aceito em homologação." });
          report.failed++;
          continue;
        }
        link = row.link_override;
        proof = { title: article.title ?? "", slug: article.slug, origin: article.origin ?? "" };
      } else {
        if (!deps.baseUrl) {
          await deps.finish(row.id, { outcome: "failed", errorKind: "domain_not_allowed", error: "Domínio oficial do portal ainda não liberado para compartilhamento." });
          report.failed++;
          continue;
        }
        link = articlePublicUrl(deps.baseUrl, article.slug);
      }

      const page = await deps.checkPublicPage(link, proof);
      if (!page.ok) {
        await retryOrFail("site_unavailable", page.message, link);
        continue;
      }

      const refreshed = await deps.publisher.refreshLinkPreview(link);
      if (refreshed.kind !== "ok") {
        if (refreshed.kind === "failed") {
          await deps.finish(row.id, { outcome: "failed", errorKind: refreshed.errorKind, error: refreshed.message, linkUrl: link });
          report.failed++;
        } else {
          await retryOrFail(refreshed.errorKind, refreshed.message, link);
        }
        continue;
      }

      const result = await deps.publisher.publishLink({ message: row.message, link });
      if (result.kind === "published") {
        await deps.finish(row.id, { outcome: "published", externalPostId: result.externalId, externalUrl: result.externalUrl, linkUrl: link });
        report.published++;
      } else if (result.kind === "retry") {
        // Só chega aqui com recusa explícita da Meta (ex.: limite de chamadas): nada foi publicado.
        await retryOrFail(result.errorKind, result.message, link);
      } else if (result.kind === "uncertain") {
        await deps.finish(row.id, { outcome: "uncertain", errorKind: result.errorKind, error: result.message, linkUrl: link });
        report.uncertain++;
      } else {
        await deps.finish(row.id, { outcome: "failed", errorKind: result.errorKind, error: result.message, linkUrl: link });
        report.failed++;
      }
    } catch (error) {
      // Erro interno inesperado: não sabemos em que ponto parou — tratar como incerto (nunca reenviar sozinho).
      await deps.finish(row.id, {
        outcome: "uncertain", errorKind: "uncertain",
        error: "Erro interno durante o envio (" + (error instanceof Error ? error.message.slice(0, 120) : "desconhecido") + "). Confira a Página.",
      }).catch(() => undefined);
      report.uncertain++;
    }
  }
  return report;
}

/**
 * Conferência pública antes de publicar, como o robô da Meta enxerga (socialLinkProof): 200 sem redirecionamento,
 * og:url idêntico ao link e imagem do cartão acessível; em homologação, também título e identificador da matéria.
 */
export function createPublicPageChecker(fetchImpl: (input: string, init: RequestInit) => Promise<Response> = fetch) {
  return async function checkPublicPage(link: string, proof?: ProofArticle): Promise<ProofResult> {
    const page = await inspectPublicPage(link, fetchImpl);
    if ("error" in page) return { ok: false, message: page.error };
    return proof ? verifyHomologationPage(page, link, proof) : verifyProductionPage(page, link);
  };
}
