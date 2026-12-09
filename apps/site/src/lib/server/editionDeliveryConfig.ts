import "server-only";

const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);

function enabled(value: string | undefined): boolean {
  return TRUE_VALUES.has((value ?? "").trim().toLowerCase());
}

export function isJornalOnlineEnabled(): boolean {
  return process.env.JORNAL_ONLINE_ENABLED?.trim().toLowerCase() !== "false";
}

/**
 * Origem pública do Worker ligado diretamente ao bucket R2 privado.
 * Em produção só aceitamos HTTPS. Localhost HTTP continua permitido para a
 * medição isolada, sem fazer testes contra o portal publicado.
 */
export function getEditionAssetBaseUrl(): string | null {
  const raw = process.env.EDITION_ASSET_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && local && url.protocol === "http:")) {
      return null;
    }
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

/**
 * Contingência deliberada. O padrão é desligado para impedir que PDFs/capas
 * voltem a atravessar Vercel Functions por ausência de configuração.
 */
export function isLegacyEditionProxyEnabled(): boolean {
  return enabled(process.env.EDITION_VERCEL_PROXY_ENABLED);
}

export function editionDeliveryUnavailableResponse(): Response {
  return Response.json(
    { ok: false, error: "Jornal Online temporariamente indisponível." },
    { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "300" } },
  );
}
