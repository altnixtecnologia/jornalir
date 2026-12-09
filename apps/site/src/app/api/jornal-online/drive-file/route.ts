import { NextRequest, NextResponse } from "next/server";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

const DRIVE_FILE_ID = /^[a-zA-Z0-9_-]{10,200}$/;

function enabled(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((value ?? "").trim().toLowerCase());
}

async function getHandler(request: NextRequest): Promise<NextResponse> {
  const id = request.nextUrl.searchParams.get("id");
  if (!enabled(process.env.JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED)) {
    return NextResponse.json(
      { ok: false, error: "Proxy legado desativado." },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "300" } },
    );
  }
  if (!id || !DRIVE_FILE_ID.test(id)) {
    return NextResponse.json({ ok: false, error: "Parâmetro id inválido." }, { status: 400 });
  }

  const url = `https://drive.google.com/uc?export=download&id=${id}`;

  try {
    const upstreamHeaders = new Headers();
    for (const header of ["range", "if-none-match", "if-modified-since"]) {
      const value = request.headers.get(header);
      if (value) upstreamHeaders.set(header, value);
    }
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "follow",
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok || !response.body) {
      return NextResponse.json({ ok: false, error: "Falha ao baixar PDF do Drive." }, { status: 502 });
    }

    const contentType = response.headers.get("content-type") ?? "application/pdf";
    if (contentType.includes("text/html")) {
      return NextResponse.json({ ok: false, error: "O Drive não entregou um PDF." }, { status: 502 });
    }
    const headers = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    });
    for (const header of ["accept-ranges", "content-length", "content-range", "etag", "last-modified"]) {
      const value = response.headers.get(header);
      if (value) headers.set(header, value);
    }
    return new NextResponse(response.body, {
      status: response.status,
      headers: {
        ...Object.fromEntries(headers.entries()),
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Erro ao buscar arquivo no Drive." }, { status: 502 });
  }
}

export const GET = withRemoteAnalyzer({ module: "entrega-pdf", operation: "drive-arquivo" }, getHandler);
