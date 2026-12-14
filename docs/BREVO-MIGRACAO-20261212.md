# Migração Resend -> Brevo (Jornal IR Controle) — 2026-12-12

> Branch `feat/brevo-migracao-20261212` (base origin/main b555f3a7). Nada publicado, sem push/deploy/migration/webhook remoto.
> O Resend está **suspenso definitivamente** (chave comprometida). Não existe fallback para ele nem uso como rollback.

## O que mudou
| Área | Arquivo | Mudança |
|---|---|---|
| Adaptador | `apps/sistema/src/lib/email/brevo.ts` | Novo. `POST https://api.brevo.com/v3/smtp/email`, header `api-key`, `fetch` nativo, timeout explícito, sem SDK. Cópia **independente** da do Informativo. |
| NFS-e (envio) | `src/lib/nfse/resendDelivery.ts` -> `brevoDelivery.ts` | Mesmo contrato (`sendFiscalEmail`, `EmailOutcomeUncertainError`, `EmailRejectedByProviderError`). `NFSE_EMAIL_FROM` é normalizado para `sender.name/email`. PDF+XML em `attachment[]` base64. |
| NFS-e (fila) | `src/lib/nfse/deliveryWorker.ts` | Fila durável, claim `queued -> processing`, limite 3 por chamada e `uncertain` sem reenvio automático **inalterados**; grava `provider='brevo'`. |
| NFS-e (webhook) | `src/app/api/webhooks/brevo-email/route.ts` + `src/lib/nfse/brevoWebhookHandler.ts` | Novo. Rota antiga `webhooks/nfse-email` + `resendWebhookHandler.ts` + `verifyResendWebhook.ts` **preservados** (histórico Resend legível; não enviam nada). |
| Contratos assinados | `src/lib/signatures/finalDelivery.ts` | Transporte Brevo com `BREVO_API_KEY`; `SIGNATURE_EMAIL_FROM`, outbox, hashes, QR, RPC `finish_contract_signature_delivery` e o gate `SIGNATURE_DELIVERY_ENABLED` preservados. `SIGNATURE_EMAIL_API_KEY` não é mais usada. |
| Cofre | `workers/edition-delivery/scripts/cofre-portatil.ps1` | Exporta também `analyzer-coletores`, `analyzer-ingest` e `informativo-brevo`. O cofre `sistema` (chaves do IR) só entra com `-IncluirTodos`. |
| Exemplo de env | `apps/sistema/.env.example` | `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET`, `NFSE_EMAIL_FROM`, `SIGNATURE_EMAIL_FROM`. |

## Variáveis (servidor; nunca `NEXT_PUBLIC`)
- `BREVO_API_KEY` — chave `jornalir-api` (somente transacional).
- `BREVO_WEBHOOK_SECRET` — segredo gerado localmente (CSPRNG), independente das chaves de API.
- `NFSE_EMAIL_FROM`, `SIGNATURE_EMAIL_FROM` — remetentes **no domínio verificado no Brevo** (ex.: `nfse@altnix.com.br`). Aceitam `Nome <email>` ou só o e-mail.
- Sem credenciais SMTP na Vercel. `RESEND_*` e `SIGNATURE_EMAIL_API_KEY` ficam sem uso (não apagar do cofre/local).

