# P0 — Fast Origin Transfer da Vercel (08/12/2026)

Estado: investigação e desenvolvimento **somente locais**. Sem push, deploy, DNS, migration remota, exclusão, conta,
contratação ou cobrança. Valores de segredos não foram lidos nem registrados.

## 1. Preservação e linha de base

- Portal publicado: commit `226f322eafc...`, deployment `dpl_9FqS98j4yNQgSCogyg2HFwDVMY7J`.
- Branch oficial: `solicitacoes-financeiro-contratos-irc-20261031`, commit `5964493ac41...`.
- A integração final tinha alterações rastreadas e 64 arquivos novos. Foi preservada sem merge/rebase/reset e copiada
  para a branch/worktree isolada `incident/p0-fast-origin-transfer-20261208`.
- Worktrees, branches e 3 stashes foram apenas inventariados. O repositório Altnix também estava sujo/divergente e não
  recebeu merge automático.
- Consumo informado: limite 10 GB; total 21,27 GB; Jornal IR 20,94 GB; Altnix Informativo 276,67 MB; IR Controle
  52,79 MB; Altnix Platform 2,59 MB.

## 2. O que foi comprovado

1. No commit publicado, toda capa/PDF de edição R2 usa
   `/api/jornal-online/editions/{id}/cover|pdf`. A Function consulta a edição, lê o R2 e retransmite os bytes. Portanto,
   cada byte desses arquivos passa pela origem da Vercel.
2. A API enviava as 498 edições de uma vez. As capas tinham `loading=lazy`, mas a rolagem completa acabava pedindo todas.
3. Os leitores publicados estavam com `disableAutoFetch:false` e `disableStream:false`. A medição de 04/12 registrou
   PDFs de 5,58 MB e 6,16 MB integralmente transferidos ao abrir, independentemente das páginas lidas.
4. Se faltasse capa, a listagem usava `<embed src="PDF#page=1">`; podia baixar PDF só para a miniatura. As 498 edições
   hoje têm capa, portanto o risco existia no código, mas não há prova de que ocorreu neste período.
5. Em 05/12, 17:39:50–17:49:40 UTC, nossa validação real fez cerca de 20 cargas e rolou o acervo completo: 515 capas,
   715 requisições no desktop e 1.259 no celular em 54 s. O teste **contribuiu**, mas sem bytes históricos por rota não
   é possível quantificar sua fração.
6. O Service Worker guarda somente arquivos estáticos, não HTML/RSC/API/PDF/R2. O app Android é WebView do mesmo portal.
   Não foi encontrado timer de mídia, retry manual ou polling do Jornal Online em aba inativa.
7. Supabase: 498 edições liberadas, todas com capa, e 5.044 consultas desde 02/11 na consulta usada pelo proxy. A razão
   20,94 GB/5.044 ≈ 4,15 MB por consulta é somente correlação agregada: períodos/tipos podem não coincidir, e não há
   bytes/arquivo/IP/User-Agent nessa contagem.
8. A API de Observability expõe a métrica FOT, mas a consulta histórica por rota retornou 400 e o plano não forneceu a
   decomposição necessária. Logs do período já não estavam retidos. Não existe causa individual comprovada dos 20,94 GB.

### Histórico auditável dos nossos testes (02–08/12)

- **02/12:** publicação `226f322e` e homologações sociais registradas. Não foi localizado relatório de carga integral do
  acervo nesse dia.
- **03/12:** desenvolvimento social e cache local; não foi localizado ensaio intensivo documentado do Jornal Online.
- **04/12:** leituras reais e públicas de diagnóstico: lista de 498 edições, cache/MISS/HEAD/Range, duas edições de
  5,58/6,16 MB e galeria publicada de 12,6 MB. As medições posteriores P1/P3 foram locais com PostgREST/R2 simulados.
- **05/12:** validação real de 10 min já quantificada acima, incluindo rolagem das 515 capas. É a maior contribuição
  própria comprovada no intervalo, mas seus bytes não foram retidos por rota.
- **06/12:** documentos dizem que testes/builds do portal não foram repetidos; as publicações foram do IR Controle.
- **07–08/12:** não foi encontrado novo ensaio intensivo documentado. Neste P0 não houve acesso de carga à produção.

## 3. Hipóteses ainda não confirmadas

- Robôs/indexadores, abuso do endpoint, leitores repetindo downloads, abas antigas, prefetch/RSC publicado, ranges sem
  cache, aplicativo repetindo navegação e testes de outras sessões. Plausíveis, porém nenhuma foi promovida a causa.
- Galerias e anúncios geram tráfego R2 direto, não FOT. O publicado era dinâmico/no-store e repetia HTML/RSC/JSON, mas
  não há medição que explique 20,94 GB por essas respostas pequenas.
- Feeds já são pausados em aba oculta no código mais novo; não apareceu loop de arquivo pesado no publicado.

## 4. Correção local implementada

