# Jornal Online e PDFs — diagnóstico de otimização (módulo 4) — 04/12/2026

Branch `feat/jornal-online-pdf-20261204` (base `a69bfe93`). **Somente diagnóstico.** Não houve alteração de código,
publicação nem escrita. As medições foram leituras públicas em `jornalir.vercel.app`, com o Chrome headless local e o
protocolo DevTools, como um leitor comum.

## 1. Como funciona hoje (verificado no código)

| Etapa | Onde roda | Situação |
|---|---|---|
| Envio de edição nova: SHA-256, nº de páginas, capa WebP (página 1) | **Navegador** (`EdicoesManager`, pdf.js + canvas) | Já otimizado. PDF e capa vão direto ao R2 por URL assinada, sem passar pela Vercel. |
| Vincular PDF já existente no acervo | Vercel: baixa o PDF do R2 e renderiza a capa (`editionCoverRenderer`, pdf.js + @napi-rs/canvas + sharp) | Uso raro, porque o navegador não tem o arquivo. Aceitável. |
| Separação automática de matérias | Vercel, worker durável e cron (`editionMateriasWorker`) | Baixa o PDF do R2 **uma vez por edição**. Nunca reextrai se já existe lote (`pdf_import_batches`). Converte em blocos de 10. Sem repetição. |
| Captura visual de matérias no IR Controle | **Navegador** (pdf.js), com o PDF pelo proxy autenticado `/api/sistema/jornal-online/editions/[id]/pdf` | Suporta Range. Só a equipe usa. |
| Imagens dos PDFs | Não são extraídas: `countPageImages` só **conta** | Não há processamento duplicado de imagem nessa etapa. As fotos das matérias capturadas são enviadas pelo editor e já passam pela conversão no navegador (módulo 3). |
| Leitura no portal | **Navegador** (pdf.js). Flipbook no desktop renderiza ±2 páginas. Leitor móvel. | PDF e capa pelo proxy público `/api/jornal-online/editions/[id]/{pdf,cover}`. |
| Lista de edições | `/api/jornal-online/editions` (função + Supabase) | Ver item 2.1. |

Conclusão para as matérias capturadas dos PDFs: **não alterar a estrutura de captura**. Não há compressão sucessiva nem
reprocessamento. A única ação útil já está feita no módulo 3: as fotos anexadas às matérias saem em WebP do navegador,
numa só compressão. O PDF original da edição é preservado intacto.

## 2. Desperdícios comprovados (medição real)

### 2.1 Lista completa de edições a cada visita, sem cache

- A página do acervo **e cada página de leitura** chamam `/api/jornal-online/editions` com `cache: "no-store"`.
- A resposta tem `Cache-Control: no-store`. A rota consulta o Supabase e devolve as **498 edições**: 221 KB brutos, 24 KB
  com brotli.
- Medido: 3 de 3 respostas `X-Vercel-Cache: MISS`, entre 0,75 e 1,22 s cada.
- A página de leitura baixa a lista inteira só para achar **uma** edição.
- O módulo 1 (cache do portal) ainda não trata esta rota.

### 2.2 PDF inteiro baixado mesmo que o leitor veja só a capa

- O leitor usa pdf.js com `disableAutoFetch: false` e `disableStream: false`, ou seja, baixa o arquivo completo.
- Medido em duas edições: **5,58 MB** e **6,16 MB** por visita, iguais no desktop e no celular, independentemente das
  páginas lidas.

### 2.3 Cache da borda de só 1 hora

- O GET completo do PDF e a capa **são** cacheados na borda da Vercel. Medido:
  - `HIT` com Age de 126 s, 0,3 s;
  - capa `HIT` em 0,12 s.
- Porém:
  - o `max-age=3600, must-revalidate` faz a primeira visita de cada hora reenviar o PDF inteiro pela função. Medido:
    `MISS` numa edição fria;
  - HEAD e Range (206) **nunca** são cacheados. Cada um passa pela função, consulta o Supabase e lê o R2 (cerca de 1 s
    medido).

### 2.4 Pré-carregamento do Next.js na rota do PDF

- `?_rsc=…` gera `MISS` e aciona a função do PDF a cada visita à página de leitura.
- **Já corrigido no módulo 1**, ainda não publicado: os links "Abrir PDF" e "Baixar PDF" passaram a `PortalLink`, sem
  prefetch.

### 2.5 Consultas do navegador ao Supabase em toda página

- 2 consultas a cada página: `public_editorial_sections` e `site_offer_settings`, mais 2 preflights CORS.
- É assunto do cabeçalho geral do portal, fora do Jornal Online. Fica registrado para o módulo 1 ou um módulo próprio.

## 3. Propostas (não implementadas; cada uma precisa de aprovação)

| # | Mudança | Ganho (estimativa, salvo indicação) | Risco e decisão |
|---|---|---|---|
| P1 | Lista de edições com `public, s-maxage=60, stale-while-revalidate=300`. A página de leitura busca só a edição pedida (`?id=`) | A maior parte das visitas vira HIT; menos consultas ao Supabase; 24 KB a menos por leitura | Edição nova aparece em até cerca de 1 min, que é aceitável para publicação semanal. Integrar à invalidação do módulo 1 se ela já cobrir edições. |
| P2 | PDF e capa liberados com `s-maxage` maior (1 dia) + `stale-while-revalidate`, e URL versionada pelo SHA-256 do PDF (`?v=`) | Elimina o reenvio horário do PDF pela função | Substituir o PDF muda a URL, então não serve versão antiga. **Retirada** de edição: o endereço direto pode continuar servido até o prazo, sem purge sem a API da Vercel. Decisão do proprietário. |
| P3 | Resposta 304 para `If-None-Match` (ETag do R2) | Revalidação sem reenviar o arquivo | Baixo. Depende de a borda revalidar condicionalmente; medir antes e depois. |
| P4 | Leitura sob demanda: `disableAutoFetch: true`, por exemplo só no celular | Ler 2 ou 3 páginas deixaria de baixar cerca de 6 MB | Os pedidos Range não são cacheados pela Vercel: mais invocações e cerca de 1 s por bloco. Só vale com P5 ou com Range direto do R2. **Não recomendado agora.** |
| P5 | pdf.js lendo direto do R2 (Range + cache da Cloudflare) | Tira a Vercel do caminho do PDF | Exige CORS no bucket (hoje o preflight retorna 403) ou o domínio próprio. Fica para a entrada definitiva, junto com `midias.informativoregional.net`. |
| P6 | Flipbook desenhar no canvas, sem gerar JPEG 0,9 por página | Menos CPU no aparelho | Baixo. Ganho pequeno, então só se mexermos no leitor por outro motivo. |

