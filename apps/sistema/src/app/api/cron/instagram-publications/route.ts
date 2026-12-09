import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { runInstagramPublicationsOnce } from "../../../../lib/social/instagramRunner.server";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// O worker trabalha no máximo ~40 s por execução e devolve o pedido à fila com o progresso gravado; nunca depende só
// deste limite.
export const maxDuration = 60;

/**
 * Etapas do compartilhamento no Instagram. Acionada pelo banco (public.invoke_instagram_publications, via gatilho quando
 * um pedido entra na fila e pelo vigia temporário) — fila vazia não chega aqui. Um pedido por execução.
 */
async function getHandler(request: NextRequest): Promise<NextResponse> {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runInstagramPublicationsOnce({ budgetMs: 40_000 }));
  } catch (error) {
    console.error("[instagram-publications] falha:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Falha no processamento do Instagram" }, { status: 500 });
  }
}

export const GET = withRemoteAnalyzer({ module: "publicacao", operation: "instagram", authBearer: true }, getHandler);