### Entrega privada direta

- `workers/edition-delivery/src/index.mjs`: Worker ligado ao R2 privado por binding. A URL é opaca
  `/editions/{uuid}/pdf|cover`; a chave do objeto nunca é aceita na URL.
- Antes de qualquer `head/get`, confirma no Supabase: `active=true`, `available_at<=agora`, provedor R2 e chave. Item
  retirado/agendado/inexistente responde 404 sem bytes.
- GET/HEAD, Range único limitado a 2 MiB, ETag/304, `Accept-Ranges`, CORS exato, métodos fechados e erros `no-store`.
  Conteúdo usa `private, max-age=0, must-revalidate`: pode ficar local, mas revalida autorização e preserva retirada.
- `DELIVERY_ENABLED=false` interrompe só os arquivos. Em produção, `RATE_LIMITER_REQUIRED=true` faz o Worker falhar
  fechado sem o binding; PDF vale duas unidades e capa uma. O limite é aproximado por localidade, portanto é contenção.
- A Cloudflare documenta stream/Range por binding R2 sem credenciais S3 na Function e egress R2 gratuito; permanecem
  cotas/custos de operações e Workers a conferir antes de ativar. Referências:
  https://developers.cloudflare.com/r2/api/workers/workers-api-usage/ ,
  https://developers.cloudflare.com/r2/pricing/ e
  https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/ .

### Portal, PDF e administração

- `EDITION_ASSET_BASE_URL` é obrigatório. Sem ele, a API falha fechada (503) em vez de cair no proxy pesado.
- `EDITION_VERCEL_PROXY_ENABLED=false` é padrão; a rota antiga fica só como contingência deliberada.
- `JORNAL_ONLINE_ENABLED=false` desativa apenas o módulo e mantém home, matérias, galerias e anúncios.
- Acervo: 24 itens/página (máximo 48); busca sobre todas as liberadas; carga adicional explícita; Drive/Calaméo só na
  falha oficial; capa lazy/async; placeholder sem `<embed>`.
- `PortalLink` mantém prefetch desligado. PDF.js usa `disableAutoFetch:true`, `disableStream:true`, Range de 512 KiB;
  celular renderiza só perto da área visível (320 px). Nenhum retry periódico novo.
- A tag existente `pub:editions` continua invalidada pelo evento `edition` para metadados. O Worker não cacheia a
  autorização: a retirada do arquivo é conferida novamente em cada requisição, sem esperar evento ou TTL.
- Upload administrativo já era navegador → PUT assinada → R2. A captura visual agora recebe da rota autenticada apenas
  uma capacidade temporária autenticada/criptografada e o PDF.js lê Range direto do Worker/R2. O proxy Vercel só volta com
  `EDITION_ADMIN_VERCEL_PROXY_ENABLED=true`; falha do Worker não o reativa. A extração automática/OCR integral continua
  manual no servidor porque usa o pipeline Node; permanece risco de CPU/memória, não caminho normal de visualização.

## 5. Medições locais (Supabase/R2 simulados)

Script: `apps/site/test/cache/measure-p0-transfer.mjs`. Executa o handler real do Worker, sem produção. Fixture: 498
edições, capas de 98.304 B, PDF de 6.158.191 B, página de 24. Os números demonstram o **caminho dos bytes**, não estimam
tráfego real ou custo futuro.

| Cenário | Antes: Vercel | Depois: Vercel | Depois: Worker/R2 |
|---|---:|---:|---:|
| Home | 0 no delta de mídia deste P0 | 0 | 0 |
| Matéria | 0 no delta; fotos já eram R2 | 0 | 0 |
| Galeria extensa | 0 no delta; imagens já eram R2 | 0 | conforme interação/lotes |
| Abrir Jornal Online (24 capas) | 2.565.165 B | 9.939 B (JSON) | 2.359.296 B |
| Carga consciente das 498 edições | 49.161.261 B | 208.003 B (JSON) | 48.955.392 B |
| Ler PDF (4 blocos) | 6.158.191 B | 429 B (1 item) | 2.097.152 B |
| Reabrir PDF com ETag | 6.158.191 B | 429 B | 0 B (304) |
| Aba inativa por 10 min | 0 | 0 | 0 |
| Aplicativo/WebView (24 capas) | 2.565.165 B | 9.939 B | 2.359.296 B |

Galeria real já medida em 04/12: matéria com 120 fotos, rolagem publicada 108 imagens/12,6 MB; correção local por lotes,
6 imagens adicionais/0,6 MB no cenário medido. Esses bytes vão ao R2. Home/matéria mantêm cache e imagens R2 do lote
integrado; este P0 não repetiu builds/testes já aprovados.

## 6. Verificações

- Worker: 8/8 — Range, CORS, retirada/futuro/inativo, kill switches, rate limit obrigatório, ETag/304, HEAD, token
  administrativo e prova de 1 GET R2 sem HEAD duplicado.