Recomendação de ordem: **P1** e **P3**, porque são simples, seguras e medíveis. Depois P2, se o proprietário aceitar o
prazo de retirada. P4 e P5 só na entrada definitiva.

## 4. Preservação

- Nenhum PDF histórico é movido, regravado ou apagado.
- A publicação (envio, vínculo do acervo, liberação por `available_at`) não muda.
- O proxy continua resolvendo a chave do R2 no servidor, sem nunca expô-la na URL.

## 5. P1 e P3 implementados (04/12/2026, autorizado; SOMENTE LOCAL, sem publicação)

### 5.1 O que mudou

- **P1, lista em cache reaproveitando o módulo 1.** `apps/site/src/lib/public/cachedEditions.ts` lê do Supabase as
  edições ativas com PDF, sem filtro de horário. Usa `unstable_cache` com a tag `pub:editions` (a mesma que o aviso
  `edition` do sistema já invalida via `/api/revalidar`) e TTL de 300 s como rede de segurança. O filtro
  `available_at <= agora` é aplicado **a cada requisição** sobre as linhas em cache, de modo que uma edição agendada
  aparece na hora certa mesmo com o cache aquecido.
  - `/api/jornal-online/editions` monta a lista a partir do cache; com `?id=` devolve **só** aquela edição, ou 404.
  - A página `/jornal-online/[id]` pede `?id=` e só usa o caminho antigo se não for UUID ou se o novo falhar.
    Deixou de chamar a lista inteira e o `/drive`.
  - O `/drive` (leitura do Google Drive legado) ficou em cache de 1 h com a mesma tag.
  - O proxy de PDF e capa resolve a chave do R2 pelas linhas em cache, com consulta direta ao banco como plano B.
- **P3, requisições condicionais.** O proxy repassa `ETag` e `Last-Modified` do R2. Com `If-None-Match` ou
  `If-Modified-Since`, faz só um `HEAD` no R2 e responde **304** se nada mudou, sem baixar nem reenviar o arquivo.
  `Range` (206) e `HEAD` continuam funcionando como antes, e o PDF.js segue lendo pelo mesmo endereço. Nenhuma camada
  intermediária foi criada. Os arquivos originais não são tocados.
- **Não alterado:** DNS, CORS, bucket, leitura direta do R2 (fica para o domínio oficial) e `Cache-Control` dos
  arquivos (P2 continua dependendo de decisão).

### 5.2 Atualização após incluir, alterar ou retirar edição

As 6 gravações de `edicoes/actions.ts` no sistema já disparam `notifyPortalAfterResponse("edition")`, que invalida
`pub:editions`. Medido: com a edição retirada e antes do aviso, ela ainda aparecia (cache). Depois do aviso (200), saiu
da lista, `?id=` passou a dar 404 e o PDF também 404. Se o aviso falhar, o atraso máximo é o TTL de 300 s.

### 5.3 Medições antes e depois

**Ambiente:** reais, porém **locais**. `next start` com build de produção, PostgREST e R2 **simulados**, 498 edições e um
PDF de 6.158.191 bytes. A latência não representa a produção; o que vale aqui são as contagens e os bytes. Script:
`apps/site/test/cache/measure-jornal-online.mjs`.

| Cenário | Antes | Depois |
|---|---|---|
| Lista ×10 | 10 consultas | 0 consultas (cache) |
| Leitura de uma edição ×10 | 10 consultas, 222,3 KB por resposta (lista inteira; `?id` era ignorado) | 0 consultas, 0,5 KB |
| PDF, 10 blocos Range de 256 KB | 10 consultas, 10 GET (2,5 MB) | 0 consultas, 10 GET (2,5 MB) |
| PDF, 10 HEAD | 10 consultas | 0 consultas |
| PDF, 5 revalidações com arquivo inalterado | 5 consultas, 5 GET, 29,36 MB reenviados, status 200 | 0 consultas, 5 HEAD, 0 MB, status 304 |
| Página de leitura no Chrome (1ª visita) | 5 chamadas `/api` (lista, `/drive`, PDF…), 6.240,6 KB, 2 consultas | 4 chamadas (`?id=`, sem `/drive`), 6.016,4 KB, 0 consultas |

O PDF continua sendo baixado inteiro na primeira leitura (5,9 MB). Só P4/P5 mudam isso, e ambos dependem do domínio
oficial.

### 5.4 Testes

`apps/site`: 54/54 (`node --test`, incluindo `test/jornal-online-p1-p3.test.ts`) e `tsc` sem erros.

### 5.5 Riscos

- Uma falha no aviso `edition` deixa a lista desatualizada por até 5 min.
- Uma edição retirada com o PDF já no cache da borda (`max-age=3600`) pode continuar acessível pelo endereço direto
  até 1 h. Esse comportamento já existia e não piorou.
