import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  processInstagramPublications,
  type InstagramProgress,
  type InstagramStepPublisher,
  type InstagramWorkerDeps,
  type InstagramWorkRow,
} from "../src/lib/social/instagramWorker";
import { planInstagramSlides, type InstagramPhoto, type InstagramSlide } from "../src/lib/social/instagramSlides";
import { createInstagramPublisher } from "../src/lib/social/instagramGraph";
import { mapLimited } from "../src/lib/social/mapLimited";
import { describeInstagramProgress } from "../src/lib/social/instagramProgressText";
import type { FinishInput } from "../src/lib/social/socialPublicationWorker";

/**
 * Instagram em etapas duráveis (03/12/2026) — simulação com latência realista em escala reduzida (1 s de produção =
 * 25 ms aqui): orçamento de 40 s por execução, função de 60 s, Meta criando contêineres em 0,6–1,8 s, quadros em 1,2 s.
 * "Morte" da função = a execução para de existir no meio (nada mais é gravado), como no timeout da Vercel.
 */
const SCALE = 25; // ms por segundo de produção
const s = (seconds: number) => Math.round(seconds * SCALE);
const delay = (msValue: number) => new Promise<void>((resolve) => setTimeout(resolve, msValue));
const never = <T>() => new Promise<T>(() => undefined);
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
// m1 é a capa do portal (como em orderInstagramPhotos).
const photos = (n: number): InstagramPhoto[] => Array.from({ length: n }, (_, i) => ({ mediaId: "m" + (i + 1), url: `https://cdn.test/${i + 1}.webp`, ...(i === 0 ? { cover: true } : {}) }));
const ID = "00000000-0000-4000-8000-0000000000aa";
const keyOf = (id: string, slide: InstagramSlide) => `social-temp/instagram/${id}/${slide.photos.map((p) => p.mediaId).join("-")}.jpg`;

interface SimOptions {
  n: number;
  excessConfirmed?: boolean;
  /** Latências (segundos de produção). */
  render?: number; itemMin?: number; itemMax?: number; carousel?: number; publish?: number; finishAfter?: number;
  /** Falha da Meta ao criar o item de índice informado (só na primeira vez). */
  failItemAt?: number;
  /** Trava (a função morre por timeout) ao criar o item de índice informado, só na primeira execução. */
  hangItemAt?: number;
  /** Trava DEPOIS de a Meta publicar (resposta nunca chega), só na primeira execução. */
  hangAfterPublish?: boolean;
  /** Situação final do contêiner: ERROR. */
  containerError?: boolean;
  /** Seleção do operador gravada no pedido (preview.selectedMediaIds). */
  selected?: string[];
}

class Sim {
  row: InstagramWorkRow & { progress: InstagramProgress };
  finished: FinishInput[] = [];
  stored = new Set<string>();
  rendered = 0;
  removed = 0;
  // Meta
  private seq = 0;
  items = new Map<string, { url: string; at: number }>();
  containers = new Map<string, { kind: "single" | "carousel"; children: string[]; url?: string; caption: string; at: number; published: boolean }>();
  publishes: string[] = [];
  itemCalls = 0;
  inFlight = 0;
  maxInFlight = 0;
  invocations = 0;
  durations: number[] = [];
  private failedOnce = false;

  constructor(public opt: SimOptions) {
    this.row = {
      id: ID, article_id: "a1", network: "instagram", mode: "manual", status: "scheduled", message: "LEGENDA",
      scheduled_for: null, link_url: null, link_override: null, homologation: false, republish_of: null, requested_by: "u",
      attempts: 0, next_attempt_at: null, external_post_id: null, external_url: null, shared_at: null, error_kind: null,
      last_error: null, created_at: "", updated_at: "", preview: { excessConfirmed: Boolean(opt.excessConfirmed), ...(opt.selected ? { selectedMediaIds: opt.selected } : {}) }, progress: {},
    };
  }

  get chosen() { const all = photos(this.opt.n); return this.opt.selected ? all.filter((p) => this.opt.selected!.includes(p.mediaId)) : all; }
  get plan() { return planInstagramSlides(this.chosen); }

