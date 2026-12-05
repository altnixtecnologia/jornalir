# Portal público: Módulo 1, cache inteligente e armazenamento local (03/12/2026)

**Situação:** implementado e testado **somente no ambiente local**. Inclui os ajustes pedidos na revisão
preliminar (seção 12). Branch `feat/portal-cache-inteligente-20261203`,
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
| Dispositivo | Navegação (editorias e "Assine") na memória da aba e no `localStorage`, com menos de 1 KB, versão e validade; SW v3 com limites de quantidade, volume e validade; cópia de página já aberta na sessão por no máximo 30 s (`staleTimes.static`); sem prefetch automático de links (`PortalLink`); cache HTTP para imagens | `lib/public/publicNavClient.ts`, `public/sw.js`, `components/site/PortalLink.tsx` |

**Invalidação por evento:** o sistema, ou o banco no caso da publicação programada, chama `POST /api/revalidar` no
portal com um Bearer secreto. O portal aceita uma **lista fechada de eventos** e cada evento corresponde a tags
conhecidas. Nunca aceita caminhos ou tags arbitrários.

## 3. Expiração por recurso

| Recurso | Dispositivo | CDN | Dados no servidor | Invalidação |
| --- | --- | --- | --- | --- |
| `/_next/static/*` (com hash) | SW, cache primeiro | imutável (padrão do Next) | — | nome novo a cada build |
| `/brand`, `/icons`, `/uploads`, favicon, offline | SW: mostra a cópia e confere em segundo plano (stale-while-revalidate); limites de 160 entradas, 25 MB, 2 MB por arquivo e 30 dias | `max-age=86400, swr=604800` (**sem** `immutable`: URL mutável) | — | 1 dia; troca na mesma URL aparece na visita seguinte |
| `/sw.js` | — | `no-cache` | — | sempre conferido |
| Imagens novas no R2 (chave UUID única) | cache HTTP | `max-age=31536000, immutable` | — | URL nova a cada arquivo |
| Home, matéria | página já aberta na sessão: até 30 s; F5/acesso direto: sempre o CDN | `s-maxage=60, swr=3540` (o navegador recebe `max-age=0, must-revalidate` do CDN da Vercel) | 60 s | `article`, `placement`, `media`, `section`, `locality` |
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
| Criar matéria já publicada; editar (inclusive slug) ou programar matéria que estava ou fica no ar; despublicar; arquivar matéria publicada. Rascunho ou programada editados não avisam | `article` |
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

- a publicação programada **altera de fato o registro**: `publish_due_scheduled_articles` faz `UPDATE ... set status =
  'published'`. Não é só uma condição de data;
- **exceção, que só depende de data:** as janelas de início e fim dos destaques (`starts_at`/`ends_at`) usam `now()`
  na view, sem alterar nenhum registro. Para elas vale só a expiração de segurança (60 s);
- escritas pela API (`session_user = 'authenticator'`) **não** avisam, porque o sistema já avisou; com isso, a mesma
  publicação não gera aviso duplicado;
- no máximo **um aviso por transação**: uma execução do pg_cron que publica várias matérias gera um aviso só;
- o pg_net envia somente depois do COMMIT; se a transação for desfeita, nada é enviado;
- a chamada usa `net.http_post`, assíncrona, com URL e segredo lidos do **Vault**;
- sem configuração no Vault, ou com URL sem HTTPS, o gatilho não faz nada;
- falha do pg_net nunca desfaz a publicação.

Ela foi testada em PostgreSQL 18 **descartável** (`tests/security/portal-revalidate-trigger.sql`), com 11 de 11 casos
aprovados, incluindo os de duplicidade. **Sem a migration**, a matéria programada apareceu em 65 s na medição (visitas a
cada 5 s).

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

1. **Prefetch do Next:** resolvido na seção 12, com o prefetch desligado por decisão do proprietário.
2. **Atraso máximo sem aviso** (detalhes na seção 12):
   - 60 s de prazo nas matérias (65 s observados); mais 30 s para uma página já aberta na sessão;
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
   - `jornalir` (portal, `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`): `PORTAL_REVALIDATE_SECRET`. Corrigido em 05/12/2026: a versão anterior citava `altnix-informativo`, que é outro produto (painel do Altnix Informativo) e não deve receber variáveis do Jornal IR;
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

## 12. Ajustes após a revisão preliminar (03/12/2026)

### 12.1 Upstream da branch

O vínculo indevido com `origin/solicitacoes-financeiro-contratos-irc-20261031` foi removido com
`git branch --unset-upstream`. A branch agora não tem upstream. Nenhuma branch remota foi alterada.

### 12.2 Prefetch desligado

