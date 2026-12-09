# P0 — revisão final e preparação para recuperação (08/12/2026)

Estado: somente código, testes e documentação locais. A correção P0 anterior foi reaproveitada; a auditoria histórica
não foi repetida. Sem push, deploy, migration, DNS, criação de conta, contratação ou teste intensivo em produção.

## 1. Resultado objetivo desta revisão

- GET/Range comum do Worker passou de **HEAD + GET** para **um GET R2**. HEAD permanece somente para `HEAD`, `304` e
  Range inválido. Isso reduz pela metade as operações Class B no caminho normal.
- A captura visual administrativa deixou de transportar PDF pela Function. A rota autenticada entrega uma capacidade
  temporária autenticada e criptografada; a chave do objeto não aparece na URL. PDF.js usa Range de 512 KiB diretamente
  no Worker/R2 e faz processamento visual no computador/celular.
- Falha/ausência do Worker não reativa proxy pesado. Portal e IR Controle exigem flags explícitas diferentes para
  habilitar seus proxies Vercel legados.
- O Worker tem chaves independentes: `DELIVERY_ENABLED` (público) e `ADMIN_DELIVERY_ENABLED` (captura). Em produção,
  `RATE_LIMITER_REQUIRED=true` impede operar sem a proteção configurada.
- A autorização pública continua consultada no Supabase antes de cada requisição de arquivo. Retirada (`active=false`),
  agendamento futuro ou remoção da chave impedem **novas** leituras imediatamente, inclusive por URL já conhecida.
  Bytes já entregues e mantidos no dispositivo não podem ser apagados retroativamente.

## 2. Modelo de custo operacional

Modelo local conservador, não tráfego real: uma sessão abre 24 capas e lê quatro blocos PDF de 512 KiB. Portanto são
28 invocações Worker, 28 consultas REST de autorização e 28 leituras R2. Mês de 30 dias. Script reproduzível:
`workers/edition-delivery/test/estimate-operational-costs.mjs`.

| Acessos/dia | Worker/dia | Consultas Supabase/dia | R2 Class B/mês | Dados R2/mês | Metadados Vercel/mês | Egress Supabase estimado/mês* |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 2.800 | 2.800 | 84.000 | 12,451 GiB | 0,029 GiB | 0,020–0,080 GiB |
| 1.000 | 28.000 | 28.000 | 840.000 | 124,512 GiB | 0,290 GiB | 0,200–0,801 GiB |
| 10.000 | 280.000 | 280.000 | 8.400.000 | 1.245,117 GiB | 2,897 GiB | 2,003–8,011 GiB |

\* Faixa de 256–1.024 B por resposta mínima de autorização; não foi medida em produção. Headers, logs e o restante da
organização podem elevar o total.

### Cloudflare Workers

- Free: 100.000 requisições/dia e 10 ms de CPU/invocação. Os cenários 100 e 1.000 ficam abaixo do teto isoladamente;
  a cota é da conta e precisa ser somada aos outros Workers.
- 10.000 acessos/dia excedem o plano Free (280.000/dia). No Standard atual, a assinatura é US$ 5/mês, com 10 milhões
  de requisições e 30 milhões de ms de CPU incluídos; 8,4 milhões não gerariam excedente de requisições. CPU real deve
  ser medida: com média hipotética de 7 ms, o total seria cerca de US$ 5,58/mês; isso não é orçamento aprovado.
- Configurar limite de gastos/alerta nativo e CPU máxima. Nenhum plano será alterado sem decisão do proprietário.

### Cloudflare R2

- Standard: 10 GB-mês, 1 milhão Class A e 10 milhões Class B/mês grátis; acima disso, Class B custa US$ 0,36/milhão,
  armazenamento US$ 0,015/GB-mês. Egress direto por Worker/R2 é gratuito.
- Os três cenários ficam abaixo de 10 milhões Class B. Antes desta revisão, HEAD+GET levaria o cenário de 10.000 a
  16,8 milhões/mês: aproximadamente 7 milhões faturáveis após arredondamento, ou US$ 2,52/mês. O desperdício foi removido.
- O volume de bytes cresce até 1,245 TiB/mês no cenário maior, mas não tem tarifa de egress R2. Armazenamento real do
  bucket não foi consultado nesta etapa; custo depende dos GB-mês e da classe configurada.

### Supabase

- A tabela oficial informa requisições de API ilimitadas. O custo/limite material aqui é compute do Postgres e egress
  da resposta PostgREST: Free inclui 5 GB de egress por organização; Pro/Team incluem 250 GB e cobram US$ 0,09/GB
  uncached excedente, conforme plano/spend cap.
