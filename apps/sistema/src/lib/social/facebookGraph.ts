import type { SocialErrorKind, SocialPublisher, SocialPublishOutcome } from "./socialTypes";

/**
 * Página oficial do Facebook pela Graph API (documentação oficial conferida em 02/12/2026, versão vigente v27.0):
 *   - publicar: POST /{page-id}/feed com `link` (+ `message` só quando houver texto; vazio = só o cartão), token de Página com pages_manage_posts (+ pages_read_engagement);
 *     a resposta traz `id` = "{page-id}_{post-id}" e a URL da publicação é https://www.facebook.com/{id};
 *   - cartão (imagem, título, descrição): vem das tags Open Graph da página da matéria. Os parâmetros name/description/
 *     picture/thumbnail só valem para links do domínio verificado como da Página (ownership_permissions.can_customize_link_posts)
 *     e NÃO são usados aqui: o cartão é o mesmo que a equipe obtém manualmente;
 *   - cache: POST /?id={url}&scrape=true faz a Meta reler as tags agora — equivalente oficial do "Atualizar anexo
 *     compartilhado"/Sharing Debugger, sem automação de navegador.
 * O token vai no corpo (nunca na URL) e jamais aparece em logs ou mensagens.
 */
export const DEFAULT_GRAPH_VERSION = "v27.0";

