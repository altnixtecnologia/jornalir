/** Resposta XML dos feeds: sucesso com cache de CDN; falha 503 SEM cache (nunca guardar erro). */
export function xmlResponse(xml: string, cacheControl: string): Response {
  return new Response(xml, {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": cacheControl, "X-Content-Type-Options": "nosniff" },
  });
}

export function feedUnavailable(): Response {
  return new Response("Serviço temporariamente indisponível.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300" },
  });
}