## Contrato do webhook `POST /api/webhooks/brevo-email`
- Autenticação: `Authorization: Bearer <BREVO_WEBHOOK_SECRET>` (comparação em tempo constante por SHA-256 dos dois lados). Sem segredo configurado: 503. Ausente/inválido: 401, sem acessar o banco. Nada de segredo em query string.
- Corpo máximo 100 kB (413); aceita objeto ou lote de até 50 eventos.
- Correlação: `message-id` devolvido no envio, normalizado (sem `<>`, minúsculas), com `provider='brevo'`. Eventos de outros sistemas (SMTP do Supabase Auth, campanhas) não casam e retornam 200 sem alterar nada. Só a tabela `nfse_delivery_attempts` é tocada.
- Mapeamento: `delivered` -> delivered; `hard_bounce`/`hardBounce`, `blocked`, `invalid_email`/`invalid` -> bounced; `error` -> failed; `spam` -> bounced + `complained_at` (uma vez). `request/sent`, `deferred`, `soft_bounce`, `opened`, `click`, `unsubscribed` e desconhecidos: reconhecidos sem efeito.
- Idempotência durável: `UPDATE` condicional atômico pelo estado atual (a máquina só avança: accepted -> delivered|bounced|failed; delivered -> bounced). Duplicados e fora de ordem não alteram a linha. Evento que chega antes de o worker gravar o `message-id` devolve 503 (Brevo repete) apenas se há envio `processing` recente para o mesmo destinatário.
- O texto do motivo (`reason`) nunca é gravado.
- A entrega das **assinaturas de contrato** continua registrada só como "aceita pelo provedor" (como era com o Resend): este webhook não altera registros de contratos.

## Migration
**Nenhuma necessária.** `nfse_delivery_attempts.provider` é texto livre, o índice único `(provider, provider_message_id)` impede colisão entre IDs Resend e Brevo, e os estados existentes cobrem os eventos. Histórico Resend preservado e não reclassificado.

