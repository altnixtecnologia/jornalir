import { observe } from "./analyzer.mjs";
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27,55}$/i;
const ASSET = /^\/editions\/([0-9a-f-]+)\/(pdf|cover)$/i;
const ADMIN_ASSET = /^\/admin\/editions\/([0-9a-f-]+)\/pdf$/i;
const MAX_RANGE_BYTES_DEFAULT = 2 * 1024 * 1024;
const ADMIN_TOKEN_MAX_TTL_SECONDS_DEFAULT = 60 * 60;

function csv(value) {
  return new Set(String(value ?? "").split(",").map((item) => item.trim()).filter(Boolean));
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = csv(env.ALLOWED_ORIGINS);
  if (!origin || !allowed.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range, If-None-Match, If-Modified-Since",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, ETag, Last-Modified",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function response(request, env, body, init = {}) {
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env))) headers.set(key, value);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return new Response(body, { ...init, headers });
}

function errorResponse(request, env, status, message, extraHeaders = {}) {
  return response(request, env, JSON.stringify({ ok: false, error: message }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

function isReleased(row, now = Date.now()) {
  if (!row?.active || row.archive_provider !== "r2" || !row.available_at) return false;
  const availableAt = Date.parse(row.available_at);
  return Number.isFinite(availableAt) && availableAt <= now;
}

async function lookupEdition(id, env) {
  const base = String(env.SUPABASE_URL ?? "").replace(/\/$/, "");
  const key = String(env.SUPABASE_ANON_KEY ?? "");
  if (!base || !key) throw new Error("SUPABASE_NOT_CONFIGURED");
  const select = "id,active,available_at,archive_provider,pdf_r2_key,cover_r2_key,edition_number";
  const url = `${base}/rest/v1/newspaper_editions?id=eq.${encodeURIComponent(id)}&select=${encodeURIComponent(select)}&limit=1`;
  const result = await fetch(url, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" },
    cf: { cacheTtl: 0, cacheEverything: false },
  });
  if (!result.ok) throw new Error(`SUPABASE_${result.status}`);
  const rows = await result.json();
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

function parseRange(header, maximumLength) {
  if (!header) return null;
  if (header.includes(",")) return { error: true };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return { error: true };
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { error: true };
    return { suffix: Math.min(suffix, maximumLength) };
  }
  const offset = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : offset + maximumLength - 1;
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(requestedEnd) || offset < 0 || requestedEnd < offset) {
    return { error: true };
  }
  return { offset, length: Math.min(requestedEnd - offset + 1, maximumLength) };
}

function etagMatches(header, etag) {
  if (!header || !etag) return false;
  const normalized = etag.replace(/^W\//, "");
  return header.split(",").some((candidate) => {
    const value = candidate.trim();
    return value === "*" || value.replace(/^W\//, "") === normalized;
  });
}

function notModified(request, object) {
  const ifNoneMatch = request.headers.get("If-None-Match");
  if (ifNoneMatch) return etagMatches(ifNoneMatch, object.httpEtag);
  const ifModifiedSince = request.headers.get("If-Modified-Since");
  if (!ifModifiedSince || !object.uploaded) return false;
  const since = Date.parse(ifModifiedSince);
  return Number.isFinite(since) && object.uploaded.getTime() <= since;
}

async function rateLimit(request, env, kind) {
  if (!env.RATE_LIMITER?.limit) {
    return String(env.RATE_LIMITER_REQUIRED ?? "false").toLowerCase() !== "true" ? "allowed" : "missing";
  }
  const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const result = await env.RATE_LIMITER.limit({ key, delta: kind === "pdf" ? 2 : 1 });
  return result?.success ? "allowed" : "limited";
}

function base64UrlToBytes(value) {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}

async function verifyAdminToken(id, url, env, nowSeconds = Math.floor(Date.now() / 1000)) {
  const secret = String(env.ADMIN_DELIVERY_SECRET ?? "");
  const expires = Number(url.searchParams.get("expires"));
  const token = String(url.searchParams.get("token") ?? "");
  const maximumTtl = Math.min(
    ADMIN_TOKEN_MAX_TTL_SECONDS_DEFAULT,
    Math.max(60, Number(env.ADMIN_TOKEN_MAX_TTL_SECONDS) || ADMIN_TOKEN_MAX_TTL_SECONDS_DEFAULT),
  );
  if (secret.length < 32 || !Number.isSafeInteger(expires) || expires <= nowSeconds || expires > nowSeconds + maximumTtl || !token) {
    return null;
  }
  const payload = base64UrlToBytes(token);
  if (payload.length < 29) return null;
  try {
    const keyBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
    const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: payload.slice(0, 12), additionalData: new TextEncoder().encode(`${id}.${expires}`) },
      cryptoKey,
      payload.slice(12),
    );
    const objectKey = new TextDecoder().decode(decrypted);
    return objectKey && objectKey.length <= 1024 && !objectKey.includes("\0") ? objectKey : null;
  } catch {
    return null;
  }
}

function commonHeaders(url, edition, kind, object, admin) {
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": admin ? "private, no-store" : "private, max-age=0, must-revalidate",
    ETag: object.httpEtag,
    "Last-Modified": object.uploaded.toUTCString(),
    "Content-Type": object.httpMetadata?.contentType ?? (kind === "pdf" ? "application/pdf" : "image/webp"),
  });
  const filename = `informativo-regional-edicao-${edition.edition_number}.${kind === "pdf" ? "pdf" : "webp"}`;
  headers.set("Content-Disposition", `${url.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${filename}"`);
  return headers;
}

