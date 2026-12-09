import { timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { PUBLIC_CACHE_TAGS, tagsForEvents } from "../../../lib/public/publicCachePolicy";
import { withRemoteAnalyzer } from "../../../lib/analyzer/remote-client";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function authorized(header: string | null, secret: string): boolean {
  const given = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Invalidação do cache público por evento (Módulo 1). Chamada pelo sistema administrativo (outro projeto na Vercel) e,
 * para publicações programadas, pelo banco (pg_net). Autenticada por segredo compartilhado (PORTAL_REVALIDATE_SECRET,
 * mínimo de 32 caracteres); aceita só eventos de uma lista fechada, que viram tags conhecidas — nunca caminhos ou tags
 * arbitrários. Não registra o segredo. Se falhar, o conteúdo ainda se atualiza pela expiração de segurança.
 */
async function postHandler(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.PORTAL_REVALIDATE_SECRET ?? "";
  if (secret.length < 32) return NextResponse.json({ ok: false, error: "Invalidação não configurada." }, { status: 503, headers: NO_STORE });
  if (!authorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false, error: "Não autorizado." }, { status: 401, headers: NO_STORE });
  }
  const raw = await request.text();
  if (raw.length > 2048) return NextResponse.json({ ok: false, error: "Requisição grande demais." }, { status: 413, headers: NO_STORE });
  let body: { events?: unknown };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: false, error: "JSON inválido." }, { status: 400, headers: NO_STORE }); }
  const parsed = tagsForEvents(body?.events);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400, headers: NO_STORE });
  for (const tag of parsed.tags) revalidateTag(tag);
  // Jornal Online: a página lê as edições no navegador; o caminho garante que o HTML também seja renovado.
  if (parsed.tags.includes(PUBLIC_CACHE_TAGS.editions)) revalidatePath("/jornal-online");
  console.info("[revalidar] eventos:", parsed.events.join(","));
  return NextResponse.json({ ok: true, tags: parsed.tags }, { headers: NO_STORE });
}

export function GET(): NextResponse {
  return NextResponse.json({ ok: false, error: "Use POST." }, { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}

export const POST = withRemoteAnalyzer({ module: "publicacao", operation: "revalidar-cache", reportAnyAuth: true }, postHandler);
