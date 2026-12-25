# Portal — economia de consumo e SEO (25/12/2026) — SOMENTE LOCAL

Branch `feat/portal-economia-20261225`. Nada aplicado em produção, nada publicado.

## O que muda
1. **Logos/ícones em WebP** (`public/brand/*.webp`): logo-escrita 807 KB → 47 KB, logo-ir 132 KB → 30 KB, ícones sociais ~25 KB → ~3 KB. PNGs originais mantidos (manifest/ícones do app seguem em PNG).
2. **Sitemap e RSS montados no banco** (migration `20261225100000_portal_feeds_no_banco.sql`, rollback em `supabase/rollback/`): funções `portal_sitemap_*_xml` e `portal_rss_xml`, SECURITY INVOKER sobre as views públicas. A Vercel só repassa o texto, com cache de servidor (tags `pub:articles`/`pub:sections`) e CDN (sitemap 1 h, RSS 5 min). Matérias em partes de 5.000 URLs (limite de 4,5 MB de resposta da Vercel); partes antigas ficam estáveis.
3. Rotas: `/sitemap.xml`, `/sitemaps/paginas.xml`, `/sitemaps/noticias-N.xml`, `/feed.xml`, `/robots.txt` (estático). Erro do banco → 503 `no-store`, nunca cacheado.
4. **JSON-LD NewsArticle** em cada matéria (`<` escapado).
5. Base de URL: `NEXT_PUBLIC_SITE_URL` (padrão `https://jornalir.vercel.app`). Na troca de domínio (sem data), basta definir essa variável.

## Validação local
Postgres 17 descartável com 12.001 matérias fictícias: XML bem formado (.NET XmlDocument), 5.000 URLs/parte, slug inválido excluído, escape e datas RFC-822 corretos. Testes do portal: 5 novos passando; 4 falhas já existiam na base (edition-asset-proxy, catálogo de edições, P0 acervo). `tsc --noEmit` limpo.

## Para publicar (exige autorização)
Migration ANTES do deploy → deploy prebuilt via container → smoke (`/sitemap.xml`, `/feed.xml`, `/robots.txt`) → promote. Informar o sitemap no Search Console.

## Não feito (próximos passos)
Carga preguiçosa das imagens de cards (hoje CSS background; exige cuidado visual), paginação de edições no banco, e imagens de capa dos cards via R2 em domínio próprio (o endpoint `r2.dev` não tem CDN nem cache).