  private lat(seconds: number) { return delay(s(seconds)); }

  /** Mesmas regras das RPCs (claim/checkpoint/yield/finish/retry) da migration 20261205100000. */
  private claim(): InstagramWorkRow[] {
    if (this.row.status !== "scheduled") return [];
    const resumable = this.row.progress.resumable === true;
    const { resumable: _drop, ...rest } = this.row.progress;
    this.row = { ...this.row, status: "processing", attempts: this.row.attempts + (resumable ? 0 : 1), progress: { ...rest, steps: (rest.steps ?? 0) + 1 } };
    return [structuredClone(this.row)];
  }

  retry(confirmNotPublished = false) {
    assert.ok(this.row.status === "failed" || this.row.status === "uncertain");
    if (this.row.status === "uncertain") assert.ok(confirmNotPublished);
    const { publishAttemptedAt: _a, container: _c, resumable: _r, autoResumes: _ar, steps: _s, waits: _w, ...rest } = this.row.progress;
    this.row = { ...this.row, status: "scheduled", error_kind: null, last_error: null, progress: rest };
  }

  /** Vigia (pg_cron temporário): pedido parado em "processando". */
  watchdog() {
    if (this.row.status !== "processing") return;
    const p = this.row.progress;
    if (p.publishAttemptedAt) this.row = { ...this.row, status: "uncertain", error_kind: "interrupted", last_error: "Processamento interrompido depois do pedido de publicação à Meta." };
    else if ((p.autoResumes ?? 0) >= 3) this.row = { ...this.row, status: "failed", error_kind: "interrupted" };
    else this.row = { ...this.row, status: "scheduled", progress: { ...p, resumable: true, autoResumes: (p.autoResumes ?? 0) + 1 } };
  }

  private publisher(alive: () => boolean, first: boolean): InstagramStepPublisher {
    const o = this.opt;
    const gate = async <T>(value: T): Promise<T> => (alive() ? value : never<T>());
    return {
      checkQuota: async () => gate({ ok: true as const }),
      createImageContainer: async ({ imageUrl, caption, carouselItem }) => {
        const index = this.itemCalls++;
        this.inFlight++; this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
        try {
          if (carouselItem && first && o.hangItemAt === index) return await never();
          await this.lat((o.itemMin ?? 0.6) + (((index * 7) % 10) / 10) * ((o.itemMax ?? 1.8) - (o.itemMin ?? 0.6)));
          if (carouselItem && o.failItemAt === index && !this.failedOnce) {
            this.failedOnce = true;
            return gate({ kind: "failed" as const, errorKind: "rejected" as const, message: "O Instagram recusou a imagem 5 (código 9004)" });
          }
          const id = "C" + ++this.seq;
          if (carouselItem) this.items.set(id, { url: imageUrl, at: Date.now() });
          else this.containers.set(id, { kind: "single", children: [], url: imageUrl, caption: caption ?? "", at: Date.now(), published: false });
          return gate({ id });
        } finally { this.inFlight--; }
      },
      createCarouselContainer: async ({ children, caption }) => {
        await this.lat(o.carousel ?? 1.5);
        assert.ok(children.length >= 2 && children.length <= 20, "carrossel com 2 a 20 itens");
        for (const child of children) assert.ok(this.items.has(child), "filho inexistente " + child);
        const id = "K" + ++this.seq;
        this.containers.set(id, { kind: "carousel", children, caption, at: Date.now(), published: false });
        return gate({ id });
      },
      containerStatus: async (id) => {
        await this.lat(0.3);
        const c = this.containers.get(id);
        if (!c) return gate("");
        if (c.published) return gate("PUBLISHED");
        if (o.containerError) return gate("ERROR");
        return gate(Date.now() - c.at >= s(o.finishAfter ?? 4) ? "FINISHED" : "IN_PROGRESS");
      },
      publishContainer: async (id) => {
        await this.lat(o.publish ?? 2);
        const c = this.containers.get(id);
        assert.ok(c && !c.published, "publicação de contêiner inexistente ou já publicado");
        c.published = true;
        this.publishes.push(id);
        if (o.hangAfterPublish && first) return never();
        return gate({ kind: "published" as const, externalId: "M" + id, externalUrl: "https://www.instagram.com/p/" + id + "/" });
      },
    };
  }

