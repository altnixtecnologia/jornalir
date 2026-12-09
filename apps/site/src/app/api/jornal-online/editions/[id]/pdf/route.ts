import { handleEditionAssetRequest } from "../../../../../../lib/server/editionAssetProxy";
import { editionDeliveryUnavailableResponse, isLegacyEditionProxyEnabled } from "../../../../../../lib/server/editionDeliveryConfig";
import { withRemoteAnalyzer } from "../../../../../../lib/analyzer/remote-client";

// SDK da AWS (R2) não roda no runtime Edge da Vercel; precisa do Node.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

async function getHandler(request: Request, { params }: RouteParams): Promise<Response> {
  if (!isLegacyEditionProxyEnabled()) return editionDeliveryUnavailableResponse();
  const { id } = await params;
  const url = new URL(request.url);
  return handleEditionAssetRequest({
    id,
    kind: "pdf",
    method: "GET",
    rangeHeader: request.headers.get("range"),
    ifNoneMatch: request.headers.get("if-none-match"),
    ifModifiedSince: request.headers.get("if-modified-since"),
    download: url.searchParams.get("download") === "1",
  });
}

export async function HEAD(request: Request, { params }: RouteParams): Promise<Response> {
  if (!isLegacyEditionProxyEnabled()) return editionDeliveryUnavailableResponse();
  const { id } = await params;
  return handleEditionAssetRequest({
    id,
    kind: "pdf",
    method: "HEAD",
    rangeHeader: request.headers.get("range"),
    ifNoneMatch: request.headers.get("if-none-match"),
    ifModifiedSince: request.headers.get("if-modified-since"),
    download: false,
  });
}

export const GET = withRemoteAnalyzer({ module: "entrega-pdf", operation: "pdf-edicao" }, getHandler);
