import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { runCredentialAlerts } from "../../../../lib/credentials/credentialAlertsRuntime.server";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aviso de vencimento/invalidação de credenciais (Telegram). Acionada pelo pg_cron
 * (public.invoke_integration_credential_alerts_cron) SOMENTE quando há aviso pendente — dia sem aviso não chega aqui.
 */
async function getHandler(request: NextRequest): Promise<NextResponse> {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runCredentialAlerts());
  } catch {
    console.error("[credential-alerts] falha no processamento");
    return NextResponse.json({ error: "Falha no processamento dos avisos" }, { status: 500 });
  }
}

export const GET = withRemoteAnalyzer({ module: "seguranca", operation: "alertas-credenciais", authBearer: true }, getHandler);
