import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { PUBLIC_CACHE_TAGS, PUBLIC_CACHE_TTL } from "../../../../lib/public/publicCachePolicy";
import { withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

interface DriveEdition {
  id: string;
  title: string;
  dateLabel: string;
  category: string;
  pdfPath: string;
  sourceUrl: string;
}

const DEFAULT_FOLDER_ID = "1lhyhSYnD_h2t5fmdQLXJsvQl7iJ90nsV";

function parseDriveFolderHtml(html: string): DriveEdition[] {
  const pattern = /id="entry-([a-zA-Z0-9_-]+)"[\s\S]*?flip-entry-title">([^<]+)</g;
  const items: DriveEdition[] = [];
  let match: RegExpExecArray | null = pattern.exec(html);

  while (match) {
    const fileId = match[1];
    const rawTitle = match[2]?.trim() ?? "Edição";
    const cleanTitle = rawTitle.replace(/\.pdf$/i, "");
    items.push({
      id: `drive-${fileId}`,
      title: `Informativo Regional - ${cleanTitle}`,
      dateLabel: "", // Nunca expor o provedor de armazenamento ao leitor (PR #8).
      category: "Edição Semanal",
      pdfPath: `https://drive.google.com/file/d/${fileId}/preview`,
      sourceUrl: `https://drive.google.com/file/d/${fileId}/view`,
    });
    match = pattern.exec(html);
  }

  return items.sort((a, b) => b.title.localeCompare(a.title, "pt-BR", { numeric: true }));
}

class DriveReadError extends Error {}

/** Lê e interpreta a pasta pública. Falha LANÇA (nunca fica guardada no cache). */
async function fetchDriveEditions(): Promise<DriveEdition[]> {
  const folderId = process.env.DRIVE_PUBLIC_FOLDER_ID || DEFAULT_FOLDER_ID;
  const url = `https://drive.google.com/embeddedfolderview?id=${folderId}#list`;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new DriveReadError("Falha ao ler pasta do Drive.");
  return parseDriveFolderHtml(await response.text());
}

/**
 * Pasta histórica do Drive em cache (P1, 04/12/2026): antes, cada visita ao acervo e cada página de leitura baixava e
 * interpretava o HTML da pasta. Agora uma leitura por hora (ou após o aviso "edition" do sistema).
 */
const driveCached = unstable_cache(() => fetchDriveEditions(), ["pub-v1", "editions-drive"], {
  tags: [PUBLIC_CACHE_TAGS.editions],
  revalidate: PUBLIC_CACHE_TTL.editionsDrive,
});

async function getHandler(): Promise<NextResponse> {
  try {
    const items = await driveCached();
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    if (error instanceof DriveReadError) {
      return NextResponse.json({ ok: false, items: [], error: error.message }, { status: 502 });
    }
    return NextResponse.json({ ok: false, items: [], error: "Erro interno ao carregar edições." }, { status: 500 });
  }
}

export const GET = withRemoteAnalyzer({ module: "entrega-pdf", operation: "drive-lista" }, getHandler);
