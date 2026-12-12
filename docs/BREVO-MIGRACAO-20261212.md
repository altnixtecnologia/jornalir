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
- Limites de anexo conservadores no adaptador: 4 MB por arquivo, 8 MB no total (Brevo não documenta o máximo). PDF de contrato acima de 4 MB falha como definitivo ("entregar manualmente").
- Conta Brevo é **compartilhada** entre Informativo e Jornal IR: o limite diário do plano (300/dia, valor informado pelo proprietário, não confirmado na documentação) é um só.
- Logs nunca recebem chave, conteúdo, anexos, e-mail do destinatário nem corpo de resposta do provedor.
- Rastreamento: a API não permite desligar clique/abertura por e-mail. Os envios usam `contactPixelTrackingConsent:false` (anonimiza) e o PDF/XML vão anexados (sem link). Confirmar no painel do Brevo que o rastreamento de links está desligado para o remetente transacional.

## Configuração do webhook (SOMENTE depois do deploy e das variáveis na Vercel)
No painel Brevo (Transactional > Settings > Webhooks) ou via `POST /v3/webhooks` com uma chave que tenha esse escopo (não ampliar a `jornalir-api`):
- URL: `https://<domínio do IR Controle>/api/webhooks/brevo-email`; tipo transactional; eventos: delivered, hardBounce (hard_bounce), softBounce, blocked, invalid, spam, deferred, error;
- autenticação Bearer com o valor de `BREVO_WEBHOOK_SECRET` (o valor está no cofre DPAPI `sistema.env.dpapi` e no `.env.local`; não copiar para chats/logs);
- **Verificar no primeiro evento real** que o Brevo envia `Authorization: Bearer` (a documentação não afirma o nome do header). Se não enviar, usar o cabeçalho customizado do webhook e ajustar o handler antes de liberar a entrega fiscal.

## Testes (apenas mocks; nenhum e-mail real)
`test/nfse-brevo-delivery.test.ts` (10) e `test/nfse-brevo-webhook.test.ts` (14) cobrem: payload válido, remetente inválido, credencial ausente, 401/403, 429, timeout, 5xx, anexos PDF/XML, limites de anexo, dedup do worker, webhook autorizado/não autorizado/duplicado/fora de ordem/outro sistema, histórico Resend preservado. `nfse-entrega-consolidacao` e `nfse-delivery` foram adaptados ao Brevo.

## Rollback
Não usar o Resend. Para conter: desligar `NFSE_DELIVERY_ENABLED` (e/ou `SIGNATURE_DELIVERY_ENABLED`), que já bloqueiam qualquer envio; ou remover `BREVO_API_KEY` (envio vira falha controlada, tentativas ficam `failed`, nada é simulado). O deploy anterior continua disponível na Vercel, mas depende do Resend suspenso e portanto não envia.
