/**
 * Prova de que uma página pública é a matéria que será compartilhada (02/12/2026).
 *
 * Produção: o link é o endereço oficial da matéria no portal novo; a página precisa responder 200 sem redirecionamento,
 * com og:url idêntico e imagem do cartão acessível.
 *
 * Homologação (antes da troca do DNS): o operador informa o endereço público da MESMA matéria (ex.: no site atual em
 * informativoregional.net). Nada é presumido — além das regras acima, o título da página (og:title) precisa ser o título da
 * matéria e, para matérias importadas do site antigo, o identificador numérico no fim do endereço ("….15490948") precisa
 * ser o mesmo do fim do slug ("…-15490948").
 */
export interface PublicPageMeta {
  status: number;
  ogUrl: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  imageOk: boolean | null;
}

export interface ProofArticle {
  title: string;
  slug: string | null;
  origin: string;
}

const meta = (html: string, property: string): string | null => {
  const tag = new RegExp(`<meta\\b[^>]*\\bproperty=["']${property.replace(/[:]/g, "\\:")}["'][^>]*>`, "i").exec(html)?.[0];
  if (!tag) return null;
  const match = /\bcontent=["']([^"']*)["']/i.exec(tag);
  return match ? decodeEntities(match[1]).trim() : null;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)));
}

export function parsePublicPageMeta(html: string, status: number): Omit<PublicPageMeta, "imageOk"> {
  const head = html.slice(0, 1_000_000);
  return {
    status,
    ogUrl: meta(head, "og:url"),
    ogTitle: meta(head, "og:title"),
    ogDescription: meta(head, "og:description"),
    ogImage: meta(head, "og:image"),
  };
}

export function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href.replace(/\/$/, "") === new URL(b).href.replace(/\/$/, "");
  } catch {
    return false;
  }
}

/** Compara títulos sem acentos, caixa, pontuação e espaços duplicados. */
export function normalizeTitle(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function legacyIdFromSlug(slug: string | null): string | null {
  return slug ? /-(\d{5,})$/.exec(slug)?.[1] ?? null : null;
}

export function legacyIdFromUrl(link: string): string | null {
  try {
    return /\.(\d{5,})$/.exec(new URL(link).pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Endereço de homologação aceitável: https, host autorizado, sem credenciais/porta. */
export function validateHomologationLink(link: string, allowedHosts: string[]): string | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return "Endereço inválido.";
  }
  if (url.protocol !== "https:") return "Use um endereço https.";
  if (url.username || url.password || url.port) return "Endereço inválido.";
  if (!allowedHosts.map((host) => host.toLowerCase()).includes(url.hostname.toLowerCase())) {
    return "Endereço não autorizado para homologação (use o domínio oficial do portal).";
  }
  return null;
}

export type ProofResult = { ok: true } | { ok: false; message: string };

export function verifyProductionPage(page: PublicPageMeta, link: string): ProofResult {
  if (page.status !== 200) return { ok: false, message: `A matéria não respondeu no domínio oficial (HTTP ${page.status}).` };
  if (!page.ogUrl || !sameUrl(page.ogUrl, link)) {
    return { ok: false, message: "A página não informa este endereço oficial em og:url (domínio ou portal ainda não migrado)." };
  }
  if (page.ogImage && page.imageOk === false) return { ok: false, message: "A imagem do cartão não está acessível publicamente." };
  return { ok: true };
}

export function verifyHomologationPage(page: PublicPageMeta, link: string, article: ProofArticle): ProofResult {
  if (page.status !== 200) return { ok: false, message: `O endereço não respondeu (HTTP ${page.status}); redirecionamentos não são aceitos.` };
  if (!page.ogUrl || !sameUrl(page.ogUrl, link)) {
    return { ok: false, message: "A página não declara este mesmo endereço em og:url." };
  }
  if (!page.ogTitle || normalizeTitle(page.ogTitle) !== normalizeTitle(article.title)) {
    return { ok: false, message: "O título da página (og:title) não é o título desta matéria." };
  }
  const urlId = legacyIdFromUrl(link);
  const slugId = legacyIdFromSlug(article.slug);
  if (article.origin === "legacy_site" && slugId && urlId !== slugId) {
    return { ok: false, message: `O identificador do endereço não corresponde ao da matéria importada (${slugId}).` };
  }
  if (urlId && slugId && urlId !== slugId) {
    return { ok: false, message: "O identificador do endereço não corresponde ao desta matéria." };
  }
  if (page.ogImage && page.imageOk === false) return { ok: false, message: "A imagem do cartão não está acessível publicamente." };
  return { ok: true };
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
const CRAWLER_UA = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

/** Lê a página como o robô da Meta: sem seguir redirecionamentos; confere a imagem do cartão com HEAD. */
export async function inspectPublicPage(link: string, fetchImpl: FetchLike = fetch): Promise<PublicPageMeta | { error: string }> {
  let response: Response;
  try {
    response = await fetchImpl(link, {
      method: "GET", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { "User-Agent": CRAWLER_UA, Accept: "text/html" },
    });
  } catch (error) {
    return { error: "O endereço não respondeu (" + (error instanceof Error ? error.name : "falha") + ")." };
  }
  if (response.status !== 200) return { status: response.status, ogUrl: null, ogTitle: null, ogDescription: null, ogImage: null, imageOk: null };
  const page = parsePublicPageMeta(await response.text(), response.status);
  let imageOk: boolean | null = null;
  if (page.ogImage) {
    try {
      const image = await fetchImpl(page.ogImage, {
        method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(10000), headers: { "User-Agent": CRAWLER_UA },
      });
      imageOk = image.ok && (image.headers.get("content-type") ?? "").startsWith("image/");
    } catch {
      imageOk = false;
    }
  }
  return { ...page, imageOk };
}
