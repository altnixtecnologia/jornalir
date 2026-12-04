/** @type {import('next').NextConfig} */
const isVercel = process.env.VERCEL === "1";

const nextConfig = {
  // Módulo 1: limita o "stale-while-revalidate" do HTML em cache (padrão do Next: 1 ano) a 1 hora — página pouco
  // visitada nunca mostra conteúdo muito antigo; a invalidação por evento continua imediata.
  expireTime: 3600,
  // Ajuste após a revisão: a cópia de uma página JÁ ABERTA na sessão (Router Cache do Next) é reaproveitada por no
  // máximo 30 s (mínimo permitido pelo Next; o padrão para páginas ISR é 300 s). F5 e acesso direto sempre buscam a
  // versão atual; voltar/avançar pelo histórico restaura a página como foi vista (comportamento padrão do navegador).
  experimental: { staleTimes: { dynamic: 0, static: 30 } },
  // Keep local dev cache custom dir, but use default production output on Vercel.
  distDir: isVercel ? ".next" : ".next-devcache",
  transpilePackages: ["@ir/ui", "@ir/types", "@ir/mocks", "@ir/config"],
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      canvas: false
    };
    return config;
  },
  // Módulo 1 (cache inteligente, 03/12/2026): arquivos de /public não têm hash no nome, então NÃO são imutáveis —
  // validade de 1 dia no navegador e reaproveitamento por 7 dias enquanto revalida. /_next/static (hash) já sai
  // imutável pelo próprio Next. O Service Worker nunca fica em cache (atualização segura). HTML, dados e APIs
  // seguem a política de cada rota (ISR/no-store); nada aqui se aplica a conteúdo editorial.
  async headers() {
    const staticFile = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
    return [
      { source: "/brand/:path*", headers: staticFile },
      { source: "/icons/:path*", headers: staticFile },
      { source: "/uploads/:path*", headers: staticFile },
      { source: "/favicon.ico", headers: staticFile },
      { source: "/offline.html", headers: staticFile },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, max-age=0" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
  // Fase 32 — rotas antigas de categoria (mock) com equivalência real
  // segura de editoria: redirect permanente para `/editoria/[slug]`.
  // Só as que têm um `editorial_sections.slug` correspondente de verdade
  // no banco — nunca um redirect genérico "chutando" a editoria certa.
  async redirects() {
    return [
      { source: "/geral", destination: "/editoria/geral", permanent: true },
      { source: "/esportes", destination: "/editoria/esporte", permanent: true },
      { source: "/policia", destination: "/editoria/policia", permanent: true },
      { source: "/politica", destination: "/editoria/politica", permanent: true }
    ];
  }
};

export default nextConfig;
