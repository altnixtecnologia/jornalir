import "server-only";

import { getPublicSupabaseClient } from "../public/supabasePublicClient";
import { getCachedEditionRows } from "../public/cachedEditions";
import { isEditionPubliclyReleased } from "../public/editionPublicRelease";
import {
  EditionObjectNotFoundError,
  EditionRangeNotSatisfiableError,
  EditionsR2NotConfiguredError,
  getEditionObjectRange,
  headEditionObject,
  isEditionsR2PublicReadConfigured,
} from "./editionsR2";

export type EditionAssetKind = "pdf" | "cover";

interface EditionAssetRow {
  id: string;
  active: boolean;
  available_at: string | null;
  archive_provider: string | null;
  pdf_r2_key: string | null;
  cover_r2_key: string | null;
  edition_number: number;
}

export interface EditionAssetRequest {
  id: string;
  kind: EditionAssetKind;
  method: "GET" | "HEAD";
  rangeHeader: string | null;
  download: boolean;
  /** Requisição condicional do navegador (P3): com ETag/data iguais, responde 304 sem reenviar o arquivo. */
  ifNoneMatch?: string | null;
  ifModifiedSince?: string | null;
}

/**
 * Dependências injetáveis — só para teste automatizado (unit tests mockam
 * Supabase e R2 sem rede real). Em produção, as rotas chamam
 * `handleEditionAssetRequest` sem o segundo argumento e usam as
 * implementações reais abaixo.
 */
export interface EditionAssetDeps {
  lookupEdition: (id: string) => Promise<EditionAssetRow | null>;
  isR2Configured: () => boolean;
  headObject: typeof headEditionObject;
  getObjectRange: typeof getEditionObjectRange;
}

/**
 * P1/P3 (04/12/2026): a edição sai das linhas em cache do Jornal Online (tag `pub:editions`), sem uma consulta ao
 * Supabase por requisição de PDF/capa (cada bloco Range e cada HEAD consultava). Se o id não estiver no cache (edição
 * inativa, recém-criada sem aviso, id inexistente), consulta direto, exatamente como antes. A liberação por data/hora
 * continua conferida a cada requisição em `handleEditionAssetRequest`.
 */
async function defaultLookupEdition(id: string): Promise<EditionAssetRow | null> {
  try {
    const cached = (await getCachedEditionRows()).find((row) => row.id === id);
    if (cached) {
      return {
        id: cached.id, active: cached.active, available_at: cached.available_at, archive_provider: cached.archive_provider,
        pdf_r2_key: cached.pdf_r2_key, cover_r2_key: cached.cover_r2_key, edition_number: cached.edition_number,
      };
    }
  } catch {
    // cache indisponível: segue para a consulta direta
  }
  return lookupEditionDirect(id);
}

async function lookupEditionDirect(id: string): Promise<EditionAssetRow | null> {
  const client = getPublicSupabaseClient();
  const { data, error } = await client
    .from("newspaper_editions")
    .select("id, active, available_at, archive_provider, pdf_r2_key, cover_r2_key, edition_number")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as EditionAssetRow | null;
}

const defaultDeps: EditionAssetDeps = {
  lookupEdition: defaultLookupEdition,
  isR2Configured: isEditionsR2PublicReadConfigured,
  headObject: headEditionObject,
  getObjectRange: getEditionObjectRange,
};

const UUID_LIKE = /^[0-9a-f-]{8,64}$/i;

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function assetContentType(kind: EditionAssetKind, fallback: string | null): string {
  if (kind === "pdf") return "application/pdf";
  return fallback && fallback.startsWith("image/") ? fallback : "image/webp";
}

function friendlyFileName(kind: EditionAssetKind, editionNumber: number): string {
  return kind === "pdf" ? `IR-${editionNumber}.pdf` : `IR-${editionNumber}-capa.webp`;
}

/**
 * Único ponto de entrega pública de PDF/capa do Jornal Online pelo próprio
 * portal. A chave do objeto R2 NUNCA vem da URL — só o id da edição
 * (cadastrada no Supabase) é aceito; a chave é resolvida aqui, no servidor,
 * a partir do registro ativo. Isso impede escolher livremente um objeto do
 * bucket pela URL (item 2.6 da especificação) e evita expor `pdf_r2_key`/
 * `cover_r2_key` ao navegador.
 */