- **Novo componente:** `components/site/PortalLink.tsx`. É o mesmo `next/link`, com `prefetch = false` por padrão.
- **Arquivos alterados:** os 27 que usavam `next/link` no portal (cartões, listagens, paginação, "leia também",
  cabeçalho, rodapé, Jornal Online, inclusive o link para o PDF da edição, e páginas institucionais). Só trocou a
  importação; a marcação não mudou. Os arquivos `*.legacy.tsx` não são usados e ficaram como estavam.
- **Conferências:**
  - não há `router.prefetch` nem `<link rel="prefetch">` no portal;
  - o teste impede uma nova importação direta de `next/link`;
  - a navegação continua do lado do cliente, sem recarregar e reaproveitando o JS, o CSS e as fontes já baixados;
  - fontes e CSS do Next não foram alterados.

### 12.3 Camadas de cache e prazos reais

| Camada | Comportamento | Prazo |
| --- | --- | --- |
| Data Cache (`unstable_cache`) | tags + 60 s (editorial) | invalidado na hora pelo evento |
| Full Route Cache / CDN (ISR) | `s-maxage=60`, `stale-while-revalidate=3540` | o evento invalida na hora. Sem evento, a 1ª visita após 60 s recebe a versão anterior e dispara a regeneração. Uma página sem visitas por mais de 1 h é gerada de novo antes de responder |
| Navegador (cache HTTP) | na Vercel recebe `public, max-age=0, must-revalidate`, conferido em sites ISR hospedados na Vercel | sempre consulta o CDN |
| Router Cache (sessão) | `staleTimes.static = 30` (o padrão era 300) | página já aberta reaproveitada por até 30 s na navegação do cliente |
| Histórico (voltar/avançar) | restaura a página como foi vista, comportamento padrão do navegador e do Next | até sair da página ou dar F5 |
| Service worker | nunca guarda HTML, RSC nem APIs | — |
| Menu no dispositivo | `localStorage` | 10 min |

**Diferenças entre os prazos:**

- **Prazo de revalidação:** 60 s.
- **Atraso observado sem aviso:** 65 s para a programada sem gatilho, na home e na página.
- **Permanência durante indisponibilidade:** com o banco fora do ar, a versão anterior continua servida, inclusive
  matéria editada. Ela é atualizada 5 s depois da volta do banco, ou na hora se houver aviso.
- **Uma hora não é a validade normal** no navegador: o `expireTime` só limita quanto tempo o CDN pode servir uma versão
  anterior **a uma única visita** enquanto regenera.

**Metadados, Open Graph e slug:** a invalidação é por tag, então cobre o HTML, os metadados e o `og:title` (testado).
O endereço antigo deixa de mostrar a matéria e a home passa a apontar para o novo.

### 12.4 Service worker

| Item | Situação |
| --- | --- |
| Limites | 160 entradas, 25 MB no total (resposta sem tamanho conta como 256 KB), 2 MB por arquivo e 30 dias pela data da resposta. Não guarda respostas `no-store`/`private` |
| HTML e RSC | nunca guardados; a navegação vai sempre à rede |
| PDFs | não guardados pelo SW; servidos sob demanda pelo proxy (`max-age=3600, must-revalidate`) |
| Rotas privadas e autenticadas | não interceptadas: o SW atende só `/_next/static` e ícones/logo/manifest do próprio domínio, e o sistema administrativo é outro domínio |
| Atualização | uma recarga, só para quem já tinha SW; a trava `reloaded` e o `sw.js` estável impedem ciclos |
| Imagem trocada na mesma URL | ícones e logo usam stale-while-revalidate e atualizam na visita seguinte. Imagens do R2 têm chave única por arquivo (troca = URL nova). Objetos antigos do R2 **não** foram modificados |

### 12.5 Invalidação e migration

- **Sistema:** a matéria só avisa se estava ou fica no ar. Rascunho e programada editados não avisam, e arquivar
  rascunho não avisa.
- **Banco:** o gatilho ignora escritas pela API, porque o sistema já avisa, e manda no máximo um aviso por transação.
  Com isso, a mesma publicação nunca gera dois avisos.
- **Autenticação, validação, tempo limite e permissões:** sem mudança, já conferidos na seção 4. A função SQL continua
  sem `EXECUTE` para `public`, `anon` e `authenticated`.
- **A migration continua NÃO aplicada.**

### 12.6 Medição complementar (prefetch desligado; `medicao-ajustes-final.json`)

Build limpo, com o cache de dados apagado antes. "Frio" é o primeiro visitante depois do build; "aquecido" é um novo
visitante em seguida.

| Passo | Frio | Aquecido |
| --- | --- | --- |
| Home: consultas ao Supabase | 0 | 0 |
| Home: requisições ao portal | 22 (1 documento, 14 estáticos, 1 API, 6 outros) | 22 |
| Home: transferido | ~1,3 MB (JS, CSS, fontes e HTML) | ~1,3 MB (contexto novo, sem cache HTTP) |
| 10 s sem clique (rolagem + mouse sobre cartões) | **0 requisições, 0 consultas** | 0 / 0 |
| Abrir uma matéria pelo cartão | 1 RSC + 7 arquivos; 5 consultas | 1 RSC + 7 arquivos; **0 consultas** |