  /** Uma execução da rota (função de 60 s). */
  async invoke(): Promise<"done" | "killed"> {
    let alive = true;
    const first = this.invocations === 0;
    this.invocations++;
    const gate = async <T>(value: T): Promise<T> => (alive ? value : never<T>());
    const deps: InstagramWorkerDeps = {
      claim: async () => gate(this.claim()),
      loadArticle: async () => gate({ status: "published", published_at: "2026-12-01T00:00:00Z", photos: photos(this.opt.n) }),
      checkpoint: async (_id, progress) => {
        if (!alive) return never();
        if (this.row.status !== "processing") return false;
        const { resumable: _r, ...rest } = structuredClone(progress);
        this.row = { ...this.row, progress: rest };
        return true;
      },
      yieldStep: async (_id, progress) => {
        if (!alive) return never();
        assert.ok(!progress.publishAttemptedAt, "pedido com publicação solicitada nunca volta à fila");
        if (this.row.status !== "processing") return false;
        this.row = { ...this.row, status: "scheduled", progress: { ...structuredClone(progress), resumable: true } };
        return true;
      },
      finish: async (_id, input) => {
        if (!alive) return never();
        if (this.row.status !== "processing") return;
        this.finished.push(input);
        this.row = { ...this.row, status: input.outcome === "retry" ? "scheduled" : input.outcome, error_kind: input.errorKind ?? null, last_error: input.error ?? null, external_post_id: input.externalPostId ?? null };
      },
      storage: {
        exists: async (key) => { await this.lat(0.1); return gate(this.stored.has(key)); },
        put: async (key) => { await this.lat(0.3); if (alive) this.stored.add(key); return gate(undefined); },
        publicUrl: (key) => "https://r2.test/" + key,
        removePublication: async () => { this.removed++; },
      },
      fetchSource: async () => { await this.lat(0.4); return gate(Buffer.from("x")); },
      render: async () => { await this.lat(this.opt.render ?? 1.2); this.rendered++; return gate(Buffer.from("jpg")); },
      slideKey: keyOf,
      publisher: this.publisher(() => alive, first),
      budgetMs: s(40), reserveMs: s(8), publishReserveMs: s(15), statusIntervalMs: s(3), maxStatusChecks: 10,
    };
    const started = Date.now();
    const result = await Promise.race([
      processInstagramPublications(deps).then(() => "done" as const),
      delay(s(60)).then(() => "killed" as const),
    ]);
    if (result === "killed") alive = false;
    this.durations.push(Date.now() - started);
    return result;
  }

  /** Gatilho do banco (pedido na fila) + vigia (pedido parado), até terminar. */
  async drive(max = 25) {
    for (let i = 0; i < max; i++) {
      if (this.row.status === "scheduled") await this.invoke();
      else if (this.row.status === "processing") this.watchdog();
      else return;
    }
    throw new Error("não terminou: " + this.row.status);
  }

  /** Ordem dos filhos do carrossel publicado, como endereços dos quadros. */
  publishedUrls(): string[] {
    const c = this.containers.get(this.publishes[0])!;
    return c.kind === "single" ? [c.url!] : c.children.map((id) => this.items.get(id)!.url);
  }
  expectedUrls(): string[] {
    const plan = this.plan;
    return plan.slides.map((slide) => "https://r2.test/" + keyOf(ID, slide));
  }
}

