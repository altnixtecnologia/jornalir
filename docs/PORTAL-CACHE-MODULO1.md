# Portal público: Módulo 1, cache inteligente e armazenamento local (03/12/2026)

**Situação:** implementado e testado **somente no ambiente local**. Branch `feat/portal-cache-inteligente-20261203`,
criada a partir de `a69bfe93`. Nada foi enviado ao GitHub, publicado na Vercel nem aplicado no Supabase. A migration
está preparada, mas **não foi aplicada**. Este documento aguarda a auditoria independente antes de qualquer implantação.

## 1. Diagnóstico inicial (medido antes da alteração)

Medição real com o código de `a69bfe93`: `next build` mais `next start` contra um PostgREST simulado que conta as
consultas. Os números abaixo contam consultas, **não** custo em reais.

- **Todas as páginas públicas eram dinâmicas.** A home tinha `force-dynamic`; matéria, listagem e editoria não tinham
  cache. A resposta saía com `private, no-cache, no-store`, então nem o CDN da Vercel guardava nada. Cada acesso refazia
  todas as consultas:
  - home: 16 consultas por acesso;
  - matéria: 8 consultas por acesso.
- **O cabeçalho consultava o Supabase direto do navegador.** Ele buscava `public_editorial_sections` e
  `site_offer_settings` em toda montagem e a cada foco ou mudança de visibilidade da aba. Medições:
  - aba parada por 45 s: 12 consultas;
  - foco/visibilidade: 4 consultas;
  - clique em link interno: 10 chamadas do navegador ao Supabase.
- **Service worker v2:** guardava os arquivos estáticos sem limite de quantidade. A navegação já usava a rede primeiro,
  o que estava correto.
- **R2:** os objetos novos eram gravados sem `Cache-Control`.
- **Publicação programada:** é feita pelo pg_cron no banco (`publish_due_scheduled_articles`). O sistema não participa
  e, portanto, não consegue avisar o portal.
- **Achados fora do escopo:**
  - o navegador pede `/api/public/notifications` em todo carregamento, mas essa rota não existe no portal (provável
    404);
  - não há sitemap em `apps/site`.

## 2. Arquitetura (três níveis)

| Nível | Mecanismo | Arquivos |
| --- | --- | --- |
| Dados no servidor | `unstable_cache` (Data Cache da Vercel) com **tags** e expiração de segurança; `cache()` do React evita leituras repetidas na mesma renderização | `lib/public/cachedPublicContent.ts`, `lib/public/publicCachePolicy.ts` |
| CDN | ISR: `revalidate = 60` nas páginas; a matéria usa `generateStaticParams() → []` com `dynamicParams` (ISR sob demanda); `expireTime: 3600` limita o HTML desatualizado a 1 h; `/api/public/navegacao` sai com `s-maxage=300` | páginas em `app/(public)`, `next.config.mjs` |
| Dispositivo | Navegação (editorias e "Assine") na memória da aba e no `localStorage`, com menos de 1 KB, versão e validade; SW v3 com limite de entradas; cache HTTP para imagens | `lib/public/publicNavClient.ts`, `public/sw.js` |

**Invalidação por evento:** o sistema, ou o banco no caso da publicação programada, chama `POST /api/revalidar` no
portal com um Bearer secreto. O portal aceita uma **lista fechada de eventos** e cada evento corresponde a tags
conhecidas. Nunca aceita caminhos ou tags arbitrários.

## 3. Expiração por recurso

| Recurso | Dispositivo | CDN | Dados no servidor | Invalidação |
| --- | --- | --- | --- | --- |
| `/_next/static/*` (com hash) | SW, cache primeiro | imutável (padrão do Next) | — | nome novo a cada build |
| `/brand`, `/icons`, `/uploads`, favicon, offline | SW, até 160 entradas | `max-age=86400, swr=604800` (**sem** `immutable`: URL mutável) | — | 1 dia |
| `/sw.js` | — | `no-cache` | — | sempre conferido |
| Imagens novas no R2 (chave UUID única) | cache HTTP | `max-age=31536000, immutable` | — | URL nova a cada arquivo |
| Home, matéria | — | `s-maxage=60, swr=3540` | 60 s | `article`, `placement`, `media`, `section`, `locality` |
| Listagem, editoria (paginadas) | — | dinâmicas (usam `searchParams`) | 60 s | idem |
| Editorias, localidades | navegação no `localStorage`, 10 min | navegação `s-maxage=300` | 1 h | `section`, `locality` |
| Patrocínios | — | junto com a página | 5 min | `ads` |
| "Assine" (chave de oferta) | navegação, 10 min | `s-maxage=300` | 5 min | `offer` |
| Jornal Online | — | (sem mudança) | — | `edition` → `revalidatePath("/jornal-online")` |
| PDFs das edições | sem cache prévio; sob demanda | (sem mudança) | — | — |
| Rotas autenticadas, APIs privadas, `/api/revalidar` | o SW não intercepta | `no-store` | — | — |