Antes deste ajuste, com prefetch, o visitante novo na home gerava 15 consultas e pré-carregava as páginas das matérias
visíveis. O tamanho das respostas RSC não foi medido com confiança por este método, que registrou 0 KB; por isso o
volume do RSC não é informado.

**Atualização no navegador** (CDN da Vercel reproduzido no teste):

| Passo | Resultado |
| --- | --- |
| Editada e reaberta em seguida | versão da sessão (até 30 s) |
| Editada e reaberta após 31 s | atualizada |
| F5 | atualizada |
| Despublicada, voltar pelo histórico | mostra a página como foi vista (restauração) |
| Despublicada, F5 / acesso direto / home | não aparece mais |

**Outros testes:**

- slug: o endereço antigo some; o novo traz título e `og:title` atualizados;
- programada sem gatilho: 65 s;
- falha do banco na regeneração: mantém a versão anterior (200) e atualiza 5 s depois da volta; com aviso, na hora;
- falha de comunicação sistema → portal equivale a "sem aviso": prazo de 60 s, e o envio nunca lança erro (teste
  unitário).

**Risco condicional (fora da Vercel):** no teste "servidor próprio", sem o CDN da Vercel, o Chrome aplicou o
`stale-while-revalidate` no próprio cache. A home e a matéria reaberta mostraram a versão anterior mesmo após o aviso.
Se o portal sair da Vercel, é preciso rever os cabeçalhos do HTML (por exemplo, um proxy que reescreva para `max-age=0`).

### 12.7 Testes desta etapa (somente os afetados)

- portal: `public-cache-module1` mais o cabeçalho, 15 de 15;
- sistema: `portal-revalidation`, 6 de 6;
- SQL: 11 de 11;
- `tsc` limpo nos dois apps;
- as suítes completas não foram executadas de novo.

### 12.8 Problema preexistente registrado

`apps/sistema/test/usuarios-modal-cadastro-compacto.test.ts` lê `apps/sistema/src/features/usuarios/UsersManager.tsx`
por um caminho relativo ao diretório de execução. Rodando de dentro de `apps/sistema`, procura
`apps/sistema/apps/sistema/...` e falha. A correção é usar `new URL(..., import.meta.url)`. **Não foi corrigido aqui**
porque não tem relação com o módulo.

## 13. Finalização (04/12/2026): pontos que ainda estavam em aberto

Não repeti os testes das seções 7 e 12. Investiguei só o que ainda não estava comprovado.

1. **Cobertura das gravações.** Todas as gravações do sistema que mudam o portal avisam o portal:
   - matéria: publicar, editar quando já está publicada (inclusive fotos e capa, gravadas junto em `updateArticle`),
     despublicar e arquivar;
   - destaques, mídias, editorias, localidades, patrocinadores, "Assine" e edições.

   Os caminhos sem aviso não afetam o portal:
   - o cron `edition-materias` e a conversão do PDF criam **rascunho** (`convertToDraft`);
   - as ações de contrato usam "placement" no sentido de posição da assinatura;
   - as ações de redes sociais não mudam o conteúdo público.

   O importador do legado passou a enviar **um** aviso consolidado por execução (`b194f460`).
2. **Destaques e listagens.** Os eventos `placement`, `article` e `media` renovam a mesma tag (`pub:articles`), que
   cobre home, listagens, destaques e a página da matéria. A view `public_article_placements` já filtra
   `status = 'published'`: uma matéria despublicada sai do destaque junto com o aviso dela. As janelas de destaque que
   vencem sozinhas dependem da expiração de 60 s (já documentado).
3. **Programadas.** Coberta pela migration `20261207100000` (não aplicada) ou, sem ela, pelos 60 s. Medido na seção 12.
4. **CDN, navegador, service worker, banco fora do ar e comunicação sistema→portal.** Já medidos na seção 12; nada novo.
5. **Novo: imagens sem `Cache-Control`.** As fotos importadas do legado são servidas pelo `r2.dev` sem esse cabeçalho e
   geram uma consulta ao R2 por imagem a cada visita. Tratado no Módulo 2 (`docs/PORTAL-MODULO2-IMAGENS-PUBLICIDADE.md`):
   corrigido nas próximas importações; o acervo depende de um domínio próprio no bucket (decisão pendente).

**Conclusão:** o Módulo 1 não tem pendência de código. Para publicar, falta só a decisão do proprietário:
- aplicar a migration `20261207100000` no Supabase;
- configurar `PORTAL_REVALIDATE_URL` e `PORTAL_REVALIDATE_SECRET` no sistema, no portal e no ambiente do importador;
- fazer o deploy do portal antes do sistema (seção 10).
