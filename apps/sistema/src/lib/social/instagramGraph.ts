import { classifyGraphError, DEFAULT_GRAPH_VERSION, sanitizeSocialError } from "./facebookGraph";
import type { SocialErrorKind, SocialPublishOutcome } from "./socialTypes";
import { mapLimited } from "./mapLimited";

/**
 * Instagram — API oficial de publicação de conteúdo ("Instagram API with Facebook Login", graph.facebook.com), conferida
 * na documentação da Meta em 02/12/2026:
 *   - foto única: POST /{ig-user-id}/media (image_url, caption) → contêiner; POST /{ig-user-id}/media_publish (creation_id);
 *   - carrossel (até 20): um contêiner por imagem com is_carousel_item=true; depois media_type=CAROUSEL, children, caption;
 *   - só JPEG, até 8 MB, proporção 4:5 a 1,91:1; a Meta baixa (cURL) a imagem do endereço público na hora;
 *   - permissões: instagram_basic, instagram_content_publish (conta profissional ligada à Página).
 * Token em uso (validado em 03/12/2026, só leituras): usuário do sistema do Meta ("Painel IR System User", prefixo EA),
 * aceito em graph.facebook.com — NÃO em graph.instagram.com; cota medida: 100 publicações por 24 h.
 * Situação do contêiner: espera curta e LIMITADA (algumas consultas em segundos) antes de publicar — nunca consulta
 * permanente. O token vai sempre no corpo/consulta POST e nunca aparece em mensagens.
 */
export interface InstagramConfig { igUserId: string; accessToken: string; graphVersion: string }
type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function instagramConfigFromEnv(env: Record<string, string | undefined> = process.env): InstagramConfig | null {
  const igUserId = (env.JORNALIR_INSTAGRAM_USER_ID ?? "").trim();
  // Token próprio do Instagram, se definido; senão o token da Página (gerado também com as permissões do Instagram).
  const accessToken = ((env.JORNALIR_INSTAGRAM_ACCESS_TOKEN ?? "").trim() || (env.JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN ?? "").trim());
  const version = (env.JORNALIR_META_GRAPH_VERSION ?? "").trim();
  if (!/^\d{5,25}$/.test(igUserId) || accessToken.length < 20) return null;
  return { igUserId, accessToken, graphVersion: /^v\d{1,3}\.\d$/.test(version) ? version : DEFAULT_GRAPH_VERSION };
}

interface GraphError { code?: number; error_subcode?: number; message?: string; is_transient?: boolean }

function friendly(kind: SocialErrorKind, error: GraphError, phase: string): string {
  const code = error.code ? ` (código ${error.code}${error.error_subcode ? "/" + error.error_subcode : ""})` : "";
  switch (kind) {
    case "auth": return `Token do Instagram inválido ou expirado${code}. Gere um novo token com as permissões do Instagram.`;
    case "permission": return `Falta permissão do Instagram${code} (instagram_basic, instagram_content_publish) ou a conta não está ligada à Página.`;
    case "rate_limit": return `Limite de publicações/chamadas do Instagram atingido${code}. Tente mais tarde.`;
    case "temporary": return `Instabilidade temporária da Meta${code} (${phase}).`;
    case "uncertain": return `A Meta respondeu com erro inesperado ao publicar${code}; a publicação pode ter sido criada. Confira o perfil.`;
    default: return `O Instagram recusou ${phase}${code}: ${error.message ?? "sem detalhe"}`;
  }
}

export interface InstagramPublisherOptions { timeoutMs?: number; statusChecks?: number; statusIntervalMs?: number; sleep?: (ms: number) => Promise<void>; itemConcurrency?: number }

