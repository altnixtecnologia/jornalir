/**
 * Fotos e quadros do Instagram (03/12/2026). Usa SOMENTE as fotografias da matéria: a capa do portal é sempre o primeiro
 * quadro, individual; a galeria segue na ordem cadastrada, sem repetir a capa. O carrossel oficial aceita até 20 itens.
 *   - até 20 fotos: todas individuais;
 *   - 21 a 39: o mínimo de colagens duplas (uma foto acima da outra) para caber em 20 quadros — as primeiras ficam
 *     individuais e as últimas são agrupadas de duas em duas (21 → 19+1, 25 → 15+5, 30 → 10+10, 39 → capa + 19);
 *   - 40 ou mais: cabem no máximo 39 (capa + 19 duplas); o excedente é informado e exige confirmação — nunca é
 *     descartado em silêncio nem gera segunda publicação.
 */
export const INSTAGRAM_MAX_SLIDES = 20;
export const INSTAGRAM_MAX_PHOTOS = 1 + (INSTAGRAM_MAX_SLIDES - 1) * 2; // 39
export const INSTAGRAM_SIZE = { width: 1080, height: 1350 } as const;

export interface InstagramPhoto { mediaId: string; url: string; alt?: string | null }
export type InstagramSlide = { kind: "single"; photos: [InstagramPhoto] } | { kind: "double"; photos: [InstagramPhoto, InstagramPhoto] };
export interface InstagramPlan { slides: InstagramSlide[]; singles: number; doubles: number; used: number; excess: InstagramPhoto[]; total: number }

/** Capa primeiro; galeria por ordem; sem repetir a mesma mídia (nem o mesmo arquivo). */
export function orderInstagramPhotos(media: Array<{ mediaId: string; role: string; sortOrder?: number | null; url: string | null; alt?: string | null }>): InstagramPhoto[] {
  const withUrl = media.filter((item): item is typeof item & { url: string } => Boolean(item.url));
  const cover = withUrl.find((item) => item.role === "cover");
  const gallery = withUrl.filter((item) => item.role === "gallery")
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.sortOrder ?? 0) - (b.item.sortOrder ?? 0) || a.index - b.index)
    .map(({ item }) => item);
  const seen = new Set<string>();
  const out: InstagramPhoto[] = [];
  for (const item of cover ? [cover, ...gallery] : gallery) {
    if (seen.has(item.mediaId) || seen.has(item.url)) continue;
    seen.add(item.mediaId);
    seen.add(item.url);
    out.push({ mediaId: item.mediaId, url: item.url, alt: item.alt ?? null });
  }
  return out;
}

export function planInstagramSlides(photos: InstagramPhoto[]): InstagramPlan {
  const total = photos.length;
  const usable = photos.slice(0, INSTAGRAM_MAX_PHOTOS);
  const excess = photos.slice(INSTAGRAM_MAX_PHOTOS);
  const n = usable.length;
  const doubles = Math.max(0, n - INSTAGRAM_MAX_SLIDES);
  const singles = n - doubles * 2;
  const slides: InstagramSlide[] = [];
  for (let i = 0; i < singles; i += 1) slides.push({ kind: "single", photos: [usable[i]] });
  for (let i = singles; i < n; i += 2) slides.push({ kind: "double", photos: [usable[i], usable[i + 1]] });
  return { slides, singles, doubles, used: n, excess, total };
}

/** Resumo para a interface e para o histórico (sem URLs). */
export function describeInstagramPlan(plan: InstagramPlan): string {
  if (!plan.total) return "Matéria sem fotografias: o Instagram exige ao menos uma imagem.";
  const parts = [`${plan.total} foto(s)`];
  if (plan.doubles) parts.push(`${plan.singles} individual(is) + ${plan.doubles} colagem(ns) dupla(s)`);
  else parts.push(plan.total === 1 ? "publicação de foto única" : `${plan.singles} quadro(s) individuais`);
  if (plan.excess.length) parts.push(`${plan.excess.length} excedente(s) fora do limite de ${INSTAGRAM_MAX_PHOTOS}`);
  return parts.join(" · ");
}