## 4. Fluxo de invalidação do sistema para o portal

1. A ação do sistema grava os dados e chama `notifyPortalAfterResponse(evento)`. O aviso é enviado com `after()` do
   Next, **depois** da resposta ao usuário. A ação não espera nem falha por causa do portal.
2. `sendPortalRevalidation`:
   - envia `POST {PORTAL_REVALIDATE_URL}` com `Authorization: Bearer {PORTAL_REVALIDATE_SECRET}` e
     `{"events":[...]}`;
   - tempo limite de 3 s;
   - **nunca lança erro** e registra só os nomes dos eventos.
3. O portal executa as verificações nesta ordem:

   | Verificação | Resposta |
   | --- | --- |
   | Segredo configurado com menos de 32 caracteres | 503 |
   | Bearer diferente do segredo (comparação em tempo constante) | 401 |
   | Corpo acima de 2 KB | 413 |
   | JSON inválido | 400 |
   | Eventos fora da lista ou mais de 10 eventos | 400 |
   | Pedido válido | executa `revalidateTag` e responde 200, sempre com `no-store` |

4. Se o aviso falhar, nada é desfeito. A matéria aparece pela expiração de segurança (60 s).

| Ação no sistema | Evento |
| --- | --- |
| Criar matéria já publicada; editar (inclusive slug); despublicar; arquivar | `article` |
| Destaques da home | `placement` |
| Editar mídia | `media` |
| Editorias / localidades | `section` / `locality` (renovam também as matérias) |
| Patrocinadores / valores do Assine | `ads` / `offer` |
| Edições (criar, editar, ativar, enviar PDF, agendar disponibilidade) | `edition` |

**Mudança de slug, remoção e efeito em várias listagens:** a invalidação é por tag, não por caminho. Por isso um evento
`article` renova de uma vez a home, todas as listagens e as páginas das matérias, inclusive o slug antigo, que passa a
dar "não encontrada".

## 5. Publicação programada

As views `public_*` filtram `status = 'published'`. Uma matéria programada **não existe** para o portal até o pg_cron
publicá-la, então o cache não tem como antecipá-la. Isso foi testado: ela não aparece antes da hora.

A migration preparada `20261207100000_portal_revalidate_on_article_status.sql` cria um gatilho `AFTER UPDATE OF
status` para quando a matéria **entra ou sai do ar**:

- a chamada usa `net.http_post`, assíncrona, com URL e segredo lidos do **Vault**;
- sem configuração no Vault, ou com URL sem HTTPS, o gatilho não faz nada;
- falha do pg_net nunca desfaz a publicação.

Ela foi testada em PostgreSQL 18 **descartável** (`tests/security/portal-revalidate-trigger.sql`), com 9 de 9 casos
aprovados. **Sem a migration**, a matéria programada aparece em até 60 s depois da publicação pelo pg_cron.

## 6. Armazenamento local

- **`localStorage`:** guarda somente a navegação, menos de 1 KB, sob a chave `ir:public-nav`:
  - versionada (`v: 1`): uma versão desconhecida é descartada;
  - validade de 10 min e descarte depois de 7 dias;
  - no máximo uma verificação por minuto;
  - sem armazenamento disponível (modo privado ou cota cheia), funciona só com a memória;
  - se a rede falhar, mantém a cópia anterior.
- **SW v3:**
  - `activate` apaga os caches das versões anteriores;
  - o cache estático tem no máximo 160 entradas: as mais antigas são removidas, exceto `offline.html`;
  - guarda só respostas `200` do próprio site (`type === "basic"`);
  - nunca guarda HTML, RSC nem APIs.
  - Visitantes que já têm o site recebem a atualização pelo fluxo existente (`controllerchange`), com **uma**
    recarga.
- **Sem pré-carregamento em massa:** nenhuma matéria, imagem ou PDF é baixada antecipadamente pelo código novo. Veja o
  risco do prefetch do Next na seção 9.

## 7. Comparação antes e depois

Medição real em ambiente simulado. Arquivos: `medicao-antes.json` e `medicao-depois-final.json` (scratchpad da
sessão). Os números contam **consultas ao Supabase** e não são projeção de economia financeira.

| Passo | Antes | Depois |
| --- | --- | --- |
| Servidor: home, 1º acesso | 16 | 0 (gerada no build; a regeneração custa as consultas da home no máximo a cada 60 s, se houver visitas, ou após um evento) |
| Servidor: home, 2º e 3º acessos | 32 | 0 |
| Servidor: matéria, 1º acesso | 8 | 5 (passa a ficar em cache) |
| Servidor: matéria, 2º e 3º acessos | 16 | 0 |
| Servidor: outra matéria | 8 | 3 |
| Servidor: listagem `/noticias` ×2 | 10 | 4 |
| Servidor: editoria ×2 | 10 | 4 |
| Navegador: home, visitante novo | 22 (6 chamadas do navegador ao Supabase) | 15 (0 chamadas ao Supabase; vêm do prefetch do Next que gera páginas de matérias ainda fora do cache) |
| Navegador: matéria na mesma visita | 10 | 9 (idem) |
| Navegador: volta à home | 18 | 0 |
| Navegador: clique em link interno | 18 | 0 |
| Navegador: aba parada por 45 s | 12 | 0 |
| Navegador: foco/visibilidade | 4 | 0 |