async function rangeErrorResponse(request, env, key) {
  const head = await env.EDITIONS.head(key);
  if (!head) return errorResponse(request, env, 404, "Arquivo não encontrado.");
  return response(request, env, null, { status: 416, headers: { "Content-Range": `bytes */${head.size}`, "Cache-Control": "no-store" } });
}

async function deliver(request, env) {
  const url = new URL(request.url);
  const publicMatch = ASSET.exec(url.pathname);
  const adminMatch = ADMIN_ASSET.exec(url.pathname);
  const match = publicMatch ?? adminMatch;
  if (!match || !UUID.test(match[1])) return errorResponse(request, env, 404, "Arquivo não encontrado.");
  const admin = Boolean(adminMatch);
  const id = match[1];
  const kind = admin ? "pdf" : match[2];

  if (!admin && String(env.DELIVERY_ENABLED ?? "false").toLowerCase() !== "true") {
    return errorResponse(request, env, 503, "Jornal Online temporariamente indisponível.", { "Retry-After": "300" });
  }
  if (admin && String(env.ADMIN_DELIVERY_ENABLED ?? "false").toLowerCase() !== "true") {
    return errorResponse(request, env, 503, "Captura administrativa temporariamente indisponível.", { "Retry-After": "300" });
  }
  const adminObjectKey = admin ? await verifyAdminToken(id, url, env) : null;
  if (admin && !adminObjectKey) return errorResponse(request, env, 404, "Arquivo não encontrado.");

  let limit;
  try {
    limit = await rateLimit(request, env, kind);
  } catch {
    return errorResponse(request, env, 503, "Proteção de acesso indisponível.", { "Retry-After": "60" });
  }
  if (limit === "missing") {
    return errorResponse(request, env, 503, "Proteção de acesso não configurada.", { "Retry-After": "300" });
  }
  if (limit === "limited") {
    return errorResponse(request, env, 429, "Limite temporário de requisições excedido.", { "Retry-After": "60" });
  }

  let edition = admin
    ? { archive_provider: "r2", pdf_r2_key: adminObjectKey, edition_number: id.slice(0, 8) }
    : null;
  if (!admin) {
    try {
      edition = await lookupEdition(id, env);
    } catch {
      return errorResponse(request, env, 503, "Autorização do acervo indisponível.", { "Retry-After": "30" });
    }
    if (!isReleased(edition)) return errorResponse(request, env, 404, "Arquivo não encontrado.");
  }
  const key = kind === "pdf" ? edition.pdf_r2_key : edition.cover_r2_key;
  if (!key) return errorResponse(request, env, 404, "Arquivo não encontrado.");

  const conditional = request.headers.has("If-None-Match") || request.headers.has("If-Modified-Since");
  if (request.method === "HEAD" || conditional) {
    const head = await env.EDITIONS.head(key);
    if (!head) return errorResponse(request, env, 404, "Arquivo não encontrado.");
    const common = commonHeaders(url, edition, kind, head, admin);
    if (notModified(request, head)) return response(request, env, null, { status: 304, headers: common });
    if (request.method !== "HEAD") {
      // O objeto mudou: o GET abaixo usa os metadados devolvidos pelo próprio R2.
    } else {
      common.set("Content-Length", String(head.size));
      return response(request, env, null, { status: 200, headers: common });
    }
  }

  const maximumRange = Math.min(8 * 1024 * 1024, Math.max(262144, Number(env.MAX_RANGE_BYTES) || MAX_RANGE_BYTES_DEFAULT));
  const range = parseRange(request.headers.get("Range"), maximumRange);
  if (range?.error) return rangeErrorResponse(request, env, key);

  let object;
  try {
    object = await env.EDITIONS.get(key, range ? { range } : undefined);
  } catch (error) {
    if (range && error instanceof Error && error.message.endsWith("(10039)")) {
      return rangeErrorResponse(request, env, key);
    }
    return errorResponse(request, env, 502, "Não foi possível obter o arquivo agora.", { "Retry-After": "30" });
  }
  if (!object?.body) return errorResponse(request, env, 404, "Arquivo não encontrado.");

  const common = commonHeaders(url, edition, kind, object, admin);
  const returnedRange = object.range;
  if (range && returnedRange && Number.isFinite(returnedRange.offset) && Number.isFinite(returnedRange.length)) {
    const end = returnedRange.offset + returnedRange.length - 1;
    common.set("Content-Length", String(returnedRange.length));
    common.set("Content-Range", `bytes ${returnedRange.offset}-${end}/${object.size}`);
    return response(request, env, object.body, { status: 206, headers: common });
  }
  if (range) {
    const length = "suffix" in range ? Math.min(range.suffix, object.size) : Math.min(range.length, object.size - range.offset);
    const offset = "suffix" in range ? object.size - length : range.offset;
    common.set("Content-Length", String(length));
    common.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
    return response(request, env, object.body, { status: 206, headers: common });
  }
  common.set("Content-Length", String(object.size));
  return response(request, env, object.body, { status: 200, headers: common });
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/health" && request.method === "GET") {
    return response(request, env, JSON.stringify({
      ok: true,
      publicDelivery: String(env.DELIVERY_ENABLED ?? "false") === "true",
      adminDelivery: String(env.ADMIN_DELIVERY_ENABLED ?? "false") === "true",
      rateLimiter: Boolean(env.RATE_LIMITER?.limit),
    }), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  if (request.method === "OPTIONS") {
    const origin = request.headers.get("Origin");
    if (!origin || !csv(env.ALLOWED_ORIGINS).has(origin)) return errorResponse(request, env, 403, "Origem não autorizada.");
    return response(request, env, null, { status: 204, headers: { "Cache-Control": "public, max-age=86400" } });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return errorResponse(request, env, 405, "Método não permitido.", { Allow: "GET, HEAD, OPTIONS" });
  }
  return deliver(request, env);
}

export default {
  async fetch(request, env, ctx) {
    return observe(request, env, ctx, await handleRequest(request, env));
  },
};
