import { NextResponse, type NextRequest } from "next/server";
import { getCachedEditionRows, releasedEditionItemById, releasedEditionItems } from "../../../../lib/public/cachedEditions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const UUID_LIKE = /^[0-9a-f-]{8,64}$/i;
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Edições públicas do Jornal Online (P1, 04/12/2026).
 * - Sem parâmetro: lista completa (página do acervo), igual à de antes.
 * - `?id=<uuid>`: somente a edição pedida (página de leitura), em vez das ~500.
 * As linhas vêm do Data Cache (tag `pub:editions`); a liberação por data/hora é conferida aqui, a cada requisição.
 * A resposta continua `no-store` no navegador/CDN, então a renovação após o aviso do sistema é imediata.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const id = request.nextUrl.searchParams.get("id");
  try {
    const rows = await getCachedEditionRows();
    const nowMs = Date.now();
    if (id !== null) {
      const item = UUID_LIKE.test(id) ? releasedEditionItemById(rows, id, nowMs) : null;
      return item
        ? NextResponse.json({ ok: true, items: [item] }, { headers: NO_STORE })
        : NextResponse.json({ ok: false, error: "Edição não encontrada.", items: [] }, { status: 404, headers: NO_STORE });
    }
    return NextResponse.json({ ok: true, items: releasedEditionItems(rows, nowMs) }, { headers: NO_STORE });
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