for (const n of [1, 6, 20, 30, 39]) {
  test(`${n} foto(s): publica UMA vez, quadros na ordem, contêineres sem duplicar, cada execução abaixo de 60 s`, async () => {
    const sim = new Sim({ n });
    await sim.drive();
    assert.equal(sim.row.status, "published");
    assert.equal(sim.publishes.length, 1);
    assert.deepEqual(sim.publishedUrls(), sim.expectedUrls(), "ordem rigorosa das fotos");
    const slides = sim.plan.slides.length;
    assert.equal(sim.rendered, slides, "cada quadro gerado uma única vez");
    assert.equal(sim.items.size, slides > 1 ? slides : 0, "um contêiner por foto do carrossel, sem duplicar");
    assert.equal(sim.row.attempts, 1, "continuações de etapa não contam como nova tentativa");
    assert.equal(sim.removed, 1, "temporários apagados depois de publicar");
    assert.ok(sim.durations.every((d) => d < s(60)), "nenhuma execução chega ao limite da função: " + sim.durations.join(","));
    if (slides > 4) assert.ok(sim.maxInFlight > 1 && sim.maxInFlight <= 4, "criação paralela limitada a 4: " + sim.maxInFlight);
    if (n === 1) {
      const single = sim.containers.get(sim.publishes[0])!;
      assert.equal(single.kind, "single");
      assert.equal(single.caption, "LEGENDA", "foto única: legenda no próprio contêiner (fluxo homologado)");
    }
    if (n === 39) assert.equal(slides, 20);
  });
}

test("Meta e geração lentas (latência pessimista): 39 fotos em várias execuções, progresso reaproveitado, uma publicação", async () => {
  const sim = new Sim({ n: 39, excessConfirmed: false, render: 3, itemMin: 2, itemMax: 4, finishAfter: 12 });
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.ok(sim.invocations >= 2, "precisou de mais de uma execução: " + sim.invocations);
  assert.equal(sim.publishes.length, 1);
  assert.equal(sim.rendered, 20);
  assert.equal(sim.items.size, 20);
  assert.deepEqual(sim.publishedUrls(), sim.expectedUrls());
  assert.ok(sim.durations.every((d) => d < s(60)), sim.durations.join(","));
  assert.equal(sim.row.attempts, 1);
});

test("função interrompida no meio dos contêineres (timeout): o vigia retoma e só cria o que faltava", async () => {
  const sim = new Sim({ n: 20, hangItemAt: 6 });
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.equal(sim.publishes.length, 1);
  assert.deepEqual(sim.publishedUrls(), sim.expectedUrls());
  assert.equal(sim.rendered, 20, "quadros gravados não são refeitos");
  assert.ok(sim.items.size <= 20 + 3, "no máximo os itens em andamento na queda são recriados: " + sim.items.size);
  assert.equal(sim.row.progress.autoResumes, 1);
});

test("interrompido DEPOIS de pedir a publicação: situação incerta, nunca publica de novo", async () => {
  const sim = new Sim({ n: 6, hangAfterPublish: true });
  await sim.drive();
  assert.equal(sim.row.status, "uncertain");
  assert.equal(sim.publishes.length, 1, "a Meta recebeu um único media_publish");
  assert.ok(sim.row.progress.publishAttemptedAt);
  // Mesmo que o pedido volte a ser processado por engano, o worker não publica: lê a situação e marca incerto.
  sim.row = { ...sim.row, status: "scheduled" };
  await sim.invoke();
  assert.equal(sim.publishes.length, 1);
  assert.equal(sim.row.status, "uncertain");
  assert.match(sim.row.last_error ?? "", /FOI criada/);
});

test("falha da Meta num item: falha clara; nova tentativa reaproveita quadros e contêineres e publica uma vez", async () => {
  const sim = new Sim({ n: 20, failItemAt: 4 });
  await sim.drive();
  assert.equal(sim.row.status, "failed");
  assert.match(sim.row.last_error ?? "", /recusou a imagem 5/);
  assert.equal(sim.publishes.length, 0);
  const itemsBefore = sim.items.size;
  const renderedBefore = sim.rendered;
  sim.retry();
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.equal(sim.publishes.length, 1);
  assert.equal(sim.rendered, renderedBefore, "nenhum quadro refeito");
  assert.equal(sim.items.size, 20, "só os contêineres que faltavam foram criados (" + itemsBefore + " antes)");
  assert.equal(sim.row.attempts, 2);
  assert.deepEqual(sim.publishedUrls(), sim.expectedUrls());
});