export async function handleEditionAssetRequest(
  request: EditionAssetRequest,
  deps: EditionAssetDeps = defaultDeps,
): Promise<Response> {
  const { id, kind, method, rangeHeader, download, ifNoneMatch = null, ifModifiedSince = null } = request;

  if (!id || !UUID_LIKE.test(id)) {
    return jsonError(404, "Edição não encontrada.");
  }

  if (!deps.isR2Configured()) {
    return jsonError(503, "Entrega de arquivos do Jornal Online temporariamente indisponível.");
  }

  let row: EditionAssetRow | null;
  try {
    row = await deps.lookupEdition(id);
  } catch {
    return jsonError(503, "Não foi possível consultar o acervo agora. Tente novamente em instantes.");
  }

  // Edição inexistente, inativa, ou ainda não vinculada ao R2: nunca
  // entregar nada por este caminho (item 2.8 — nada inativo/não liberado).
  if (!row || !isEditionPubliclyReleased(row) || row.archive_provider !== "r2") {
    return jsonError(404, "Edição não encontrada ou indisponível.");
  }

  const key = kind === "pdf" ? row.pdf_r2_key : row.cover_r2_key;
  if (!key) {
    return jsonError(404, "Arquivo não disponível para esta edição.");
  }

  const fileName = friendlyFileName(kind, row.edition_number);

  try {
    // P3: requisição condicional (navegador revalidando após o max-age). Um HEAD no R2 (sem bytes) decide; arquivo
    // inalterado = 304 sem corpo, em vez de reenviar o PDF inteiro. Vale também com Range (RFC 9110: If-None-Match
    // é avaliado antes de Range).
    if (method === "HEAD" || ifNoneMatch || ifModifiedSince) {
      const head = await deps.headObject(key);
      if (isNotModified(head.etag, head.lastModified, ifNoneMatch, ifModifiedSince)) {
        return new Response(null, { status: 304, headers: notModifiedHeaders(kind, head.etag, head.lastModified) });
      }
      if (method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: buildHeaders(kind, {
            contentType: assetContentType(kind, head.contentType),
            contentLength: head.contentLength,
            etag: head.etag,
            lastModified: head.lastModified,
            contentRange: null,
            fileName,
            download,
          }),
        });
      }
    }

    const result = await deps.getObjectRange(key, rangeHeader);
    return new Response(result.body, {
      status: result.status,
      headers: buildHeaders(kind, {
        contentType: assetContentType(kind, result.contentType),
        contentLength: result.contentLength,
        etag: result.etag,
        lastModified: result.lastModified,
        contentRange: result.contentRange,
        fileName,
        download,
      }),
    });
  } catch (error) {
    if (error instanceof EditionRangeNotSatisfiableError) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${error.totalSize}`, "Cache-Control": "no-store" },
      });
    }
    if (error instanceof EditionObjectNotFoundError) {
      return jsonError(404, "Arquivo não encontrado no acervo.");
    }
    if (error instanceof EditionsR2NotConfiguredError) {
      return jsonError(503, "Entrega de arquivos do Jornal Online temporariamente indisponível.");
    }
    return jsonError(502, "Não foi possível obter o arquivo agora. Tente novamente em instantes.");
  }
}

/**
 * Cache no navegador (06/12/2026, lote local — retirada de edições):
 * - PDF: `private, max-age=300`. Edição retirada some da lista na hora (API sem cache + evento "edition") e o proxy
 *   recusa (404) assim que o evento chega; o que restava era a cópia já baixada no navegador, antes válida por 1 h.
 *   Agora vale no máximo 5 min, só naquele aparelho, e `private` impede cópias em caches compartilhados. Depois disso o
 *   navegador revalida com ETag: arquivo inalterado = 304 sem bytes (economia do P3 preservada); retirada = 404.
 * - Capa: inalterada (1 h, pública) — só aparece pela lista, que já não traz a edição retirada.
 * Nenhum arquivo é apagado do R2.
 */
export const EDITION_PDF_CACHE_CONTROL = "private, max-age=300, must-revalidate";
export const EDITION_COVER_CACHE_CONTROL = "public, max-age=3600, must-revalidate";
export function editionAssetCacheControl(kind: EditionAssetKind): string {
  return kind === "pdf" ? EDITION_PDF_CACHE_CONTROL : EDITION_COVER_CACHE_CONTROL;
}

/** ETag forte do R2 vs If-None-Match (lista, W/ e "*"); If-Modified-Since só quando não há If-None-Match (RFC 9110). */
export function isNotModified(
  etag: string | null,
  lastModified: Date | null,
  ifNoneMatch: string | null,
  ifModifiedSince: string | null,
): boolean {
  if (ifNoneMatch) {
    if (!etag) return false;
    const normalize = (value: string) => value.trim().replace(/^W\//, "");
    const wanted = normalize(etag);
    return ifNoneMatch.split(",").some((candidate) => candidate.trim() === "*" || normalize(candidate) === wanted);
  }
  if (ifModifiedSince && lastModified) {
    const since = Date.parse(ifModifiedSince);
    // Last-Modified tem precisão de segundos.
    return Number.isFinite(since) && Math.floor(lastModified.getTime() / 1000) <= Math.floor(since / 1000);
  }
  return false;
}

function notModifiedHeaders(kind: EditionAssetKind, etag: string | null, lastModified: Date | null): HeadersInit {
  const headers: Record<string, string> = { "Cache-Control": editionAssetCacheControl(kind), "Accept-Ranges": "bytes" };
  if (etag) headers["ETag"] = etag;
  if (lastModified) headers["Last-Modified"] = lastModified.toUTCString();
  return headers;
}

function buildHeaders(kind: EditionAssetKind, options: {
  contentType: string;
  contentLength: number;
  etag: string | null;
  lastModified?: Date | null;
  contentRange: string | null;
  fileName: string;
  download: boolean;
}): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": options.contentType,
    "Content-Length": String(options.contentLength),
    "Accept-Ranges": "bytes",
    "Content-Disposition": `${options.download ? "attachment" : "inline"}; filename="${options.fileName}"`,
    // Ver editionAssetCacheControl: PDF 5 min privado (retirada), capa 1 h.
    "Cache-Control": editionAssetCacheControl(kind),
  };
  if (options.contentRange) headers["Content-Range"] = options.contentRange;
  if (options.etag) headers["ETag"] = options.etag;
  if (options.lastModified) headers["Last-Modified"] = options.lastModified.toUTCString();
  return headers;
}
