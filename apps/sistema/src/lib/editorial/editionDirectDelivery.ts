import "server-only";

import { createCipheriv, createHash, randomBytes } from "node:crypto";

const UUID_LIKE = /^[0-9a-f-]{8,64}$/i;
const DEFAULT_TOKEN_TTL_SECONDS = 30 * 60;
const MAX_TOKEN_TTL_SECONDS = 60 * 60;

export interface EditionDirectDeliveryDeps {
  checkPermission: () => Promise<string | null>;
  lookupEdition: (id: string) => Promise<{ archiveProvider?: string; pdfR2Key?: string } | null>;
  baseUrl: string;
  secret: string;
  tokenTtlSeconds: number;
  nowSeconds: number;
}

async function defaultCheckPermission(): Promise<string | null> {
  const { checkModuleAction } = await import("../permissions/checkModuleAction");
  return checkModuleAction("editorial", "edicoes_gerenciar");
}

async function defaultLookupEdition(id: string): Promise<{ archiveProvider?: string; pdfR2Key?: string } | null> {
  const [{ createSupabaseServerClient }, { getNewspaperEditionService }] = await Promise.all([
    import("../supabase/server"),
    import("../../composition/editorial"),
  ]);
  return getNewspaperEditionService(createSupabaseServerClient()).getById(id);
}

function configuredDeps(): EditionDirectDeliveryDeps {
  return {
    checkPermission: defaultCheckPermission,
    lookupEdition: defaultLookupEdition,
    baseUrl: process.env.EDITION_ASSET_BASE_URL ?? "",
    secret: process.env.EDITION_ADMIN_DELIVERY_SECRET ?? "",
    tokenTtlSeconds: Number(process.env.EDITION_ADMIN_TOKEN_TTL_SECONDS) || DEFAULT_TOKEN_TTL_SECONDS,
    nowSeconds: Math.floor(Date.now() / 1000),
  };
}

function normalizedBaseUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isAdminEditionLegacyProxyEnabled(): boolean {
  return process.env.EDITION_ADMIN_VERCEL_PROXY_ENABLED === "true";
}

export function createAdminEditionDirectUrl(input: {
  editionId: string;
  objectKey: string;
  baseUrl: string;
  secret: string;
  nowSeconds: number;
  tokenTtlSeconds: number;
}): string | null {
  const baseUrl = normalizedBaseUrl(input.baseUrl);
  if (!baseUrl || !UUID_LIKE.test(input.editionId) || input.secret.length < 32) return null;
  const ttl = Math.min(MAX_TOKEN_TTL_SECONDS, Math.max(60, Math.floor(input.tokenTtlSeconds)));
  const expires = input.nowSeconds + ttl;
  if (!input.objectKey || input.objectKey.length > 1024) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(input.secret).digest(), iv);
  cipher.setAAD(Buffer.from(`${input.editionId}.${expires}`, "utf8"));
  const encrypted = Buffer.concat([cipher.update(input.objectKey, "utf8"), cipher.final(), cipher.getAuthTag()]);
  const token = Buffer.concat([iv, encrypted]).toString("base64url");
  const url = new URL(`/admin/editions/${encodeURIComponent(input.editionId)}/pdf`, baseUrl);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("token", token);
  return url.toString();
}

function jsonError(status: number, error: string): Response {
  return Response.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handleEditionDirectDeliveryRequest(
  editionId: string,
  mode: "json" | "redirect",
  deps: EditionDirectDeliveryDeps = configuredDeps(),
): Promise<Response> {
  if (!editionId || !UUID_LIKE.test(editionId)) return jsonError(404, "Edição não encontrada.");
  const permissionError = await deps.checkPermission();
  if (permissionError) return jsonError(403, permissionError);

  let edition: { archiveProvider?: string; pdfR2Key?: string } | null;
  try {
    edition = await deps.lookupEdition(editionId);
  } catch {
    return jsonError(503, "Não foi possível consultar a edição agora.");
  }
  if (!edition || edition.archiveProvider !== "r2" || !edition.pdfR2Key) {
    return jsonError(404, "Esta edição não tem PDF arquivado no R2.");
  }

  const url = createAdminEditionDirectUrl({ editionId, objectKey: edition.pdfR2Key, ...deps });
  if (!url) {
    return jsonError(503, "Entrega direta do PDF administrativo não configurada.");
  }
  if (mode === "redirect") {
    return new Response(null, {
      status: 307,
      headers: { Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
    });
  }
  return Response.json(
    { ok: true, url, expiresAt: new Date((deps.nowSeconds + Math.min(MAX_TOKEN_TTL_SECONDS, Math.max(60, Math.floor(deps.tokenTtlSeconds)))) * 1000).toISOString() },
    { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } },
  );
}
