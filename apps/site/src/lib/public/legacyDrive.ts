// Consulta legada ao Drive (acervo antigo). Desligada por padrao: o proxy publico de PDF pela Vercel
// esta desativado (P0 de transferencia, 08/12/2026) e /api/jornal-online/drive responderia 503 a cada
// visita. O acervo historico continua disponivel pelo registro oficial e pelo catalogo local (Calameo);
// a rota, o codigo e os dados do Drive foram preservados. Para religar: NEXT_PUBLIC_JORNAL_LEGACY_DRIVE=1.
export const LEGACY_DRIVE_ENABLED = process.env.NEXT_PUBLIC_JORNAL_LEGACY_DRIVE === "1";

export async function fetchLegacyDrive(init?: RequestInit): Promise<{ ok?: boolean; items?: unknown[] } | null> {
  if (!LEGACY_DRIVE_ENABLED) return null;
  try {
    const response = await fetch("/api/jornal-online/drive", { cache: "no-store", ...init });
    return await response.json();
  } catch {
    return null;
  }
}