## Abuso / limites (incidente anterior)
- Dedup durável no banco (índices únicos de entrega automática e de um e-mail ativo por nota); nenhuma dedup delegada ao provedor (o Brevo não documenta Idempotency-Key).
- Timeout/rede -> `ambiguous`/`uncertain`, sem reenvio automático. 429 e 5xx também são `uncertain`. 401/403/400/422 -> `failed` (definitivo). Nenhum retry automático novo; nenhuma rotina periódica nova.
- Anexos: o Brevo limita o e-mail transacional a **20 MB no total** (conteúdo + anexos; https://help.brevo.com/hc/pt/articles/4402811730962). Base64 infla ~33–37 %, então o adaptador aceita por padrão **12 MiB de anexos brutos** (≈16,5 MB codificados) e recusa localmente mensagens cuja versão codificada (anexos em base64 + HTML + texto + 16 KiB de envelope) passe de 19 MB. Configurável por `BREVO_MAX_ATTACHMENTS_BYTES` (limitado a 1–14 MiB). O PDF de contrato (máx. 10 MB, já exigido por `finalPdfBytes`) passa. Memória: ~3 cópias do anexo na função (~50 MB no pior caso). Arquivos continuam privados no R2; nenhum link público.
- Conta Brevo é **compartilhada** entre Informativo e Jornal IR: o limite diário do plano (300/dia, valor informado pelo proprietário, não confirmado na documentação) é um só.
- Logs nunca recebem chave, conteúdo, anexos, e-mail do destinatário nem corpo de resposta do provedor.
- Rastreamento: `contactPixelTrackingConsent:false` apenas anonimiza o destinatário; **não** equivale a desligar rastreamento de links. NFS-e e contrato vão com PDF/XML anexados; o único link é o de verificação pública do contrato (não é credencial). A documentação oficial lida não traz opção para desligar link tracking.

## Configuração do webhook (SOMENTE depois do deploy e das variáveis na Vercel)
No painel Brevo (Transactional > Settings > Webhooks) ou via `POST /v3/webhooks` com uma chave que tenha esse escopo (não ampliar a `jornalir-api`):
- URL: `https://<domínio do IR Controle>/api/webhooks/brevo-email`; tipo transactional; eventos: delivered, hardBounce (hard_bounce), softBounce, blocked, invalid, spam, deferred, error;
- autenticação Bearer com o valor de `BREVO_WEBHOOK_SECRET` (o valor está no cofre DPAPI `sistema.env.dpapi` e no `.env.local`; não copiar para chats/logs);
- A documentação oficial (secured-webhooks) confirma o cadastro `auth:{type:"bearer",token}`, mas **não informa qual cabeçalho chega ao receptor**. O handler aceita `Authorization: Bearer <segredo>` e, alternativamente, o cabeçalho customizado `X-Altnix-Webhook-Token: <segredo>` (cadastrando o webhook com `headers:[{key,value}]`), com o mesmo segredo e comparação em tempo constante. Se o callback real chegar sem nenhum dos dois, será 401 e nada é gravado.
- **Não ativar `NFSE_DELIVERY_ENABLED` / `SIGNATURE_DELIVERY_ENABLED` antes de homologar o callback real** (um e-mail de teste autorizado que gere `delivered` e seja aceito pelo handler). Enquanto isso, as flags continuam desligadas.
- Eventos recebidos (nomes exatos da documentação): `request`, `delivered`, `deferred`, `soft_bounce`, `hard_bounce`, `blocked`, `spam`, `invalid_email`, `error`, `opened`, `unique_opened`, `click`, `unsubscribed`, `proxy_open`, `unique_proxy_open`. Campos: `event`, `email`, `message-id` (sem `<>`), `ts_event` (s, GMT), `ts_epoch`. O handler também aceita as variantes camelCase do cadastro (`hardBounce`, `softBounce`, `invalid`).

## Testes (apenas mocks; nenhum e-mail real)
`test/nfse-brevo-delivery.test.ts` (10) e `test/nfse-brevo-webhook.test.ts` (14) cobrem: payload válido, remetente inválido, credencial ausente, 401/403, 429, timeout, 5xx, anexos PDF/XML, limites de anexo, dedup do worker, webhook autorizado/não autorizado/duplicado/fora de ordem/outro sistema, histórico Resend preservado. `nfse-entrega-consolidacao` e `nfse-delivery` foram adaptados ao Brevo.

## Rollback
Não usar o Resend. Para conter: desligar `NFSE_DELIVERY_ENABLED` (e/ou `SIGNATURE_DELIVERY_ENABLED`), que já bloqueiam qualquer envio; ou remover `BREVO_API_KEY` (envio vira falha controlada, tentativas ficam `failed`, nada é simulado). O deploy anterior continua disponível na Vercel, mas depende do Resend suspenso e portanto não envia.

## Configuração definitiva do webhook (executar só depois do deploy; nada foi criado)
As chaves de API (`jornalir-api`) **não têm permissão** de webhooks (HTTP 403 em leitura): criar pelo painel do Brevo (Transactional > Settings > Webhooks) ou com uma chave de gestão separada, a critério do proprietário.
- URL: `https://controle.altnix.com.br/api/webhooks/brevo-email` (domínio do IR Controle; confirmar que é o de produção do projeto `jornalir-sistema`).
- Tipo: transactional. Eventos: delivered, hard bounce, soft bounce, blocked, spam, invalid email, deferred, error (request/opened/click dispensáveis).
- Autenticação: Bearer com o valor de `BREVO_WEBHOOK_SECRET` (cofre `sistema.env.dpapi`). Se o painel/API aceitar cabeçalho customizado, usar `X-Altnix-Webhook-Token` com o mesmo valor.
- Homologação antes de ligar a entrega fiscal: enviar UM e-mail de teste autorizado (caixa da equipe, fora do fluxo fiscal), conferir no log da Vercel um 200 do handler e que um evento `delivered` real chegou com o cabeçalho esperado. Só então definir `NFSE_DELIVERY_ENABLED=true` (e, para contratos, `SIGNATURE_DELIVERY_ENABLED=true`).

## Sequência de publicação coordenada (nada executado)
1. Exportar backup portátil com `-IncluirTodos`; backup/consulta dos bancos.
2. Migrations Informativo (`20261210120000`, `20261211120000`, `20261212120000`); Jornal IR: nenhuma.
3. Variáveis de servidor na Vercel: Informativo (`BREVO_API_KEY`, `BREVO_EMAIL_FROM`, `BREVO_EMAIL_FROM_NAME`); Jornal IR (`BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET`, `NFSE_EMAIL_FROM`, `SIGNATURE_EMAIL_FROM`; flags de entrega **desligadas**). Sem SMTP na Vercel.
4. Deploy do Jornal IR (webhook precisa existir no ar) e do Informativo.
5. SMTP do Supabase: Informativo (trocar Resend por Brevo) e, por decisão, Jornal IR; testar recuperação de senha, convite e OTP em caixa da equipe.
6. Criar o webhook no Brevo e homologar o callback; só então ligar as flags de entrega fiscal/contratos.
7. Teste real do link mágico do portal (inspecionar o destino do link) e dos e-mails de Auth.
8. Homologação do APK 0.2.21/221; limpeza do histórico de testes em procedimento separado.

## Registro de 13/12/2026 — pré-cadastro por WhatsApp e migrations aplicadas pelo ChatGPT

- **Template Meta:** pre_cadastro_link_ir aprovado e ativo (pt_BR, Utilidade). Variável de servidor WHATSAPP_TEMPLATE_PRE_REGISTRATION=pre_cadastro_link_ir configurada no projeto Vercel `jornalir-sistema` (Production, time `jornal-ir`) e no `.env.local` oficial. **Sem deploy separado:** passa a valer na próxima publicação do Jornal IR Controle (variáveis são lidas no build/deploy). Nenhuma mensagem enviada; nenhuma rotina financeira ativada; WhatsApp da Meta não alterado.
- **Migrations aplicadas diretamente no Supabase do Jornal IR (`iqnzrpdccecgalqboeyf`) pelo ChatGPT**, com versão de ledger diferente da do arquivo:

| Arquivo no repositório | Versão no ledger |
|---|---|
| `20261215100000_client_pre_registration.sql` | `20261213225835` |
| `20261215101000_client_pre_registration_whatsapp.sql` | `20261213225851` |

  Conferido em 13/12/2026: o SQL registrado em `supabase_migrations.schema_migrations` é idêntico ao arquivo do repositório (comparação sem comentários e espaços: 23.557 e 5.290 caracteres, iguais). **Não reaplicar** — qualquer aplicação seletiva deve considerar estas duas versões já registradas; `db push` continua proibido.

## PUBLICADO — Jornal IR Controle (13/12/2026)

- **Commit publicado:** `b1b5aa14` (branch `feat/brevo-migracao-20261212`, enviada sem force; `main` remota segue em `b555f3a7`, **sem integração até a homologação**).
- **Deployment:** `dpl_EQJVoeDz1vzc3z7VpMRCT1uP6C8X` (`jornalir-sistema-26fjflizq-jornal-ir.vercel.app`), READY, target production, build pré-compilado em contêiner Linux, `--skip-domain`, smoke e `promote`. `controle.altnix.com.br`, `jornalir-sistema-phi` e `jornalir-sistema-jornal-ir` apontam para ele. **Rollback:** `dpl_89vCJVFyMEkaDdBKTLCQnFdzcbnu` (`vercel promote`, escopo `jornal-ir`). Crons: nenhum no artefato (agendamento segue pelo pg_cron).
- **Variáveis de Production (servidor, sensíveis):** `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET`, `NFSE_EMAIL_FROM`, `WHATSAPP_TEMPLATE_PRE_REGISTRATION`, `WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE`. **Sem SMTP na Vercel.** `NFSE_DELIVERY_ENABLED` e `SIGNATURE_DELIVERY_ENABLED` **não existem** (entregas fiscal e de contratos desligadas). `SIGNATURE_EMAIL_FROM` não existe no cofre nem na Vercel (necessária antes de ligar a entrega de contratos).
- **SMTP do Supabase do Jornal IR (`iqnzrpdccecgalqboeyf`):** `smtp-relay.brevo.com:587`, remetente `acesso@auth.altnix.com.br`, nome "Jornal Informativo Regional", chave exclusiva `jornalir-supabase-auth-v2`. Apenas campos SMTP alterados (comparação do restante da configuração: nenhuma diferença); templates, URLs, redirects e políticas intactos. `rate_limit_email_sent` permanece 2/h (valor anterior). Backup da configuração anterior no cofre local (`BancoBackups\supabase-auth-smtp-config-jornalir-20261213.json`).
- **Correções do pacote:** máscara `(XX) XXXXX-XXXX` no pré-cadastro e na exibição de contatos (normalização do banco preservada); ficha com pré-cadastro aberto exibe um bloco comercial/financeiro compacto; filtros e avisos de `/sistema/financeiro/avisos` alinhados e responsivos; `databaseErrorMessage` traduz PGRST202/204/205 e códigos SQL (diagnóstico só no log).
- **Testes:** `phone-mask-and-db-errors` 6/6; correlatos (pré-cadastro, WhatsApp) 46/46; suíte `apps/sistema` com `NODE_OPTIONS=--conditions=react-server` 1329/1334 — 3 falhas em arquivos não tocados (`altfinance-bridge-readonly`, `confirm-dialog`/`PushDeviceRegistration`, `editorial-navigation-return`) e 1 intermitente (`instagram-durable`); `tsc --noEmit` sem erros.
- **Pendente de homologação:** (1) criar o webhook no painel Brevo (`https://controle.altnix.com.br/api/webhooks/brevo-email`, Bearer `BREVO_WEBHOOK_SECRET`; a chave de API não tem permissão de webhooks); (2) um e-mail de teste autorizado gerando `delivered` aceito pelo handler; só então definir `NFSE_DELIVERY_ENABLED`/`SIGNATURE_DELIVERY_ENABLED` e `SIGNATURE_EMAIL_FROM`; (3) teste manual do botão "Enviar cadastro" (Jenifer Teste) e do link mágico/recuperação de senha com o SMTP Brevo; (4) só depois integrar à `main` por fast-forward.

## Correção das credenciais WhatsApp e republicação (13–14/12/2026)

- **Sintoma:** o teste real do pré-cadastro falhou com `HTTP 401 / Meta 190 / Invalid OAuth access token data`. O token local estava válido (SYSTEM_USER, sem expiração); o `WHATSAPP_TOKEN` da Vercel Production (sensível, criado na recuperação de 08/12 e nunca testado na nova conta) era a causa provável — valor ilegível, divergente do local.
- **Correção:** `WHATSAPP_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` regravados em Production com os valores locais validados (sensíveis) e incluídos no cofre DPAPI `sistema.env.dpapi` (37 → 39 chaves; backup `sistema.env.dpapi.bak-20261213b`). Nenhum token novo; PIN, registro do número e mensagens não foram tocados.
- **Republicação do mesmo commit `b1b5aa14`:** `dpl_bcATuC58UYg6k39K2f8cMXfWXLiQ` (READY, prebuilt em contêiner, `--skip-domain`, smoke e promote). `controle.altnix.com.br` aponta para ele. Rollback imediato: `dpl_EQJVoeDz1vzc3z7VpMRCT1uP6C8X` (mesmo código, credencial antiga); anterior ao pacote: `dpl_89vCJVFyMEkaDdBKTLCQnFdzcbnu`.
- **PENDÊNCIA DE SEGURANÇA:** durante o diagnóstico, um teste com token adulterado fez a Meta devolver na mensagem de erro um trecho (~120 de 203 caracteres) do token real, que apareceu na saída de uma ferramenta/conversa. O token continua válido e o trecho isolado não o reconstitui; decisão do proprietário sobre rotação do token do usuário de sistema (se rotacionar: atualizar Vercel Production, `.env.local` e cofre, e republicar).
- **Pendente:** novo teste manual do botão "Enviar cadastro" (Jenifer Teste) pelo proprietário.

## Homologação do webhook Brevo (13/12/2026)

- **Webhook:** "Jornal IR - Entregas de e-mail" criado e ativo no Brevo (autenticação por token, oito eventos), apontando para `https://controle.altnix.com.br/api/webhooks/brevo-email`.
- **Teste único** (autorizado) para `altnixfinanceiro@gmail.com`, remetente `nfse@altnix.com.br`, tag `homologacao-webhook`, sem anexos e sem vínculo com nota, contrato ou cobrança:
  - envio **aceito** pelo Brevo (API transacional, `messageId` `<202612140143.83314077957@smtp-relay.mailin.fr>`);
  - eventos no Brevo: `requests` às 22:43:42 e **`delivered` às 22:43:43** (America/Sao_Paulo);
  - **uma** chamada `POST /api/webhooks/brevo-email` recebida às 22:44:06 no domínio `controle.altnix.com.br`, resposta **HTTP 200** (a autenticação por token foi aceita; sem ela a resposta seria 401);
  - logs de erro da Vercel (20 min): vazios.
- **Limites da evidência:** o log da Vercel não registra o corpo, portanto o tipo do evento na chamada das 22:44:06 não foi lido diretamente; a chamada única, logo após o `delivered`, é consistente com a entrega. Por ser um e-mail fora do fluxo fiscal, o handler responde 200 sem atualizar linha (não há `nfse_delivery_attempts` para o `messageId`) — o efeito sobre tentativas reais só se observa na primeira NFS-e/contrato, com a flag ligada.
- **Estado preservado:** `NFSE_DELIVERY_ENABLED` e `SIGNATURE_DELIVERY_ENABLED` continuam inexistentes (entregas desligadas); sem deploy, sem alteração de credenciais, sem cobrança/contrato/nota de teste. Para ligar a entrega fiscal: decisão do proprietário; contratos ainda exigem `SIGNATURE_EMAIL_FROM`.

## Pacote consolidado — Brevo, CEP, segurança (14/12/2026)

- **Brevo:** dois domínios autenticados e três remetentes verificados (informado pelo proprietário). Limite de e-mails do Supabase em **30/hora** nos dois projetos (conferido pela API: Jornal IR e Informativo, `rate_limit_email_sent=30`, SMTP Brevo). Chamado Brevo **nº 5729471** aberto para desativar o rastreamento de links (não confirmado até o fechamento; o teste do link mágico deve checar o destino).
- **`SIGNATURE_EMAIL_FROM`:** `Jornal Informativo Regional <contratos@altnix.com.br>` em Production, `.env.local` (oficial e worktree) e cofre. A entrega de contratos **continua desligada** (`SIGNATURE_DELIVERY_ENABLED` e `NFSE_DELIVERY_ENABLED` inexistentes) até a homologação ponta a ponta.
- **Pré-cadastro:** preenchimento do endereço pelo CEP (ViaCEP, reutilizando `lib/cep.ts`) no formulário público e na conferência da equipe; máscara `00000-000`; campos já editados à mão nunca são sobrescritos e o preenchimento manual segue possível (falha/CEP inexistente só avisam). Só o CEP sai do navegador.
- **Backup portátil criptografado:** `jornalir-cofre-portatil-20261213.enc` (13/12 13:55) **precisa ser refeito**: `sistema.env.dpapi` mudou depois (WhatsApp, templates, `SIGNATURE_EMAIL_FROM`; 48 chaves). Exige a senha do proprietário; não foi regerado. Os demais cofres estão cobertos.
- **Pendência de segurança:** rotação preventiva do token WhatsApp (trecho exposto em 14/12). Ao rotacionar: Vercel Production, `.env.local`, cofre e backup portátil, e novo deployment.
- **Testes:** `phone-mask-and-db-errors` ampliado (CEP, prévias aprovadas, variáveis sem ligar rotina automática); 139/139 nos testes de WhatsApp, notificações, assinaturas e Brevo (`--conditions=react-server`); `tsc --noEmit` sem erros.
- **Fora do pacote / pendente de deployment:** todas as alterações acima estão em commit local (sem push, sem deploy). Rollback atual: `dpl_EQJVoeDz1vzc3z7VpMRCT1uP6C8X`.