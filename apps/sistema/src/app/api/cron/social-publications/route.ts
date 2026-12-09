import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { runSocialPublicationsOnce } from "../../../../lib/social/socialPublicationRunner.server";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Compartilhamentos vencidos (Facebook). Acionada pelo pg_cron (public.invoke_social_publications_cron) somente quando a
 * chave de ativação está ligada e há item vencido de matéria já publicada — fila vazia não chega aqui.
 */
async function getHandler(request: NextRequest): Promise<NextResponse> {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    const result = await runSocialPublicationsOnce();
    return NextResponse.json(result);
  } catch (error) {
    console.error("[social-publications] falha:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Falha no processamento dos compartilhamentos" }, { status: 500 });
  }
}

export const GET = withRemoteAnalyzer({ module: "publicacao", operation: "redes-sociais", authBearer: true }, getHandler);
