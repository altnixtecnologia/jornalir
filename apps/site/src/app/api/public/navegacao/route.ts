import { NextResponse } from "next/server";
import { getCachedAssineEnabled, getCachedSections } from "../../../../lib/public/cachedPublicContent";
import { PUBLIC_CACHE_TTL } from "../../../../lib/public/publicCachePolicy";

// Rota estática com ISR: servida pelo CDN; renovada pelas tags (editorias/"Assine") ou pela expiração de segurança.
// 06/12/2026 (lote local): o CDN guarda só a cópia do ISR, que o evento "section"/"offer" apaga na hora. Sem prazo de CDN
// definido no cabeçalho, nenhuma cópia por cabeçalho fica fora do alcance do evento; o navegador reaproveita por 60 s.
export const revalidate = 300;

/**
 * Navegação pública (editorias do menu e chave do "Assine"), antes consultada pelo NAVEGADOR direto no Supabase a cada
 * montagem do cabeçalho e a cada foco da aba. Agora: uma resposta pública em cache, guardada também no dispositivo.
 */
export async function GET(): Promise<NextResponse> {
  let sections;
  try {
    sections = await getCachedSections();
  } catch {
    // Falha nunca vira "menu vazio" guardado no CDN: resposta sem cache; o navegador mantém a cópia que já tinha.
    return NextResponse.json({ error: "Indisponível." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const assineEnabled = await getCachedAssineEnabled();
  return NextResponse.json(
    { version: 1, sections: sections.map(({ id, slug, name }) => ({ id, slug, name })), assineEnabled, ttl: PUBLIC_CACHE_TTL.taxonomy },
    { headers: { "Cache-Control": "public, max-age=60" } },
  );
}
