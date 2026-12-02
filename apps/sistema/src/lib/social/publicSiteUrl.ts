/**
 * Endereço público usado no compartilhamento — somente o domínio oficial do portal.
 *
 * Em 02/12/2026 o domínio informativoregional.net ainda aponta para o site antigo e o portal novo responde em endereço
 * provisório da Vercel, que NÃO pode ser divulgado. Enquanto JORNALIR_SOCIAL_PUBLIC_SITE_URL não estiver definido com o
 * domínio oficial, o compartilhamento real fica bloqueado; e, mesmo definido, o worker confere antes de publicar que a
 * matéria responde 200 nesse domínio com og:url idêntico ao link (prova de que o DNS já leva ao portal novo).
 */
export const OFFICIAL_SITE_HOSTS = ["www.informativoregional.net", "informativoregional.net"] as const;

export type PublicSiteUrlResult = { ok: true; baseUrl: string } | { ok: false; reason: string };

export function resolvePublicSiteBaseUrl(raw: string | undefined | null): PublicSiteUrlResult {
  const value = (raw ?? "").trim();
  if (!value) return { ok: false, reason: "Domínio oficial do portal ainda não configurado para compartilhamento." };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "Endereço do portal inválido." };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "O portal precisa ser compartilhado por HTTPS." };
  if (!(OFFICIAL_SITE_HOSTS as readonly string[]).includes(url.hostname.toLowerCase())) {
    return { ok: false, reason: "Somente o domínio oficial informativoregional.net pode ser compartilhado." };
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || url.port) {
    return { ok: false, reason: "Use apenas o endereço raiz do portal (https://www.informativoregional.net)." };
  }
  return { ok: true, baseUrl: `https://${url.hostname.toLowerCase()}` };
}

/** Mesmo formato do canonical/og:url do portal: /noticias/<slug codificado>. */
export function articlePublicUrl(baseUrl: string, slug: string): string {
  return `${baseUrl}/noticias/${encodeURIComponent(slug)}`;
}

export function publicSiteDisplayHost(baseUrl: string | null): string {
  if (!baseUrl) return "INFORMATIVOREGIONAL.NET";
  return new URL(baseUrl).hostname.replace(/^www\./, "").toUpperCase();
}