- Portal: 50/50 (mapping, proxy existente, paginação/invariantes, cache, P1/P3); o typecheck do lote P0 anterior foi limpo.
- IR Controle direcionado: 19/19 (URL temporária + flag/proxy legado). O typecheck amplo ficou bloqueado por erros
  preexistentes de NFS-e/tipos/Next, fora dos arquivos deste P0; não foi declarado verde.
- Sem `next build` repetido, carga, navegador contra produção, escrita Supabase/R2 ou publicação.

## 7. Proteção preventiva

1. Emergência: desligar `DELIVERY_ENABLED`; se necessário `JORNAL_ONLINE_ENABLED=false`. Não derrubar o resto.
2. Manter proxy Vercel desabilitado; Worker com allowlist, rate limit conservador e teto de Range. Alertas em 25/50/75%
   e revisão humana semanal na homologação, não somente depois de 100%.
3. Produção só recebe smoke mínimo autorizado. Acervo integral/PDF repetido/mobile/headless/carga usam localhost e mocks.
4. Usar contadores agregados nativos de Vercel/Cloudflare e amostra curta de logs; nunca registrar token, chave ou URL
   assinada. Sem cron/polling novo para monitorar.
5. URLs estáveis, ETag/304, abort dos effects, uma página por vez, sem Drive paralelo e PDF por Range.

## 8. Recuperação dos quatro projetos

Inventário read-only em 08/12; todos retornaram `live:false`, deployment READY preservado e SSO nos deployments.

| Aplicação | Projeto / ID | Production preservado | Domínios verificados |
|---|---|---|---|
| IR Controle | `jornalir-sistema` / `prj_feFmo15MHIg709l6QFW27LLnJhpU` | `dpl_3B3Lx4fU...` | `controle.altnix.com.br`, `jornalir-sistema-ruby.vercel.app` |
| Portal Jornal IR | `jornalir` / `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV` | `dpl_9FqS98j4...` | `jornalir.vercel.app`, `jornalir-virid.vercel.app` |
| Altnix Platform | `altnix-platform` / `prj_IfED65b4YmvWfdGd5ra6FDRyPdPf` | `dpl_5nEGi3ck...` | `app.altnix.com.br`, `altnix-platform-rho.vercel.app` |
| Altnix Informativo | `altnix-informativo` / `prj_HLZnpRNtpP0ynBMCWS6sCULPDcwR` | `dpl_ApzZ1ACf...` | `painel.altnix.com.br`, `cliente.altnix.com.br`, `altnix-informativo-dusky.vercel.app` |

Dependências preservadas por nome, sem valores: Supabase, R2 de mídia/edições/fiscal, Firebase/FCM/VAPID, Resend, Meta,
WhatsApp, Asaas, Telegram, Bunny Stream, CloudConvert, crons, ponte financeira/cadastro e criptografia/cookies/OTP.

Crons no código: Informativo `/api/internal/billing/reconcile` 03:15 e `/api/internal/media/expire` 03:20; Platform
`/api/internal/media/purge` 03:30. Há jobs Supabase/pg_net documentados; comparar destinos Vault e remover duplicidade
antes de reativar em outro host. Webhooks/retornos: Asaas, Resend, Meta, WhatsApp, Firebase, Supabase Auth e revalidação
portal↔IR Controle.

Plano sem reconstrução/migração do banco:

1. exportar configurações/nomes de env/domínios/rotas e guardar segredos por canal seguro; manter aliases/deployments;
2. escolher host compatível com Next.js Node 24, streaming, Functions/containers, crons e domínios; nenhuma conta agora;
3. ligar os mesmos roots `apps/site`, `apps/sistema`, `dashboard-next`, `platform-next`; manter Supabase/R2;
4. importar env Production→Production; envios/cobranças/fiscal/crons ficam desligados; domínios ainda na Vercel;
5. smoke por URL temporária com mocks/sandbox, depois leitura; webhooks idempotentes uma vez;
6. DNS em etapa separada, com TTL/rollback/TLS e URLs/APKs preservados; ativar integrações uma a uma.

## 9. Riscos restantes

- Sem breakdown por rota/IP/User-Agent, o ator e a causa quantitativa dos 20,94 GB seguem desconhecidos.
- Worker precisa ser configurado/homologado; exige decisão separada, cotas e domínio.
- Cada arquivo consulta autorização Supabase. É seguro para retirada, mas deve ser medido; cache de autorização só com
  invalidação confiável e prazo de retirada aprovado.
- Rate limit do Worker é aproximado; abuso também depende das regras/analytics Cloudflare.
- Extração automática/OCR integral ainda baixa/processa PDF manualmente no IR Controle; a captura visual não.
- Drive/Calaméo continuam como legado/fallback com políticas externas próprias.

Revisão final, custos, sequência de recuperação e dependências do proprietário:
`docs/P0-REVISAO-FINAL-E-RECUPERACAO-20261208.md`.