test("contêineres vencidos (> 23 h) na nova tentativa são recriados; quadros reaproveitados", async () => {
  const sim = new Sim({ n: 6, failItemAt: 99, containerError: true });
  await sim.drive();
  assert.equal(sim.row.status, "failed");
  assert.match(sim.row.last_error ?? "", /situação ERROR/);
  // envelhece os contêineres gravados
  const old = new Date(Date.now() - 24 * 3_600_000).toISOString();
  for (const item of Object.values(sim.row.progress.items ?? {})) item.at = old;
  sim.opt.containerError = false;
  const before = sim.items.size;
  sim.retry();
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.equal(sim.items.size, before + 6, "todos os itens vencidos recriados");
  assert.equal(sim.rendered, 6, "quadros reaproveitados");
});

test("incerto com contêiner NÃO publicado: o operador confere e a nova tentativa publica uma vez", async () => {
  // Interrupção registrada antes da resposta, sem a Meta ter publicado (contêiner final antigo descartado).
  const fresh = new Sim({ n: 6 });
  fresh.row = { ...fresh.row, status: "uncertain", progress: { publishAttemptedAt: new Date().toISOString(), container: { id: "K-old", at: new Date().toISOString(), sig: "x" } } };
  fresh.retry(true);
  assert.equal(fresh.row.progress.publishAttemptedAt, undefined, "a nova tentativa limpa a marca e o contêiner final");
  await fresh.drive();
  assert.equal(fresh.row.status, "published");
  assert.equal(fresh.publishes.length, 1);
});

test("checkpoint recusado (pedido assumido pelo vigia): para sem publicar", async () => {
  const sim = new Sim({ n: 1 });
  let calls = 0;
  const deps: InstagramWorkerDeps = {
    claim: async () => [{ ...sim.row, status: "processing", progress: {} }],
    loadArticle: async () => ({ status: "published", published_at: "2026-12-01T00:00:00Z", photos: photos(1) }),
    checkpoint: async () => false,
    yieldStep: async () => true,
    finish: async () => { calls++; },
    storage: { exists: async () => false, put: async () => undefined, publicUrl: (k) => k, removePublication: async () => undefined },
    fetchSource: async () => Buffer.from("x"), render: async () => Buffer.from("y"), slideKey: keyOf,
    publisher: {
      createImageContainer: async () => ({ id: "C" }), createCarouselContainer: async () => ({ id: "K" }),
      containerStatus: async () => "FINISHED", publishContainer: async () => { throw new Error("não deveria publicar"); },
    },
  };
  await processInstagramPublications(deps);
  assert.equal(calls, 0);
});

test("criação em paralelo limitado preserva a ordem (Graph): filhos do carrossel na ordem das fotos", async () => {
  let active = 0;
  let peak = 0;
  const order: string[] = [];
  const out = await mapLimited(Array.from({ length: 20 }, (_, i) => i), 4, async (i) => {
    active++; peak = Math.max(peak, active);
    await delay((20 - i) % 5);
    active--; order.push(String(i));
    return "id" + i;
  });
  assert.deepEqual(out, Array.from({ length: 20 }, (_, i) => "id" + i), "resultado na ordem dos itens, não do término");
  assert.equal(peak, 4);
  assert.notDeepEqual(order, out.map((_, i) => String(i)), "terminam fora de ordem de propósito");

  const calls: string[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = new URLSearchParams(String(init.body ?? ""));
    calls.push(url);
    if (url.endsWith("/media") && body.get("is_carousel_item")) {
      const n = Number(/\/(\d+)\.jpg$/.exec(body.get("image_url") ?? "")?.[1]);
      await delay((7 - n) % 4);
      return new Response(JSON.stringify({ id: "I" + n }));
    }
    if (url.endsWith("/media")) return new Response(JSON.stringify({ id: "CAR", children: body.get("children") }));
    if (url.includes("/CAR?")) return new Response(JSON.stringify({ status_code: "FINISHED" }));
    if (url.endsWith("/media_publish")) return new Response(JSON.stringify({ id: "MEDIA" }));
    return new Response(JSON.stringify({ permalink: "https://www.instagram.com/p/z/" }));
  };
  const seen: string[] = [];
  const wrapped = async (url: string, init: RequestInit) => {
    if (url.endsWith("/media") && String(init.body).includes("CAROUSEL")) seen.push(new URLSearchParams(String(init.body)).get("children") ?? "");
    return fetchImpl(url, init);
  };
  const pub = createInstagramPublisher({ igUserId: "17841400000000000", accessToken: "T".repeat(30), graphVersion: "v27.0" }, wrapped, { sleep: async () => undefined });
  const urls = Array.from({ length: 8 }, (_, i) => `https://r2.test/${i + 1}.jpg`);
  const result = await pub.publishImages({ imageUrls: urls, caption: "L" });
  assert.equal(result.kind, "published");
  assert.equal(seen[0], "I1,I2,I3,I4,I5,I6,I7,I8");
});

