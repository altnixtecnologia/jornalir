import type { MetadataRoute } from "next";
import { siteBaseUrl } from "../lib/public/portalFeeds";

/** Arquivo estático gerado no build: não executa função a cada visita de robô. */
export default function robots(): MetadataRoute.Robots {
  const base = siteBaseUrl();
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/busca", "/notificacoes", "/instalar"] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
