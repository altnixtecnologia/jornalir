import { NextResponse, type NextRequest } from "next/server";
import { getCachedEditionRows, releasedEditionItemById, releasedEditionItems } from "../../../../lib/public/cachedEditions";
import {
  editionDeliveryUnavailableResponse,
  getEditionAssetBaseUrl,
  isJornalOnlineEnabled,
} from "../../../../lib/server/editionDeliveryConfig";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const UUID_LIKE = /^[0-9a-f-]{8,64}$/i;
const NO_STORE = { "Cache-Control": "no-store" };
const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 48;

function positiveInteger(value: string | null, fallback: number, maximum: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

function normalizeSearch(value: string | null): string {
  return (value ?? "").trim().toLocaleLowerCase("pt-BR").slice(0, 120);
}

/**
 * Edições públicas do Jornal Online (P1, 04/12/2026).
 * - Sem `id`: página pequena do acervo; busca continua cobrindo todas as edições liberadas.
 * - `?id=<uuid>`: somente a edição pedida (página de leitura), em vez das ~500.
 * As linhas vêm do Data Cache (tag `pub:editions`); a liberação por data/hora é conferida aqui, a cada requisição.
 * A resposta continua `no-store` no navegador/CDN, então a renovação após o aviso do sistema é imediata.
 */
async function getHandler(request: NextRequest): Promise<Response> {
  if (!isJornalOnlineEnabled()) return editionDeliveryUnavailableResponse();
  const assetBaseUrl = getEditionAssetBaseUrl();
  if (!assetBaseUrl) return editionDeliveryUnavailableResponse();
  const id = request.nextUrl.searchParams.get("id");
  try {
    const rows = await getCachedEditionRows();
    const nowMs = Date.now();
    if (id !== null) {
      const item = UUID_LIKE.test(id) ? releasedEditionItemById(rows, id, nowMs, assetBaseUrl) : null;
      return item
        ? NextResponse.json({ ok: true, items: [item] }, { headers: NO_STORE })
        : NextResponse.json({ ok: false, error: "Edição não encontrada.", items: [] }, { status: 404, headers: NO_STORE });
    }
    const page = positiveInteger(request.nextUrl.searchParams.get("page"), 1, Number.MAX_SAFE_INTEGER);
    const pageSize = positiveInteger(request.nextUrl.searchParams.get("pageSize"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const search = normalizeSearch(request.nextUrl.searchParams.get("q"));
    const released = releasedEditionItems(rows, nowMs, assetBaseUrl);
    const filtered = search
      ? released.filter((item) => `${item.title} ${item.category} ${item.dateLabel} ${item.editionNumber}`.toLocaleLowerCase("pt-BR").includes(search))
      : released;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return NextResponse.json({
      ok: true,
      items: filtered.slice(start, start + pageSize),
      pagination: {
        page: safePage,
        pageSize,
        total,
        totalPages,
        hasMore: safePage < totalPages,
      },
    }, { headers: NO_STORE });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Não foi possível carregar o acervo.",
        items: [],
      },
      { status: 500, headers: NO_STORE },
    );
  }
}

export const GET = withRemoteAnalyzer({ module: "entrega-pdf", operation: "lista-edicoes" }, getHandler);
