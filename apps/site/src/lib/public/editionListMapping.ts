export interface NewspaperEditionRow {
  id: string;
  edition_number: number;
  publication_date: string;
  title: string | null;
  pdf_url: string | null;
  cover_url: string | null;
  page_count: number | null;
  archive_provider: string | null;
  pdf_r2_key: string | null;
  cover_r2_key: string | null;
}

export interface OnlineEditionItem {
  id: string;
  title: string;
  dateLabel: string;
  publicationDate: string;
  category: string;
  editionNumber: number;
  pdfPath: string | null;
  sourceUrl: string | null;
  coverUrl: string | null;
  pageCount?: number;
  archiveProvider: string;
}

const DRIVE_FILE_ID = /^[a-zA-Z0-9_-]{10,200}$/;

function extractDriveFileId(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, "https://jornalir.invalid");
    const pathMatch = /\/file\/d\/([^/]+)/.exec(url.pathname);
    const candidate = pathMatch?.[1] ?? url.searchParams.get("id");
    return candidate && DRIVE_FILE_ID.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function dateLabel(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("pt-BR");
}

/**
 * Edições do acervo R2 recebem URLs opacas do Worker ligado ao bucket
 * privado. A chave técnica do objeto nunca vai ao navegador. O caminho sem
 * base existe somente para compatibilidade de testes/ferramentas locais; a
 * API pública exige a base HTTPS configurada.
 */
export function mapEditionRow(row: NewspaperEditionRow, assetBaseUrl?: string | null): OnlineEditionItem {
  const isR2 = row.archive_provider === "r2";
  const isDrive = row.archive_provider === "drive";
  const directBase = assetBaseUrl?.replace(/\/$/, "");
  const driveFileId = isDrive ? extractDriveFileId(row.pdf_url) : null;
  const pdfPath = isR2 && row.pdf_r2_key
    ? `${directBase ?? ""}/editions/${row.id}/pdf`
    : driveFileId
      ? `https://drive.google.com/file/d/${driveFileId}/preview`
      : row.pdf_url;
  const coverUrl = isR2 && row.cover_r2_key
    ? `${directBase ?? ""}/editions/${row.id}/cover`
    : row.cover_url;
  return {
    id: row.id,
    title: row.title || `Edição ${row.edition_number}`,
    dateLabel: dateLabel(row.publication_date),
    publicationDate: row.publication_date,
    category: `Edição ${row.edition_number}`,
    editionNumber: row.edition_number,
    pdfPath,
    sourceUrl: isDrive ? row.pdf_url ?? pdfPath : pdfPath,
    coverUrl,
    pageCount: row.page_count ?? undefined,
    archiveProvider: row.archive_provider ?? "external",
  };
}