- 10.000 sessões representam 8,4 milhões de consultas/mês. A faixa estimada de 2,003–8,011 GiB pode ultrapassar a cota
  Free compartilhada e pressionar compute, mesmo sem custo por chamada. Não cacheamos autorização porque isso abriria
  janela de acesso após retirada; uma otimização futura só é aceitável com invalidação comprovada e fail-closed.

Referências oficiais consultadas em 08/12/2026:

- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- https://supabase.com/pricing
- https://supabase.com/docs/guides/platform/manage-your-usage/egress

## 3. Administração e arquivos pesados restantes

| Caminho | Situação comprovada | Decisão nesta revisão |
|---|---|---|
| Upload PDF/capa de edição | navegador → PUT assinado → R2 | preservado; não passa bytes pela Vercel |
| Captura visual PDF | era proxy autenticado Vercel | corrigido para URL temporária Worker/R2; processamento no dispositivo |
| Extração automática/OCR do PDF arquivado | baixa PDF completo no servidor e usa pipeline Node | mantido: ação manual tecnicamente dependente do pipeline; medir CPU/memória antes de escalar |
| `/api/media-proxy` | retransmite imagem R2 para canvas, autenticado, máx. 25 MiB | mantido: necessário enquanto o bucket público não responder CORS seguro para leitura de pixels; uso só editorial |
| `/api/jornal-online/drive-file` | baixa PDF legado do Drive inteiro em `arrayBuffer` e retransmite pela Vercel | risco confirmado remanescente; não removido para não quebrar acervo legado. Migrar as 17 referências legadas ao R2 em etapa autorizada |
| Proxy público PDF/capa atual | Vercel → R2 → navegador | contingência explícita desligada por padrão; nunca fallback automático |

Não foi criado cron, polling, retry periódico ou automação nova.

## 4. Proteções e kill switches

| Escopo | Interruptor | Comportamento seguro |
|---|---|---|
| Página/API Jornal Online | `JORNAL_ONLINE_ENABLED=false` | desliga só o módulo no portal |
| Entrega pública Worker | `DELIVERY_ENABLED=false` | arquivos públicos 503; IR Controle pode continuar |
| Captura administrativa Worker | `ADMIN_DELIVERY_ENABLED=false` | captura direta 503; portal público pode continuar |
| Proxy público Vercel | `EDITION_VERCEL_PROXY_ENABLED=false` | padrão; falha do Worker permanece falha fechada |
| Proxy administrativo Vercel | `EDITION_ADMIN_VERCEL_PROXY_ENABLED=false` | padrão; falha do Worker permanece falha fechada |
| Proteção por IP | `RATE_LIMITER_REQUIRED=true` + binding | sem binding, 503 antes do Supabase/R2; PDF pesa 2, capa 1 |

O rate limit Cloudflare é aproximado e por localidade. Em recuperação futura, complementar com regras WAF/bot e limite
de gastos nativos, observando 429 e consultas Supabase por amostragem curta; não criar monitor próprio que consuma o que
pretende medir.

## 5. Sequência de recuperação dos quatro projetos

Pré-requisito comum, sem contar como projeto: escolher hospedagem/plano; preservar deployments e domínios atuais; deixar
Worker, R2 privado, rate limiter e segredos preparados **desligados**; copiar variáveis Production→Production por canal
seguro; manter crons, cobranças, fiscal e envios desligados. Não migrar Supabase nem R2.

### 1. IR Controle (`apps/sistema`)

- Domínio: `controle.altnix.com.br`; preservar alias Vercel anterior até o corte.
- Configurações: Supabase URL/publishable/service role; R2 mídia, edições, fiscal/backup; cookies/OTP/criptografia;
  Firebase/FCM/VAPID; Meta/Instagram/WhatsApp; Asaas; Resend; Telegram; bridge financeira/cadastral; `CRON_SECRET`.
- Novas: `EDITION_ASSET_BASE_URL`, `EDITION_ADMIN_DELIVERY_SECRET` (capacidade AES-GCM), `EDITION_ADMIN_TOKEN_TTL_SECONDS`,
  `EDITION_ADMIN_VERCEL_PROXY_ENABLED=false`.
- Webhooks/callbacks: Asaas, Resend, Meta/WhatsApp, Supabase Auth, Firebase e revalidação do portal. Validar por URL
  temporária sem envio/cobrança/NFS-e real. Captura deve mostrar que PDF vem do domínio Worker.

