/**
 * Aviso de invalidação ao portal público (Módulo 1 — cache inteligente, 03/12/2026). Parte pura (sem Next), testável.
 * O portal aceita SOMENTE estes eventos (lista fechada, espelhada em apps/site/src/lib/public/publicCachePolicy.ts).
 */
export type PortalCacheEvent = "article" | "placement" | "media" | "section" | "locality" | "ads" | "offer" | "edition";

export const PORTAL_REVALIDATE_TIMEOUT_MS = 3000;

export interface PortalRevalidateConfig { url: string; secret: string }

/** Lê a configuração; ausente/inválida = desligado (o portal ainda se atualiza pela expiração de segurança). */
export function portalRevalidateConfigFromEnv(env: Record<string, string | undefined> = process.env): PortalRevalidateConfig | null {
  const url = (env.PORTAL_REVALIDATE_URL ?? "").trim();
  const secret = env.PORTAL_REVALIDATE_SECRET ?? "";
  if (!url || secret.length < 32) return null;
  try {
    const parsed = new URL(url);
    const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    if (parsed.protocol !== "https:" && !local) return null;
  } catch {
    return null;
  }
  return { url, secret };
}

/**
 * Envia o aviso. NUNCA lança: falha (portal fora, tempo esgotado, configuração errada) só é registrada — a operação
 * editorial já foi concluída e não é desfeita; o portal se atualiza pela expiração de segurança (60 s nas matérias).
 * O segredo nunca é registrado.
 */
export async function sendPortalRevalidation(
  events: PortalCacheEvent[],
  config: PortalRevalidateConfig | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status?: number; reason?: string }> {
  const unique = [...new Set(events)];
  if (!config || unique.length === 0) return { ok: false, reason: "não configurado" };
  try {
    const response = await fetchImpl(config.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.secret}` },
      body: JSON.stringify({ events: unique }),
      signal: AbortSignal.timeout(PORTAL_REVALIDATE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      console.warn(`[portal-cache] aviso recusado (${response.status}) para: ${unique.join(",")}`);
      return { ok: false, status: response.status };
    }
    return { ok: true, status: response.status };
  } catch (error) {
    console.warn(`[portal-cache] aviso não entregue (${error instanceof Error ? error.name : "erro"}) para: ${unique.join(",")}`);
    return { ok: false, reason: error instanceof Error ? error.name : "erro" };
  }
}