export interface FacebookConfig {
  pageId: string;
  pageAccessToken: string;
  graphVersion: string;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function facebookConfigFromEnv(env: Record<string, string | undefined> = process.env): FacebookConfig | null {
  const pageId = (env.JORNALIR_FACEBOOK_PAGE_ID ?? "").trim();
  const pageAccessToken = (env.JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN ?? "").trim();
  const version = (env.JORNALIR_META_GRAPH_VERSION ?? "").trim();
  if (!/^\d{5,25}$/.test(pageId) || pageAccessToken.length < 20) return null;
  return { pageId, pageAccessToken, graphVersion: /^v\d{1,3}\.\d$/.test(version) ? version : DEFAULT_GRAPH_VERSION };
}

/** Remove qualquer coisa parecida com token/segredo e limita o tamanho (o texto vai para o banco e para a tela). */
export function sanitizeSocialError(message: string, secrets: string[] = []): string {
  let text = message;
  for (const secret of secrets) if (secret && secret.length >= 8) text = text.split(secret).join("[oculto]");
  return text
    .replace(/access_token=[^&\s"']+/gi, "access_token=[oculto]")
    .replace(/\bEA[A-Za-z0-9]{20,}\b/g, "[oculto]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [oculto]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

interface GraphError { code?: number; error_subcode?: number; message?: string; is_transient?: boolean; type?: string }

/** Erro da Meta com corpo JSON = a requisição foi recusada (nada publicado), exceto códigos 1/2/transitórios em publicação. */
export function classifyGraphError(error: GraphError, phase: "scrape" | "publish"): { outcome: "retry" | "failed" | "uncertain"; kind: SocialErrorKind } {
  const code = Number(error.code);
  if (code === 190 || code === 102) return { outcome: "failed", kind: "auth" };
  if (code === 10 || (code >= 200 && code <= 299)) return { outcome: "failed", kind: "permission" };
  if ([4, 17, 32, 341, 613, 80001].includes(code)) return { outcome: "retry", kind: "rate_limit" };
  if (code === 1 || code === 2 || error.is_transient) {
    // Na publicação, "erro desconhecido/serviço indisponível" pode ter criado o post: não reenviar sozinho.
    return phase === "publish" ? { outcome: "uncertain", kind: "uncertain" } : { outcome: "retry", kind: "temporary" };
  }
  return { outcome: "failed", kind: "rejected" };
}

function friendlyGraphMessage(kind: SocialErrorKind, error: GraphError): string {
  const code = error.code ? ` (código ${error.code}${error.error_subcode ? "/" + error.error_subcode : ""})` : "";
  switch (kind) {
    case "auth": return `Token da Página inválido ou expirado${code}. Gere um novo token de Página.`;
    case "permission": return `A Página/aplicativo não tem a permissão necessária${code} (pages_manage_posts).`;
    case "rate_limit": return `Limite de chamadas da Meta atingido${code}. Nova tentativa automática mais tarde.`;
    case "temporary": return `Instabilidade temporária da Meta${code}.`;
    case "uncertain": return `A Meta respondeu com erro inesperado${code}; a publicação pode ter sido criada. Confira a Página.`;
    default: return `A Meta recusou a publicação${code}: ${error.message ?? "sem detalhe"}`;
  }
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await response.text();
    return text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function createFacebookPublisher(config: FacebookConfig, fetchImpl: FetchLike = fetch, timeoutMs = 15000): SocialPublisher {
  const base = `https://graph.facebook.com/${config.graphVersion}`;
  const secrets = [config.pageAccessToken];

  async function post(path: string, fields: Record<string, string>): Promise<{ response: Response | null; body: Record<string, unknown> | null; networkError?: string }> {
    const body = new URLSearchParams({ ...fields, access_token: config.pageAccessToken });
    try {
      const response = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { response, body: await readJson(response) };
    } catch (error) {
      return { response: null, body: null, networkError: error instanceof Error ? error.name + ": " + error.message : "falha de rede" };
    }
  }

  return {
    network: "facebook",

    async refreshLinkPreview(link) {
      const { response, body, networkError } = await post("/", { id: link, scrape: "true" });
      if (networkError || !response) {
        return { kind: "retry", errorKind: "temporary", message: sanitizeSocialError("Sem resposta da Meta ao atualizar a prévia: " + networkError, secrets) };
      }
      const error = body?.error as GraphError | undefined;
      if (response.ok && !error) return { kind: "ok" };
      if (error) {
        const verdict = classifyGraphError(error, "scrape");
        // Atualizar a prévia não publica nada: o pior caso é repetir mais tarde.
        const outcome: "retry" | "failed" = verdict.outcome === "failed" ? "failed" : "retry";
        return { kind: outcome, errorKind: verdict.kind, message: sanitizeSocialError("Prévia: " + friendlyGraphMessage(verdict.kind, error), secrets) };
      }
      return { kind: "retry", errorKind: "temporary", message: `Prévia: resposta HTTP ${response.status} da Meta.` };
    },

    async publishLink({ message, link }) {
      const text = message.trim();
      return interpretPublish(await post(`/${config.pageId}/feed`, text ? { message: text, link } : { link }));
    },

    async publishPhotos({ caption, urls }) {
      const text = caption.trim();
      if (!urls.length || urls.some((url) => !/^https:\/\/[^\s]+$/.test(url))) {
        return { kind: "failed", errorKind: "rejected", message: "Foto sem endereço público válido (https)." };
      }
      if (urls.length === 1) {
        // Uma foto: a própria chamada publica (published=true). Resposta inconclusiva = incerto.
        return interpretPublish(await post(`/${config.pageId}/photos`, text ? { url: urls[0], caption: text, published: "true" } : { url: urls[0], published: "true" }), true);
      }
      // Várias: 1) envia cada foto SEM publicar (nada aparece na Página; falhar aqui é seguro repetir); 2) um único post com todas.
      const attached: Record<string, string> = {};
      for (let index = 0; index < urls.length; index++) {
        const staged = await post(`/${config.pageId}/photos`, { url: urls[index], published: "false", temporary: "true" });
        const stagedError = staged.body?.error as GraphError | undefined;
        const stagedId = typeof staged.body?.id === "string" ? staged.body.id : "";
        if (staged.networkError || !staged.response) {
          return { kind: "retry", errorKind: "temporary", message: sanitizeSocialError("Sem resposta da Meta ao enviar a foto " + (index + 1) + ": " + staged.networkError, secrets) };
        }
        if (stagedError) {
          const verdict = classifyGraphError(stagedError, "scrape");
          const kind = verdict.outcome === "failed" ? "failed" : "retry";
          return { kind, errorKind: verdict.kind, message: sanitizeSocialError("Foto " + (index + 1) + ": " + friendlyGraphMessage(verdict.kind, stagedError), secrets) };
        }
        if (!staged.response.ok || !/^\d+$/.test(stagedId)) {
          return { kind: "retry", errorKind: "temporary", message: `Foto ${index + 1}: resposta HTTP ${staged.response.status} da Meta.` };
        }
        attached[`attached_media[${index}]`] = JSON.stringify({ media_fbid: stagedId });
      }
      return interpretPublish(await post(`/${config.pageId}/feed`, { ...(text ? { message: text } : {}), ...attached }));
    },
  };

  /** Resposta da chamada que PUBLICA: sucesso só com id; qualquer dúvida é "incerto" (nunca reenviar sozinho). */
  function interpretPublish(
    result: { response: Response | null; body: Record<string, unknown> | null; networkError?: string },
    photoEndpoint = false,
  ): SocialPublishOutcome {
    const { response, body, networkError } = result;
    {
      if (networkError || !response) {
        // Tempo esgotado/conexão caída depois do envio: a Meta pode ter criado o post.
        return { kind: "uncertain", errorKind: "uncertain", message: sanitizeSocialError("Sem resposta da Meta ao publicar (" + networkError + "). Confira a Página.", secrets) };
      }
      const error = body?.error as GraphError | undefined;
      // Foto publicada devolve {id: foto, post_id: publicação}; o link do post usa o post_id.
      const postId = photoEndpoint && typeof body?.post_id === "string" ? body.post_id : "";
      const id = postId || (typeof body?.id === "string" ? body.id : "");
      if (response.ok && !error && /^\d+_\d+$|^\d+$/.test(id)) {
        return { kind: "published", externalId: id, externalUrl: `https://www.facebook.com/${id}` };
      }
      if (error && response.status < 500) {
        const verdict = classifyGraphError(error, "publish");
        return { kind: verdict.outcome, errorKind: verdict.kind, message: sanitizeSocialError(friendlyGraphMessage(verdict.kind, error), secrets) } as SocialPublishOutcome;
      }
      // 5xx, 2xx sem id ou corpo ilegível: não dá para afirmar que não publicou.
      return { kind: "uncertain", errorKind: "uncertain", message: `Resposta inesperada da Meta (HTTP ${response.status}). A publicação pode ter sido criada; confira a Página.` };
    }
  }
}
