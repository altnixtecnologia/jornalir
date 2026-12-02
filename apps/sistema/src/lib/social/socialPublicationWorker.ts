import type { SocialErrorKind, SocialPublicationRow, SocialPublisher } from "./socialTypes";
import { articlePublicUrl } from "./publicSiteUrl";

/**
 * Processa os compartilhamentos vencidos (reservados atomicamente no banco por claim_social_publications).
 * Ordem por item: matéria publicada → página acessível no domínio oficial com og:url idêntico → Meta relê as tags
 * (scrape) → publicação do link. Qualquer falha ANTES da publicação é segura para repetir (com espera crescente, no
 * máximo 4 tentativas). Falha na publicação sem resposta conclusiva vira "uncertain" e nunca é repetida sozinha.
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
  loadArticle(id: string): Promise<{ slug: string | null; status: string; published_at: string | null } | null>;
  finish(id: string, input: FinishInput): Promise<void>;
  checkPublicPage(link: string): Promise<{ ok: true } | { ok: false; message: string }>;
  publisher: SocialPublisher;
  baseUrl: string;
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
        await deps.finish(row.id, { outcome: "retry", errorKind: "site_unavailable", error: "A matéria não está publicada no portal.", retryAt: new Date(now().getTime() + 60 * 60_000).toISOString() });
        report.retried++;
        continue;
      }
      const link = articlePublicUrl(deps.baseUrl, article.slug);

      const page = await deps.checkPublicPage(link);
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

const OG_URL = /<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i;
const OG_IMAGE = /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i;
function metaContent(tag: string | undefined): string | null {
  if (!tag) return null;
  const match = /\bcontent=["']([^"']*)["']/i.exec(tag);
  return match ? match[1].replace(/&amp;/g, "&") : null;
}
function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href.replace(/\/$/, "") === new URL(b).href.replace(/\/$/, "");
  } catch {
    return false;
  }
}

/**
 * Conferência pública antes de publicar, como o robô da Meta enxerga: 200 sem redirecionamento, og:url igual ao link
 * (garante domínio oficial já apontado ao portal novo) e imagem do cartão acessível.
 */
export function createPublicPageChecker(fetchImpl: (input: string, init: RequestInit) => Promise<Response> = fetch) {
  const headers = { "User-Agent": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", Accept: "text/html" };
  return async function checkPublicPage(link: string): Promise<{ ok: true } | { ok: false; message: string }> {
    let html = "";
    try {
      const response = await fetchImpl(link, { method: "GET", headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (response.status !== 200) {
        return { ok: false, message: `A matéria não respondeu no domínio oficial (HTTP ${response.status}).` };
      }
      html = (await response.text()).slice(0, 1_000_000);
    } catch (error) {
      return { ok: false, message: "A matéria não respondeu no domínio oficial (" + (error instanceof Error ? error.name : "falha") + ")." };
    }
    const ogUrl = metaContent(OG_URL.exec(html)?.[0]);
    if (!ogUrl || !sameUrl(ogUrl, link)) {
      return { ok: false, message: "A página não informa este endereço oficial em og:url (domínio ou portal ainda não migrado)." };
    }
    const image = metaContent(OG_IMAGE.exec(html)?.[0]);
    if (image) {
      try {
        const response = await fetchImpl(image, { method: "HEAD", headers: { "User-Agent": headers["User-Agent"] }, cache: "no-store", signal: AbortSignal.timeout(10000) });
        const type = response.headers.get("content-type") ?? "";
        if (!response.ok || !type.startsWith("image/")) {
          return { ok: false, message: `A imagem do cartão não está acessível publicamente (HTTP ${response.status}).` };
        }
      } catch {
        return { ok: false, message: "A imagem do cartão não respondeu." };
      }
    }
    return { ok: true };
  };
}