### 2. Altnix Informativo (`dashboard-next`)

- Domínios: `painel.altnix.com.br`, `cliente.altnix.com.br`; preservar APKs, heartbeat, OTA e compatibilidade instalada.
- Configurações: Supabase, R2/mídia, Bunny Stream, CloudConvert, Firebase/FCM, bridge Jornal IR, autenticação/cookies,
  financeiro e segredos internos.
- Crons existentes: `/api/internal/billing/reconcile` 03:15 e `/api/internal/media/expire` 03:20. Reativar uma única
  origem de agendamento depois do smoke; confirmar condição “só com trabalho” antes de ligar.

### 3. Altnix Platform (`platform-next`)

- Domínio: `app.altnix.com.br`.
- Configurações: Supabase/auth, integrações de cadastro/financeiro com Jornal IR e Informativo, mídia, notificações e
  segredos internos correspondentes.
- Cron existente: `/api/internal/media/purge` 03:30. Manter desligado até confirmar destino e idempotência; Platform
  não coleta geolocalização.

### 4. Portal Jornal IR (`apps/site`)

- Domínio/aliases: preservar `jornalir.vercel.app` e candidato de domínio próprio; publicar por último.
- Configurações mínimas: Supabase público, revalidação segura, `EDITION_ASSET_BASE_URL`,
  `JORNAL_ONLINE_ENABLED=false` inicialmente e `EDITION_VERCEL_PROXY_ENABLED=false`.
- Com Worker/R2 direto, as credenciais S3 de leitura `R2_EDITIONS_*` não são necessárias ao caminho normal do portal;
  não copiá-las por inércia. Só manter no cofre para rollback deliberado, nunca fallback automático.
- Ativar primeiro portal sem Jornal Online; depois smoke mínimo de capa, Range, 304 e retirada; só então ligar o módulo.

Depois dos quatro: validar URLs provisórias, TLS, sessões, callbacks e rollback. DNS é etapa separada e requer autorização.
Cada webhook/cron deve ter um único emissor ativo para não duplicar cobrança, mensagem, expiração ou purge.

## 6. Configurações que dependem do proprietário

1. Conta Cloudflare oficial, uso agregado atual e plano Workers; decisão explícita se o cenário puder ultrapassar
   100.000 invocações/dia.
2. Nome/domínio do Worker e futura alteração DNS; namespace/limite do rate limiter e regras WAF/bot.
3. `EDITION_ADMIN_DELIVERY_SECRET` (gerado fora do repositório) e origens exatas de portal/IR Controle no CORS.
4. Plano, spend cap, compute e folga de egress do Supabase compartilhado; limiares de alerta antes de 5/250 GB.
5. Hospedagem/plano de recuperação e janela de corte dos quatro domínios; nenhuma conta foi criada nesta etapa.
6. Valores dos segredos/envs, URLs oficiais de webhook/callback e quais crons serão reativados em cada host.
7. Migração controlada dos PDFs legados do Drive para R2 ou aceitação temporária do risco do proxy legado.
8. Limiares financeiros consolidados para Vercel, Supabase, Cloudflare, GitHub, Meta e demais fornecedores.

## 7. Verificações e riscos restantes

- Worker 8/8; entrega comum provada com 1 GET/0 HEAD; retirada, tokens, CORS, Range, 304 e rate limit cobertos.
- Portal direcionado 50/50; fluxo administrativo/flag/proxy legado 19/19; medição P0 local reproduzida; estimativa de custos
  gerada sem rede.
- O typecheck completo do IR Controle não ficou verde por erros preexistentes em NFS-e/tipos/Next e dependência local,
  alheios aos arquivos P0. Não houve build repetido. Antes da recuperação, a integração final precisa resolver/alinhar
  esses erros e então executar um único typecheck/build agrupado.
- Causa quantitativa individual dos 20,94 GB continua sem prova por rota/IP/User-Agent; não foi inventada.
- 10.000 sessões/dia deslocam o risco para 280.000 consultas/dia no Supabase e exigem plano Worker não-Free.
- URL administrativa dura até 1 hora e dá acesso interno à edição arquivada; vazamento durante a validade é risco
  residual. Ela é emitida somente após permissão, usa `no-referrer/no-store`, não contém chave R2 e tem kill switch.
- Rate limit por binding é aproximado; abuso distribuído exige WAF/bot e limites de gasto definidos pelo proprietário.
- Arquivos já entregues ao dispositivo não podem ser revogados; a garantia é impedir **novas** transferências.