export function createInstagramPublisher(config: InstagramConfig, fetchImpl: FetchLike = fetch, options: InstagramPublisherOptions = {}) {
  const base = `https://graph.facebook.com/${config.graphVersion}`;
  const secrets = [config.accessToken];
  const timeoutMs = options.timeoutMs ?? 20000;
  const checks = options.statusChecks ?? 6;
  const interval = options.statusIntervalMs ?? 3000;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const itemConcurrency = options.itemConcurrency ?? 4;

  async function call(method: "GET" | "POST", path: string, fields: Record<string, string>) {
    const params = new URLSearchParams({ ...fields, access_token: config.accessToken });
    try {
      const response = method === "POST"
        ? await fetchImpl(`${base}${path}`, { method, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: params.toString(), cache: "no-store", signal: AbortSignal.timeout(timeoutMs) })
        : await fetchImpl(`${base}${path}?${params.toString()}`, { method, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
      let body: Record<string, unknown> | null = null;
      try { body = (await response.json()) as Record<string, unknown>; } catch { body = null; }
      return { response, body };
    } catch (error) {
      return { response: null, body: null, networkError: error instanceof Error ? error.name : "falha de rede" };
    }
  }

  /** Falha antes de media_publish: nada foi publicado (failed/retry, nunca uncertain). */
  function prePublishFailure(result: Awaited<ReturnType<typeof call>>, phase: string): SocialPublishOutcome {
    if (!result.response) return { kind: "failed", errorKind: "temporary", message: `Sem resposta da Meta (${phase}). Nada foi publicado; tente novamente.` };
    const error = (result.body?.error ?? {}) as GraphError;
    const verdict = classifyGraphError(error, "scrape"); // fase sem publicação: transitório = nova tentativa, não incerto
    // Nada foi publicado: sempre "failed" (o operador repete com "Tentar novamente"; sem reenvio automático).
    return { kind: "failed", errorKind: verdict.kind, message: sanitizeSocialError(friendly(verdict.kind, error, phase), secrets) };
  }

  async function createContainer(fields: Record<string, string>, phase: string): Promise<{ id: string } | SocialPublishOutcome> {
    const result = await call("POST", `/${config.igUserId}/media`, fields);
    const id = result.body?.id;
    if (result.response?.ok && typeof id === "string" && id) return { id };
    return prePublishFailure(result, phase);
  }

  /** Situação do contêiner: FINISHED | IN_PROGRESS | ERROR | EXPIRED | PUBLISHED; "" = sem resposta/ilegível. */
  async function containerStatus(containerId: string): Promise<string> {
    const result = await call("GET", `/${containerId}`, { fields: "status_code" });
    return String(result.body?.status_code ?? "");
  }

  async function waitFinished(containerId: string): Promise<true | SocialPublishOutcome> {
    for (let i = 0; i < checks; i += 1) {
      const status = await containerStatus(containerId);
      if (status === "FINISHED") return true;
      if (status === "ERROR" || status === "EXPIRED") {
        return { kind: "failed", errorKind: "rejected", message: `O Instagram não aceitou as imagens (situação ${status}). Nada foi publicado.` };
      }
      if (i < checks - 1) await sleep(interval);
    }
    return { kind: "failed", errorKind: "temporary", message: "A Meta ainda processava as imagens. Nada foi publicado; tente novamente em instantes." };
  }

  /** media_publish + permalink. Sem resposta / erro ambíguo = "incerto" (nunca repetido automaticamente). */
  async function publishContainer(containerId: string): Promise<SocialPublishOutcome> {
    const published = await call("POST", `/${config.igUserId}/media_publish`, { creation_id: containerId });
    if (!published.response) {
      return { kind: "uncertain", errorKind: "uncertain", message: "Sem resposta da Meta ao publicar. Confira o perfil do Instagram antes de tentar de novo." };
    }
    const mediaId = published.body?.id;
    if (published.response.ok && typeof mediaId === "string" && mediaId) {
      const link = await call("GET", `/${mediaId}`, { fields: "permalink" });
      const permalink = typeof link.body?.permalink === "string" && /^https:\/\/(www\.)?instagram\.com\//.test(link.body.permalink)
        ? link.body.permalink : "https://www.instagram.com/";
      return { kind: "published", externalId: mediaId, externalUrl: permalink };
    }
    if (published.body?.error) {
      const error = published.body.error as GraphError;
      const verdict = classifyGraphError(error, "publish");
      const message = sanitizeSocialError(friendly(verdict.kind, error, "a publicação"), secrets);
      if (verdict.outcome === "uncertain") return { kind: "uncertain", errorKind: verdict.kind, message };
      return { kind: verdict.outcome === "retry" ? "retry" : "failed", errorKind: verdict.kind, message };
    }
    return { kind: "uncertain", errorKind: "uncertain", message: `Resposta inesperada da Meta (HTTP ${published.response.status}). Confira o perfil do Instagram.` };
  }

  /** Contêiner de uma imagem: foto única (com legenda) ou item de carrossel (sem legenda). */
  function createImageContainer(input: { imageUrl: string; caption?: string; carouselItem?: boolean; label: string }) {
    const caption = (input.caption ?? "").trim();
    return createContainer({
      image_url: input.imageUrl,
      ...(input.carouselItem ? { is_carousel_item: "true" } : caption ? { caption } : {}),
    }, input.label);
  }

  /** Contêiner do carrossel: filhos NA ORDEM dos quadros + legenda. */
  function createCarouselContainer(input: { children: string[]; caption: string }) {
    const caption = input.caption.trim();
    return createContainer({ media_type: "CAROUSEL", children: input.children.join(","), ...(caption ? { caption } : {}) }, "o carrossel");
  }

  return {
    network: "instagram" as const,
    /**
     * Cota oficial (GET /{ig-user-id}/content_publishing_limit), lida só no momento de compartilhar e ANTES de gerar
     * imagens: cota esgotada ou credencial recusada param cedo. Falha de leitura da cota não bloqueia (a publicação
     * confere de novo do lado da Meta).
     */
    async checkQuota(): Promise<{ ok: true } | SocialPublishOutcome> {
      const result = await call("GET", `/${config.igUserId}/content_publishing_limit`, { fields: "quota_usage,config" });
      if (result.body?.error) {
        const error = result.body.error as GraphError;
        const verdict = classifyGraphError(error, "scrape");
        if (verdict.kind === "auth" || verdict.kind === "permission") {
          return { kind: "failed", errorKind: verdict.kind, message: sanitizeSocialError(friendly(verdict.kind, error, "a verificação da conta"), secrets) };
        }
        return { ok: true };
      }
      const data = Array.isArray(result.body?.data) ? (result.body?.data as Array<{ quota_usage?: number; config?: { quota_total?: number } }>)[0] : undefined;
      const used = Number(data?.quota_usage);
      const total = Number(data?.config?.quota_total);
      if (Number.isFinite(used) && Number.isFinite(total) && total > 0 && used >= total) {
        return { kind: "failed", errorKind: "rate_limit", message: `Limite diário do Instagram atingido (${used} de ${total} publicações em 24 h). Tente mais tarde.` };
      }
      return { ok: true };
    },
    createImageContainer,
    createCarouselContainer,
    containerStatus,
    publishContainer,
    /**
     * Fluxo completo numa chamada (1 imagem = foto única; 2–20 = carrossel). Contêineres dos itens criados em paralelo
     * (no máximo `itemConcurrency` simultâneos), filhos sempre na ordem dos quadros. O worker usa as etapas acima, com
     * progresso gravado; este atalho fica para uso direto e testes.
     */
    async publishImages(input: { imageUrls: string[]; caption: string }): Promise<SocialPublishOutcome> {
      const urls = input.imageUrls;
      if (!urls.length || urls.length > 20) return { kind: "failed", errorKind: "rejected", message: "O Instagram aceita de 1 a 20 imagens por publicação." };
      let containerId: string;
      if (urls.length === 1) {
        const single = await createImageContainer({ imageUrl: urls[0], caption: input.caption, label: "a imagem" });
        if (!("id" in single)) return single;
        containerId = single.id;
      } else {
        let failure: SocialPublishOutcome | null = null;
        const children = await mapLimited(urls, itemConcurrency, async (url, index) => {
          const child = await createImageContainer({ imageUrl: url, carouselItem: true, label: `a imagem ${index + 1}` });
          if ("id" in child) return child.id;
          failure ??= child;
          return undefined;
        }, () => failure === null);
        if (failure) return failure;
        const carousel = await createCarouselContainer({ children: children as string[], caption: input.caption });
        if (!("id" in carousel)) return carousel;
        containerId = carousel.id;
      }
      const ready = await waitFinished(containerId);
      if (ready !== true) return ready;
      return publishContainer(containerId);
    },
  };
}
export type InstagramPublisher = ReturnType<typeof createInstagramPublisher>;
