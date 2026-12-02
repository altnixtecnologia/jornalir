import type { EditorialPlacementType } from "@ir/types";

export interface PublicSection {
  id: string;
  slug: string;
  name: string;
}

export interface PublicLocality {
  id: string;
  slug: string;
  name: string;
  scope: string;
}

export interface PublicArticleMedia {
  mediaId: string;
  role: "cover" | "gallery";
  order: number;
  url: string;
  altText?: string;
  caption?: string;
  credit?: string;
  /** Dimensões da imagem (quando conhecidas) — usadas em og:image:width/height. */
  width?: number;
  height?: number;
}

/**
 * Matéria pública real (Fase 30) — só os campos que o portal usa de
 * verdade (item 5). Nada de `created_by`/`internal_reference`/etc.
 */
export interface PublicArticle {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  body: string;
  sourceUrl?: string;
  sectionId: string;
  sectionName: string;
  sectionSlug: string;
  localityId: string;
  localityName: string;
  urgent: boolean;
  publishedAt: string;
  /** Revisão editorial real após publicação; não é o updated_at técnico. */
  editedAt?: string;
  cover?: PublicArticleMedia;
  gallery: PublicArticleMedia[];
}

export type PublicPlacementType = Exclude<EditorialPlacementType, "none">;