test("textos de situação para a tela (processando, etapas, fila)", () => {
  assert.equal(describeInstagramProgress({ status: "scheduled" }), "Na fila para processamento…");
  assert.equal(describeInstagramProgress({ status: "processing", progress: { counts: { stage: "images", total: 20, images: 12 } } }), "Preparando as imagens (12 de 20)…");
  assert.equal(describeInstagramProgress({ status: "processing", progress: { counts: { stage: "containers", total: 20, containers: 8 } } }), "Enviando as imagens à Meta (8 de 20)…");
  assert.equal(describeInstagramProgress({ status: "processing", progress: { counts: { stage: "publishing", total: 20 } } }), "Publicando no Instagram…");
  assert.equal(describeInstagramProgress({ status: "scheduled", progress: { counts: { stage: "containers", total: 20 } } }), "Continuando o compartilhamento (próxima etapa)…");
});

test("estrutura: editor só registra o pedido; rota própria; acionamento por evento; vigia temporário; sem polling permanente", () => {
  const actions = read("../src/app/sistema/editorial/materias/instagramActions.ts");
  assert.doesNotMatch(actions, /runInstagramPublicationsOnce|processInstagramPublications/, "nada de processamento dentro da Server Action");
  assert.match(actions, /publicationId: id/);
  const route = read("../src/app/api/cron/instagram-publications/route.ts");
  assert.match(route, /Bearer " \+ process\.env\.CRON_SECRET/);
  assert.match(route, /maxDuration = 60/);
  assert.match(route, /budgetMs: 40_000/);
  const panel = read("../src/features/editorial/InstagramSharePanel.tsx");
  assert.doesNotMatch(panel, /setInterval|setTimeout/, "o painel não consulta periodicamente");
  assert.match(panel, /catch \{\n\s+unreachable\(\);/, "erro de rede não cai na tela de erro genérica");
  const watch = read("../src/features/editorial/useInstagramShareWatch.ts");
  assert.match(watch, /INSTAGRAM_WATCH\.maxChecks/, "acompanhamento limitado");
  assert.match(watch, /if \(!publicationId\) return;/, "sem pedido ativo, nenhuma leitura");
  assert.match(watch, /\.from\("social_publications"\)[\s\S]*\.eq\("id", publicationId\)/, "lê só a linha do pedido, direto do banco");
  assert.doesNotMatch(watch, /fetch\(|setInterval/);
  const mig = read("../../../supabase/migrations/20261205100000_instagram_durable_steps_photo_count.sql");
  assert.match(mig, /after insert or update of status on public\.social_publications\n\s+for each row when \(new\.network = 'instagram' and new\.status = 'scheduled'\)/);
  assert.match(mig, /return false; -- Fila vazia: nenhuma chamada à Vercel\./);
  assert.match(mig, /perform cron\.unschedule\(jobid\) from cron\.job where jobname = 'instagram-publications-watchdog'/);
  assert.match(mig, /if p_progress \? 'publishAttemptedAt' then/);
  assert.doesNotMatch(mig, /function public\.(request_social_publication|claim_social_publications|retry_social_publication|invoke_social_publications_cron|finish_social_publication|mark_stale_social_publications_uncertain)\(/, "Facebook intocado");
  const worker = read("../src/lib/social/instagramWorker.ts");
  const mark = worker.indexOf("progress.publishAttemptedAt = iso();");
  assert.ok(mark > 0 && mark < worker.indexOf("deps.publisher.publishContainer(containerId)"), "marca gravada antes de media_publish");
  assert.ok(worker.indexOf("await save();", mark) < worker.indexOf("deps.publisher.publishContainer(containerId)"));
});

// ---------- Seleção de fotos (03/12/2026) ----------
test("40 fotos: 20 colagens duplas, capa na parte superior da primeira; publica uma vez", async () => {
  const sim = new Sim({ n: 40 });
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.equal(sim.plan.slides.length, 20);
  assert.ok(sim.plan.slides.every((slide) => slide.kind === "double"));
  assert.deepEqual(sim.plan.slides[0].photos.map((p) => p.mediaId), ["m1", "m2"], "capa em cima na primeira colagem");
  assert.deepEqual(sim.publishedUrls(), sim.expectedUrls());
});

test("mais de 40 fotos com seleção trocada: usa exatamente a seleção, na ordem da matéria, mesmo após queda e nova tentativa", async () => {
  // 45 fotos: tira m5 e m9, inclui m41 e m45 (clicadas fora de ordem).
  const selected = ["m1", "m45", ...Array.from({ length: 40 }, (_, i) => "m" + (i + 1)).filter((id) => !["m1", "m5", "m9"].includes(id)), "m41"];
  assert.equal(selected.length, 40);
  const expected = photos(45).map((p) => p.mediaId).filter((id) => selected.includes(id));
  const used = (sim: Sim) => sim.plan.slides.flatMap((slide) => slide.photos.map((p) => p.mediaId));
  // a) queda no meio (timeout) retomada pelo vigia
  const crash = new Sim({ n: 45, selected, hangItemAt: 3 });
  await crash.drive();
  assert.equal(crash.row.status, "published");
  assert.equal(crash.row.progress.autoResumes, 1, "a queda foi retomada pelo vigia");
  assert.equal(crash.publishes.length, 1);
  assert.deepEqual(crash.publishedUrls(), crash.expectedUrls());
  assert.deepEqual(used(crash), expected, "ordem da matéria, não a do clique");
  assert.ok(!used(crash).includes("m5") && used(crash).includes("m45"));
  // b) falha da Meta e nova tentativa
  const sim = new Sim({ n: 45, selected, failItemAt: 15 });
  await sim.drive();
  assert.equal(sim.row.status, "failed");
  sim.retry();
  assert.deepEqual(sim.row.preview?.selectedMediaIds, selected, "a nova tentativa preserva a seleção gravada");
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.equal(sim.publishes.length, 1);
  assert.deepEqual(used(sim), expected);
  assert.deepEqual(sim.publishedUrls(), sim.expectedUrls());
});

test("seleção manual em matéria pequena: 10 fotos, escolhidas 4 => 4 quadros individuais", async () => {
  const sim = new Sim({ n: 10, selected: ["m1", "m3", "m7", "m10"] });
  await sim.drive();
  assert.equal(sim.row.status, "published");
  assert.equal(sim.items.size, 4);
  assert.deepEqual(sim.publishedUrls(), sim.expectedUrls());
});

test("seleção inválida no pedido (sem capa / foto de outra matéria): falha clara, nada gerado nem publicado", async () => {
  for (const [selected, message] of [[["m2", "m3"], /capa do portal/], [["m1", "x99"], /não pertence mais à matéria/]] as const) {
    const sim = new Sim({ n: 6, selected: [...selected] });
    await sim.drive();
    assert.equal(sim.row.status, "failed");
    assert.match(sim.row.last_error ?? "", message);
    assert.equal(sim.rendered + sim.publishes.length, 0);
  }
});
