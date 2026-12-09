import { handleEditionPdfProxyRequest } from "../../../../../../../lib/editorial/editionPdfProxy";
import {
  handleEditionDirectDeliveryRequest,
  isAdminEditionLegacyProxyEnabled,
} from "../../../../../../../lib/editorial/editionDirectDelivery";
import { withRemoteAnalyzer } from "../../../../../../../lib/analyzer/remote-client";

// SDK da AWS (R2) não roda no runtime Edge da Vercel; precisa do Node.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

async function getHandler(request: Request, props: RouteParams): Promise<Response> {
  const params = await props.params;
  if (!isAdminEditionLegacyProxyEnabled()) {
    const mode = new URL(request.url).searchParams.get("intent") === "url" ? "json" : "redirect";
    return handleEditionDirectDeliveryRequest(params.id, mode);
  }
  return handleEditionPdfProxyRequest({
    editionId: params.id,
    method: "GET",
    rangeHeader: request.headers.get("range"),
  });
}

export async function HEAD(request: Request, props: RouteParams): Promise<Response> {
  const params = await props.params;
  if (!isAdminEditionLegacyProxyEnabled()) {
    return handleEditionDirectDeliveryRequest(params.id, "redirect");
  }
  return handleEditionPdfProxyRequest({
    editionId: params.id,
    method: "HEAD",
    rangeHeader: request.headers.get("range"),
  });
}

export const GET = withRemoteAnalyzer({ module: "entrega-pdf", operation: "pdf-edicao-admin" }, getHandler);