O navegador passou a pedir só `/api/public/navegacao` (CDN) e o pré-existente `/api/public/notifications`.

Uma medição anterior do "depois" deu números menores na matéria (3, 0 e 0). Ela aproveitou cache de dados deixado por um
build anterior; a tabela acima usa a execução com o cache de dados vazio.

## 8. Testes e resultados reais

**Freshness suite** (servidor de produção local mais navegador headless), 18 de 18 aprovados:

- edição em cache antes do aviso e visível depois dele;
- publicação aparece na home e na própria página;
- troca de imagem aparece;
- despublicação: a matéria some da página e da home;
- editoria renomeada aparece no menu;
- recusas: segredo errado (401), sem segredo (401), evento desconhecido (400), GET (405);
- sem aviso: o conteúdo anterior continua e é atualizado após os 65 s de expiração de segurança;
- programada não aparece antes da hora e aparece após publicar;
- falha do banco (500) não fica em cache.

**Testes unitários:**

- portal: `test/public-cache-module1.test.ts`, 10 de 10;
- sistema: `test/portal-revalidation.test.ts`, 4 de 4.

**Suítes completas:**

- portal: 70 de 70;
- sistema: 1.200 aprovados e 1 falha preexistente sem relação com o módulo (`usuarios-modal-cadastro-compacto` monta o
  caminho `apps/sistema/apps/sistema/...`, presumindo execução a partir da raiz).
- Ambas rodaram com `NODE_OPTIONS=--conditions=react-server`.

**Outros:**

- SQL: 9 de 9 em banco descartável;
- `tsc --noEmit` sem erros nos dois apps.

## 9. Riscos e pendências

1. **Prefetch do Next.** Com ISR, os links de matérias visíveis na tela passam a ser pré-carregados (payload RSC
   completo):
   - vantagem: o clique fica instantâneo e sem consultas;
   - custo: mais transferência na primeira visita e geração das páginas ainda fora do cache.
   - Decisão do proprietário: manter, ou usar `prefetch={false}` nos cartões em um módulo futuro.
2. **Atraso máximo sem aviso:**
   - 60 s nas matérias;
   - 5 min em patrocínios e Assine;
   - até 10 min no menu de quem já tem a cópia no dispositivo.
3. **Uma recarga** para quem já tem o SW v2.
4. **Rodapé:** se a leitura das editorias falhar, um rodapé sem editorias pode ficar em cache por até 60 s. É a mesma
   degradação de antes.
5. **Objetos antigos no R2** não têm cabeçalho de cache. Recomendação: uma regra de cache no Cloudflare. É uma alteração
   de configuração e não foi feita.
6. **Para os próximos módulos (registrado, não alterado):**
   - notificações: o polling e o `/api/public/notifications` inexistente;
   - busca: consulta direta ao Supabase no navegador;
   - Jornal Online: leituras com `no-store` no navegador;
   - `AssineConfigurator`: consultas pelo navegador;
   - geolocalização e patrocínios: sem mudança de comportamento.

## 10. Configuração para a implantação futura (não executada)

1. Gerar um segredo aleatório de 48 ou mais caracteres.
2. Configurar as variáveis de ambiente:
   - `altnix-informativo` (portal): `PORTAL_REVALIDATE_SECRET`;
   - `jornalir-sistema`: `PORTAL_REVALIDATE_SECRET` e `PORTAL_REVALIDATE_URL=https://<domínio do portal>/api/revalidar`.
3. Opcional, para a publicação programada:
   - criar no Vault `portal_revalidate_url` e `portal_revalidate_secret`;
   - aplicar a migration `20261207100000`.
4. Ordem sugerida:
   1. variáveis do portal;
   2. deploy do portal;
   3. variáveis e deploy do sistema;
   4. Vault e migration.

   O sistema sem as variáveis simplesmente não avisa, e o portal continua correto pela expiração de 60 s.
5. Opcional: regra de cache no Cloudflare para os objetos antigos do R2.

## 11. Rollback

| Parte | Como desfazer |
| --- | --- |
| Portal e sistema | Promover os deployments anteriores na Vercel. As variáveis de ambiente podem ficar, porque o código antigo as ignora. |
| SW v3 | Um deploy anterior volta ao v2, também com uma recarga. O SW v3 não guarda dados privados. |
| Gatilho | `drop trigger articles_notify_portal_visibility on public.articles; drop function public.notify_portal_article_visibility();` |
| R2 | O `Cache-Control` vale só para os objetos novos, que têm chave única. Não há o que desfazer. |
