import type { FinishInput } from "./socialPublicationWorker";
import type { SocialPublicationRow, SocialPublishOutcome } from "./socialTypes";
import { planInstagramSlides, type InstagramPhoto, type InstagramSlide } from "./instagramSlides";
import type { InstagramTempStorage } from "./instagramRender.server";

/**
 * Worker do Instagram (somente "Compartilhar agora", processado na hora pelo próprio pedido do operador).
 * Fluxo por pedido: matéria publicada → fotos (capa + galeria) → plano de quadros → gera/reaproveita os JPEG 4:5 no
 * armazenamento temporário → API oficial (foto única ou carrossel) → resultado no histórico → apaga os temporários.
 * Qualquer falha antes de media_publish = "Falha" (nada publicado; o operador repete). Sem resposta na publicação =
 * "Situação incerta" (nunca reenviada sozinha). Mais de 39 fotos só com confirmação explícita gravada no pedido.
 */
export interface InstagramWorkerDeps {
  claim(limit: number): Promise<Array<SocialPublicationRow & { preview?: Record<string, unknown> | null }>>;
  loadArticle(id: string): Promise<{ status: string; published_at: string | null; photos: InstagramPhoto[] } | null>;
  finish(id: string, input: FinishInput): Promise<void>;
  storage: InstagramTempStorage;
  fetchSource(url: string): Promise<Buffer>;
  render(slide: InstagramSlide, sources: Buffer[]): Promise<Buffer>;
  slideKey(publicationId: string, slide: InstagramSlide): string;
  publisher: {
    publishImages(input: { imageUrls: string[]; caption: string }): Promise<SocialPublishOutcome>;
    /** Cota/credencial conferidas antes de gerar as imagens (opcional). */
    checkQuota?(): Promise<{ ok: true } | SocialPublishOutcome>;
  };
  /** Quadros gerados em paralelo (limitado). */
  concurrency?: number;
}

export interface InstagramWorkerReport { claimed: number; published: number; failed: number; uncertain: number; generated: number; reused: number }

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index], index);
    }
  }));
  return out;
}

export async function processInstagramPublications(deps: InstagramWorkerDeps, limit = 2): Promise<InstagramWorkerReport> {
  const report: InstagramWorkerReport = { claimed: 0, published: 0, failed: 0, uncertain: 0, generated: 0, reused: 0 };
  const rows = await deps.claim(limit);
  report.claimed = rows.length;
  for (const row of rows) {
    const fail = async (message: string, errorKind: FinishInput["errorKind"] = "rejected") => {
      await deps.finish(row.id, { outcome: "failed", errorKind, error: message.slice(0, 280) });
      report.failed++;
    };
    try {
      const article = await deps.loadArticle(row.article_id);
      if (!article || article.status !== "published" || !article.published_at) { await fail("A matéria precisa estar publicada."); continue; }
      const plan = planInstagramSlides(article.photos);
      if (!plan.total) { await fail("A matéria não tem fotografias: o Instagram exige ao menos uma imagem."); continue; }
      if (plan.excess.length && row.preview?.excessConfirmed !== true) {
        await fail(`A matéria tem ${plan.total} fotos; cabem ${plan.used}. Confirme a publicação sem as ${plan.excess.length} excedentes.`);
        continue;
      }
      if (deps.publisher.checkQuota) {
        const quota = await deps.publisher.checkQuota();
        if ("kind" in quota && quota.kind !== "published") { await fail(quota.message, quota.errorKind); continue; }
      }
      let urls: string[];
      try {
        urls = await mapLimited(plan.slides, deps.concurrency ?? 3, async (slide) => {
          const key = deps.slideKey(row.id, slide);
          if (await deps.storage.exists(key)) { report.reused++; return deps.storage.publicUrl(key); }
          const sources = await Promise.all(slide.photos.map((photo) => deps.fetchSource(photo.url)));
          await deps.storage.put(key, await deps.render(slide, sources));
          report.generated++;
          return deps.storage.publicUrl(key);
        });
      } catch (error) {
        await fail("Não foi possível preparar as imagens: " + (error instanceof Error ? error.message : "falha"), "site_unavailable");
        continue;
      }
      const outcome = await deps.publisher.publishImages({ imageUrls: urls, caption: row.message ?? "" });
      if (outcome.kind === "published") {
        await deps.finish(row.id, { outcome: "published", externalPostId: outcome.externalId, externalUrl: outcome.externalUrl });
        report.published++;
        // A Meta já copiou as imagens: os temporários deixam de ser necessários.
        await deps.storage.removePublication(row.id).catch(() => undefined);
      } else if (outcome.kind === "uncertain") {
        await deps.finish(row.id, { outcome: "uncertain", errorKind: outcome.errorKind, error: outcome.message });
        report.uncertain++;
      } else {
        // "retry" vira falha visível: no Instagram não há reenvio automático (o operador decide).
        await fail(outcome.message, outcome.errorKind);
      }
    } catch {
      // Exceção inesperada depois de reservar: não se sabe se chegou a publicar.
      await deps.finish(row.id, { outcome: "uncertain", errorKind: "interrupted", error: "Processamento interrompido. Confira o perfil do Instagram antes de tentar de novo." }).catch(() => undefined);
      report.uncertain++;
    }
  }
  return report;
}
