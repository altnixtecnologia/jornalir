// Aviso ÚNICO e consolidado ao portal no fim de uma importação efetiva (04/12/2026). Mesmo contrato do sistema
// (Módulo 1, apps/sistema/src/lib/portal/portalRevalidation.ts): POST {events:[...]} com Bearer para
// PORTAL_REVALIDATE_URL (/api/revalidar). Nunca um aviso por matéria. Sem configuração = não envia (o portal se
// atualiza pela expiração de segurança; hoje, em produção, o portal ainda nem usa esse cache). Nunca lança e nunca
// registra o segredo.
export const PORTAL_NOTIFY_TIMEOUT_MS = 3000;

export function portalNotifyConfigFromEnv(env = process.env) {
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

export async function notifyPortalOnce(events, config, fetchImpl = fetch) {
  const unique = [...new Set(events)];
  if (!config || unique.length === 0) return { sent: false, reason: "não configurado" };
  try {
    const res = await fetchImpl(config.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.secret}` },
      body: JSON.stringify({ events: unique }),
      signal: AbortSignal.timeout(PORTAL_NOTIFY_TIMEOUT_MS),
    });
    return { sent: res.ok, status: res.status };
  } catch (error) {
    return { sent: false, reason: error?.name ?? "erro" };
  }
}
