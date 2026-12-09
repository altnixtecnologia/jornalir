import "server-only";
import { unstable_cache } from "next/cache";
import { getPublicSupabaseClient } from "./supabasePublicClient";
import { mapEditionRow, type NewspaperEditionRow, type OnlineEditionItem } from "./editionListMapping";
import { isEditionPubliclyReleased } from "./editionPublicRelease";
import { PUBLIC_CACHE_TAGS as T, PUBLIC_CACHE_TTL as TTL } from "./publicCachePolicy";

/**
 * Jornal Online — edições em cache (P1, 04/12/2026), na mesma infraestrutura do Módulo 1 (Data Cache do Next,
 * tag `pub:editions`, invalidada pelo evento "edition" do sistema, com expiração de segurança).
 *
 * Antes: cada visita ao acervo, cada página de leitura e CADA requisição do PDF/capa (inclusive Range e HEAD)
 * consultava o Supabase. Agora uma única leitura das edições ativas fica guardada e é reaproveitada pela listagem,
 * pela página de leitura (busca por id) e pelo proxy de arquivos.
 *
 * Regra de liberação preservada: a leitura em cache NÃO filtra por data/hora; `isEditionPubliclyReleased` é aplicada a
 * cada requisição. Assim uma edição programada aparece na hora certa sem depender do cache expirar. Falhas da consulta
 * lançam dentro da função em cache e nunca ficam guardadas.
 */
export type EditionRow = NewspaperEditionRow & { active: boolean; available_at: string | null };

const COLUMNS =
  "id, edition_number, publication_date, title, pdf_url, cover_url, page_count, archive_provider, pdf_r2_key, cover_r2_key, active, available_at";

export async function fetchActiveEditionRows(): Promise<EditionRow[]> {
  const { data, error } = await getPublicSupabaseClient()
    .from("newspaper_editions")
    .select(COLUMNS)
    .eq("active", true)
    // Edição do acervo R2 pode não ter pdf_url externo: não pode sumir por isso.
    .or("pdf_url.not.is.null,pdf_r2_key.not.is.null")
    .order("publication_date", { ascending: false })
    .order("edition_number", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as EditionRow[];
}

const rowsCached = unstable_cache(() => fetchActiveEditionRows(), ["pub-v1", "editions-rows"], {
  tags: [T.editions],
  revalidate: TTL.editions,
});

export function getCachedEditionRows(): Promise<EditionRow[]> {
  return rowsCached();
}

/** Lista pública (mesma ordem e mesmo formato de antes), já filtrada pela liberação no instante da requisição. */
export function releasedEditionItems(
  rows: EditionRow[],
  nowMs: number = Date.now(),
  assetBaseUrl?: string | null,
): OnlineEditionItem[] {
  return rows.filter((row) => isEditionPubliclyReleased(row, nowMs)).map((row) => mapEditionRow(row, assetBaseUrl));
}

/** Uma edição liberada por id (página de leitura), sem enviar as demais ao navegador. */
export function releasedEditionItemById(
  rows: EditionRow[],
  id: string,
  nowMs: number = Date.now(),
  assetBaseUrl?: string | null,
): OnlineEditionItem | null {
  const row = rows.find((candidate) => candidate.id === id);
  return row && isEditionPubliclyReleased(row, nowMs) ? mapEditionRow(row, assetBaseUrl) : null;
}
