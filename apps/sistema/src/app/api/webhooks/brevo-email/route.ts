import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "../../../../lib/supabase/admin";
import { handleBrevoWebhook } from "../../../../lib/nfse/brevoWebhookHandler";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Webhook do Brevo (e-mail transacional): só confirma ou contesta entregas de tentativas NFS-e já existentes.
 * Autenticação: Authorization: Bearer BREVO_WEBHOOK_SECRET (nunca em query string). Não envia e-mail,
 * não emite nota e não expõe documento ou dado fiscal. Independe da liberação da emissão fiscal.
 */
async function postHandler(req: NextRequest): Promise<NextResponse> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > 100_000) return NextResponse.json({ error: "Corpo excede o limite." }, { status: 413, headers: { "Cache-Control": "no-store" } });
  const result = await handleBrevoWebhook({
    rawBody: await req.text(),
    // A documentacao do Brevo confirma a autenticacao Bearer no cadastro do webhook, mas NAO informa o cabecalho
    // enviado. Aceita `Authorization: Bearer <segredo>` OU, se o webhook for cadastrado com `headers`, o cabecalho
    // customizado `X-Altnix-Webhook-Token: <segredo>` (mesma comparacao em tempo constante e mesmo segredo).
    authorization: req.headers.get("authorization")
      ?? (req.headers.get("x-altnix-webhook-token") ? "Bearer " + req.headers.get("x-altnix-webhook-token") : null),
    secret: process.env.BREVO_WEBHOOK_SECRET,
    getAdmin: createSupabaseAdminClient,
  });
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}

export const POST = withRemoteAnalyzer({ module: "financeiro", operation: "webhook-brevo-email", reportAnyAuth: true }, postHandler);
