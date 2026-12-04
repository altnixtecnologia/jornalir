import { NextRequest, NextResponse } from "next/server";
import { isTrustedR2PublicUrl } from "../../../lib/editorial/r2PublicBases";
import { createSupabaseServerClient } from "../../../lib/supabase/server";

/**
 * Proxy same-origin só pra permitir `canvas.drawImage`/`toBlob` no editor
 * de imagem da matéria — objetos do R2 não têm CORS habilitado, então um
 * `<img>` carregado direto da URL pública do R2 "mancha" o canvas (erro de
 * segurança ao tentar ler os pixels). Não é um mecanismo de storage novo:
 * só re-serve, no mesmo domínio, um objeto que já é público no R2.
 *
 * Segurança (04/12/2026, autorizada pelo proprietário):
 * - EXCLUSIVO do editor administrativo: exige sessão da equipe e uma das ações editoriais que abrem o editor de
 *   imagem (criar/editar matérias ou gerenciar mídias), conferidas no banco (`staff_can_module_action`). O portal e o
 *   aplicativo não usam esta rota; as fotos públicas continuam servidas direto pelo R2, sem mudança.
 * - Origem EXATA dos endereços públicos do bucket (r2.dev atual e apelidos do futuro domínio de mídias).
 * - Redirecionamentos não são seguidos (nenhum destino fora da lista), tempo limite, só imagens e tamanho máximo.
 */
const EDITORIAL_IMAGE_ACTIONS = ["materias_editar", "materias_criar", "midias_gerenciar"] as const;
const UPSTREAM_TIMEOUT_MS = 15_000;
/** Originais aceitos no envio têm até 8 MB; WebP/recortes ficam bem abaixo. Folga para fotos antigas do acervo. */
const MEDIA_PROXY_MAX_BYTES = 25 * 1024 * 1024;

async function editorialImageAccess(): Promise<"ok" | "unauthenticated" | "forbidden"> {
  const client = createSupabaseServerClient();
  const { data: auth, error } = await client.auth.getUser();
  if (error || !auth.user) return "unauthenticated";
  for (const action of EDITORIAL_IMAGE_ACTIONS) {
    const { data } = await client.rpc("staff_can_module_action", { p_module: "editorial", p_action: action });
    if (data === true) return "ok";
  }
  return "forbidden";
}

/** Repassa o corpo interrompendo se passar do limite (Content-Length pode faltar ou mentir). */
function limitedBody(body: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  let total = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > maxBytes) controller.error(new Error("Imagem acima do limite."));
      else controller.enqueue(chunk);
    },
  }));
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = request.nextUrl.searchParams.get("url");
  // Origem exata de R2_PUBLIC_BASE_URL (ou de R2_PUBLIC_BASE_URL_ALIASES, para o futuro domínio de mídias).
  if (!url || !isTrustedR2PublicUrl(url)) {
    return NextResponse.json({ error: "URL de imagem inválida." }, { status: 400 });
  }

  const access = await editorialImageAccess();
  if (access === "unauthenticated") return NextResponse.json({ error: "Sessão inválida. Faça login novamente." }, { status: 401 });
  if (access === "forbidden") return NextResponse.json({ error: "Sem permissão para editar imagens das matérias." }, { status: 403 });

  const upstream = await fetch(url, {
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  }).catch(() => null);
  if (!upstream || upstream.status !== 200 || !upstream.body) {
    return NextResponse.json({ error: "Não foi possível carregar a imagem." }, { status: 502 });
  }
  const contentType = upstream.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) {
    return NextResponse.json({ error: "O arquivo não é uma imagem." }, { status: 415 });
  }
  const declared = Number(upstream.headers.get("content-length") ?? "0");
  if (declared > MEDIA_PROXY_MAX_BYTES) {
    return NextResponse.json({ error: "Imagem acima do limite para edição." }, { status: 413 });
  }

  return new NextResponse(limitedBody(upstream.body, MEDIA_PROXY_MAX_BYTES), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
