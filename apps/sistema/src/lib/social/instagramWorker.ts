import { createHash } from "node:crypto";
import type { FinishInput } from "./socialPublicationWorker";
import type { SocialErrorKind, SocialPublicationRow, SocialPublishOutcome } from "./socialTypes";
import { applyInstagramSelection, planInstagramSlides, type InstagramPhoto, type InstagramSlide } from "./instagramSlides";
import type { InstagramTempStorage } from "./instagramRender.server";
import { mapLimited } from "./mapLimited";

/**
 * Worker do Instagram em ETAPAS DURÁVEIS (03/12/2026). Fora da requisição do editor: acionado pelo banco quando há
 * pedido na fila (/api/cron/instagram-publications), um pedido por execução, com orçamento de tempo bem abaixo do
 * limite da função. Cada etapa grava o progresso no próprio pedido (social_publications.progress):
 *   1. quadros 4:5 no armazenamento temporário (reaproveitados se já existirem);
 *   2. contêineres de cada foto na Meta (carrossel), em paralelo limitado, sempre na ordem dos quadros — reaproveitados
 *      enquanto válidos (< 23 h);
 *   3. contêiner final (foto única com legenda, ou carrossel com os filhos na ordem + legenda);
 *   4. espera curta e limitada pela situação FINISHED;
 *   5. publishAttemptedAt GRAVADO e só então media_publish.
 * Tempo da execução acabando: o pedido volta à fila com o progresso (yield) e a próxima execução continua de onde parou.
 * Interrupção sem aviso (queda/timeout): o vigia do banco retoma pela etapa gravada. Pedido com publishAttemptedAt
 * nunca é publicado de novo: vira "Situação incerta" (com a situação do contêiner lida na Meta, quando possível).
 * Falha antes da publicação = "Falha" (nada publicado; "Tentar novamente" reaproveita quadros e contêineres).
 */
export type InstagramStage = "images" | "containers" | "container" | "waiting" | "publishing";

export interface InstagramProgress {
  /** slideKey → endereço público do quadro já gravado. */
  slides?: Record<string, string>;
  /** slideKey → contêiner do item do carrossel. */
  items?: Record<string, { id: string; at: string }>;
  /** Contêiner final; sig = hash dos filhos/quadro + legenda (mudou algo => contêiner novo). */
  container?: { id: string; at: string; sig: string };
  waits?: number;
  publishAttemptedAt?: string;
  counts?: { stage: InstagramStage; total: number; images: number; containers: number };
  steps?: number;
  autoResumes?: number;
  [key: string]: unknown;
}

export type InstagramWorkRow = SocialPublicationRow & { preview?: Record<string, unknown> | null; progress?: InstagramProgress | null };

export interface InstagramStepPublisher {
  /** Cota/credencial conferidas antes de gerar as imagens (primeira etapa de cada tentativa). */
  checkQuota?(): Promise<{ ok: true } | SocialPublishOutcome>;
  createImageContainer(input: { imageUrl: string; caption?: string; carouselItem?: boolean; label: string }): Promise<{ id: string } | SocialPublishOutcome>;
  createCarouselContainer(input: { children: string[]; caption: string }): Promise<{ id: string } | SocialPublishOutcome>;
  containerStatus(id: string): Promise<string>;
  publishContainer(id: string): Promise<SocialPublishOutcome>;
}

export interface InstagramWorkerDeps {
  claim(limit: number): Promise<InstagramWorkRow[]>;
  loadArticle(id: string): Promise<{ status: string; published_at: string | null; photos: InstagramPhoto[] } | null>;
  /** Grava o progresso e renova o sinal de vida. false = o pedido não está mais em processamento (parar já). */
  checkpoint(id: string, progress: InstagramProgress): Promise<boolean>;
  /** Devolve o pedido à fila com o progresso (a próxima execução continua). */
  yieldStep(id: string, progress: InstagramProgress): Promise<boolean>;
  finish(id: string, input: FinishInput): Promise<void>;
  storage: InstagramTempStorage;
  fetchSource(url: string): Promise<Buffer>;
  render(slide: InstagramSlide, sources: Buffer[]): Promise<Buffer>;
  slideKey(publicationId: string, slide: InstagramSlide): string;
  publisher: InstagramStepPublisher;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Tempo de trabalho por execução (padrão 40 s, para função de 60 s). */
  budgetMs?: number;
  /** Folga mínima para iniciar uma operação na Meta/armazenamento (padrão 8 s). */
  reserveMs?: number;
  /** Folga mínima para chamar media_publish (padrão 15 s). */
  publishReserveMs?: number;
  renderConcurrency?: number;
  containerConcurrency?: number;
  containerMaxAgeMs?: number;
  statusIntervalMs?: number;
  /** Consultas de situação do contêiner final, somando todas as execuções (padrão 10). */
  maxStatusChecks?: number;
  /** Execuções por tentativa (padrão 12). */
  maxSteps?: number;
}

export interface InstagramWorkerReport {
  claimed: number; published: number; failed: number; uncertain: number; yielded: number;
  generated: number; reused: number; containersCreated: number; containersReused: number;
}

class LostClaim extends Error {}

const HOUR = 3_600_000;
type Failure = { message: string; errorKind: SocialErrorKind };

function sig(parts: string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 32);
}

function asFailure(outcome: SocialPublishOutcome): Failure {
  return outcome.kind === "published"
    ? { message: "Resposta inesperada da Meta antes da publicação.", errorKind: "uncertain" }
    : { message: outcome.message, errorKind: outcome.errorKind };
}

export async function processInstagramPublications(deps: InstagramWorkerDeps, limit = 1): Promise<InstagramWorkerReport> {
  const report: InstagramWorkerReport = { claimed: 0, published: 0, failed: 0, uncertain: 0, yielded: 0, generated: 0, reused: 0, containersCreated: 0, containersReused: 0 };
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const budget = deps.budgetMs ?? 40_000;
  const reserve = deps.reserveMs ?? 8_000;
  const publishReserve = deps.publishReserveMs ?? 15_000;
  const maxAge = deps.containerMaxAgeMs ?? 23 * HOUR;
  const interval = deps.statusIntervalMs ?? 3_000;
  const maxChecks = deps.maxStatusChecks ?? 10;
  const maxSteps = deps.maxSteps ?? 12;
  const started = now();
  const left = () => budget - (now() - started);
  const iso = () => new Date(now()).toISOString();

  const rows = await deps.claim(limit);
  report.claimed = rows.length;
  for (const row of rows) {
    const progress: InstagramProgress = { ...(row.progress ?? {}) };
    let publishing = false;
    const save = async () => { if (!(await deps.checkpoint(row.id, progress))) throw new LostClaim(); };
    // Gravação incremental durante as etapas paralelas: uma por vez, agrupando o que concluir nesse intervalo — uma
    // queda no meio perde no máximo os itens em andamento.
    let saving: Promise<void> | null = null;
    let dirty = false;
    const saveSoon = (): Promise<void> => {
      dirty = true;
      saving ??= (async () => { try { while (dirty) { dirty = false; await save(); } } finally { saving = null; } })();
      return saving;
    };
    const pause = async () => { await deps.yieldStep(row.id, progress); report.yielded++; };
    const fail = async (message: string, errorKind: SocialErrorKind = "rejected") => {
      await deps.finish(row.id, { outcome: "failed", errorKind, error: message.slice(0, 280) });
      report.failed++;
    };
    const uncertain = async (message: string, errorKind: SocialErrorKind = "interrupted") => {
      await deps.finish(row.id, { outcome: "uncertain", errorKind, error: message.slice(0, 280) });
      report.uncertain++;
    };

    try {
      // 0) A publicação já foi pedida à Meta numa execução interrompida: NUNCA repetir. Só informar o que a Meta diz.
      if (progress.publishAttemptedAt) {
        const status = progress.container ? await deps.publisher.containerStatus(progress.container.id).catch(() => "") : "";
        await uncertain(status === "PUBLISHED"
          ? "A Meta indica que esta publicação FOI criada, mas a confirmação se perdeu. Confira o perfil do Instagram; não repita."
          : status === "FINISHED"
            ? "Interrompido ao publicar; a Meta indica que a publicação NÃO foi concluída. Confira o perfil e, se não aparecer, use “Conferir e tentar novamente”."
            : "Processamento interrompido depois do pedido de publicação à Meta. Confira o perfil do Instagram antes de tentar de novo.");
        continue;
      }
      if ((progress.steps ?? 1) > maxSteps) {
        await fail("O processamento não terminou depois de várias etapas. Nada foi publicado; tente novamente.", "temporary");
        continue;
      }

      const article = await deps.loadArticle(row.article_id);
      if (!article || article.status !== "published" || !article.published_at) { await fail("A matéria precisa estar publicada."); continue; }
      // Seleção do operador gravada no pedido (vale em todas as etapas e na nova tentativa); pedidos sem seleção usam
      // todas as fotos (regra anterior).
      let chosen = article.photos;
      if (row.preview && Array.isArray(row.preview.selectedMediaIds)) {
        const selection = applyInstagramSelection(article.photos, row.preview.selectedMediaIds);
        if ("error" in selection) { await fail(selection.error); continue; }
        chosen = selection.photos;
      }
      const plan = planInstagramSlides(chosen);
      if (!plan.total) { await fail("A matéria não tem fotografias: o Instagram exige ao menos uma imagem."); continue; }
      if (plan.excess.length && row.preview?.excessConfirmed !== true) {
        await fail(`A matéria tem ${plan.total} fotos; cabem ${plan.used}. Confirme a publicação sem as ${plan.excess.length} excedentes.`);
        continue;
      }
      // Cota/credencial: só na primeira etapa de cada tentativa (antes de gerar qualquer imagem).
      if ((progress.steps ?? 1) <= 1 && deps.publisher.checkQuota) {
        const quota = await deps.publisher.checkQuota();
        if ("kind" in quota && quota.kind !== "published") { await fail(quota.message, quota.errorKind); continue; }
      }

      const keys = plan.slides.map((slide) => deps.slideKey(row.id, slide));
      const slides: Record<string, string> = (progress.slides = { ...(progress.slides ?? {}) });
      const items: Record<string, { id: string; at: string }> = (progress.items = { ...(progress.items ?? {}) });
      const carousel = plan.slides.length > 1;
      const validItem = (key: string) => {
        const item = items[key];
        return Boolean(item && now() - Date.parse(item.at) < maxAge);
      };
      const setCounts = (stage: InstagramStage) => {
        progress.counts = {
          stage, total: keys.length,
          images: keys.filter((key) => slides[key]).length,
          containers: carousel ? keys.filter(validItem).length : 0,
        };
      };

      // 1) Quadros
      const pendingImages = keys.map((key, index) => ({ key, index })).filter(({ key }) => !slides[key]);
      if (pendingImages.length) {
        setCounts("images");
        try {
          await mapLimited(pendingImages, deps.renderConcurrency ?? 3, async ({ key, index }) => {
            if (await deps.storage.exists(key)) { report.reused++; }
            else {
              const slide = plan.slides[index];
              const sources = await Promise.all(slide.photos.map((photo) => deps.fetchSource(photo.url)));
              await deps.storage.put(key, await deps.render(slide, sources));
              report.generated++;
            }
            slides[key] = deps.storage.publicUrl(key);
            setCounts("images");
            await saveSoon();
          }, () => left() > reserve);
        } catch (error) {
          if (error instanceof LostClaim) throw error;
          setCounts("images");
          await save();
          await fail("Não foi possível preparar as imagens: " + (error instanceof Error ? error.message : "falha"), "site_unavailable");
          continue;
        }
        setCounts("images");
        await save();
        if (keys.some((key) => !slides[key])) { await pause(); continue; }
      }

      // 2) Contêineres de cada foto (carrossel), em paralelo limitado; a ordem vem da chave do quadro, nunca do término.
      if (carousel) {
        const pendingItems = keys.map((key, index) => ({ key, index })).filter(({ key }) => !validItem(key));
        report.containersReused += keys.length - pendingItems.length;
        if (pendingItems.length) {
          setCounts("containers");
          const state: { failure: Failure | null } = { failure: null };
          await mapLimited(pendingItems, deps.containerConcurrency ?? 4, async ({ key, index }) => {
            const result = await deps.publisher.createImageContainer({ imageUrl: slides[key], carouselItem: true, label: `a imagem ${index + 1}` });
            if ("id" in result) {
              items[key] = { id: result.id, at: iso() };
              report.containersCreated++;
              setCounts("containers");
              await saveSoon();
            } else state.failure ??= asFailure(result);
          }, () => state.failure === null && left() > reserve);
          setCounts("containers");
          await save();
          if (state.failure) { await fail(state.failure.message, state.failure.errorKind); continue; }
          if (keys.some((key) => !validItem(key))) { await pause(); continue; }
        }
      }

      // 3) Contêiner final
      const caption = (row.message ?? "").trim();
      const signature = carousel ? sig(["carousel", ...keys.map((key) => items[key].id), caption]) : sig(["single", slides[keys[0]], caption]);
      const current = progress.container;
      if (!current || current.sig !== signature || now() - Date.parse(current.at) >= maxAge) {
        setCounts("container");
        if (left() < reserve) { await pause(); continue; }
        const created = carousel
          ? await deps.publisher.createCarouselContainer({ children: keys.map((key) => items[key].id), caption })
          : await deps.publisher.createImageContainer({ imageUrl: slides[keys[0]], caption, label: "a imagem" });
        if (!("id" in created)) {
          await save();
          const failure = asFailure(created);
          await fail(failure.message, failure.errorKind);
          continue;
        }
        progress.container = { id: created.id, at: iso(), sig: signature };
        progress.waits = 0;
        report.containersCreated++;
        await save();
      }
      const containerId = progress.container!.id;

      // 4) Espera curta e limitada pela situação FINISHED (continua noutra execução se o tempo acabar).
      setCounts("waiting");
      let ready = false;
      for (;;) {
        const status = await deps.publisher.containerStatus(containerId);
        if (status === "FINISHED") { ready = true; break; }
        if (status === "PUBLISHED") {
          await uncertain("A Meta indica que este conteúdo já foi publicado. Confira o perfil do Instagram; não repita.", "uncertain");
          break;
        }
        if (status === "ERROR" || status === "EXPIRED") {
          delete progress.container;
          await save();
          await fail(`O Instagram não aceitou as imagens (situação ${status}). Nada foi publicado; tente novamente.`, "rejected");
          break;
        }
        progress.waits = (progress.waits ?? 0) + 1;
        if (progress.waits >= maxChecks) {
          await save();
          await fail("A Meta ainda processava as imagens. Nada foi publicado; tente novamente em instantes.", "temporary");
          break;
        }
        if (left() < reserve + interval) { await save(); await pause(); break; }
        await sleep(interval);
      }
      if (!ready) continue;

      // 5) Publicação: marca gravada ANTES; sem a marca gravada, não publica.
      if (left() < publishReserve) { await save(); await pause(); continue; }
      progress.publishAttemptedAt = iso();
      setCounts("publishing");
      await save();
      publishing = true;
      const outcome = await deps.publisher.publishContainer(containerId);
      if (outcome.kind === "published") {
        await deps.finish(row.id, { outcome: "published", externalPostId: outcome.externalId, externalUrl: outcome.externalUrl });
        report.published++;
        // A Meta já copiou as imagens: os temporários deixam de ser necessários.
        await deps.storage.removePublication(row.id).catch(() => undefined);
      } else if (outcome.kind === "uncertain") {
        await uncertain(outcome.message, outcome.errorKind);
      } else {
        // "retry" vira falha visível: no Instagram não há reenvio automático (o operador decide).
        await fail(outcome.message, outcome.errorKind);
      }
    } catch (error) {
      if (error instanceof LostClaim) continue; // o pedido saiu de "processando" (vigia): nada a fazer aqui.
      // Só é incerto se media_publish chegou a ser chamado; antes disso nada foi publicado.
      if (publishing) {
        await uncertain("Processamento interrompido durante a publicação. Confira o perfil do Instagram antes de tentar de novo.").catch(() => undefined);
      } else {
        await fail("Falha inesperada ao processar o compartilhamento. Nada foi publicado; tente novamente.", "temporary").catch(() => undefined);
      }
    }
  }
  return report;
}
