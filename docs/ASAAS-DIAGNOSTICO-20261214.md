# Asaas — diagnóstico somente leitura (14/12/2026)

Sem criação de credenciais, exclusão de chaves, desativação de webhooks, alteração de cobranças, mensagens ou deploy. Nenhum valor foi exibido.

## Conta, chaves e cofres
- **Uma única conta Asaas** (produção, `api.asaas.com`) atende os dois sistemas: a chave do Jornal IR (`ASAAS_API_KEY_PRODUCTION`) lista **os dois webhooks** e 22 cobranças (16 recebidas, 6 vencidas; de 2024-03 a 2026-10-13). Consultas de leitura (conta, saldo, cobranças, webhooks) responderam 200.
- **Jornal IR:** chave presente em `.env.local`, no cofre `sistema.env.dpapi` (`ASAAS_ENV`, `ASAAS_API_KEY_PRODUCTION`) e na Vercel (`jornalir-sistema`, sensível). `ASAAS_WEBHOOK_TOKEN` existe no `.env.local` e na Vercel, mas **não está no cofre** (pendência de cofre).
- **Informativo:** `ASAAS_API_KEY`, `ASAAS_ENV`, `ASAAS_WEBHOOK_TOKEN` existem só na Vercel (`altnix-informativo`, sensíveis, ilegíveis). O `.env.local` do Informativo tem as três **vazias** e nenhum cofre as guarda: **a chave do Informativo não pôde ser validada** e não há cópia local de segurança. Se for a mesma conta, é a mesma chave ou outra da mesma conta; só o proprietário pode confirmar no painel do Asaas.

## Qual integração atende o financeiro centralizado
O **Jornal IR** (diretriz de 29/11: cadastro financeiro, cobranças e Asaas; o Informativo só consulta e apresenta). `payment_charges` no IR tem 1 das 22 cobranças; o Informativo tem 2 faturas legadas (`billing_invoices` ↔ `billing_payments`) que casam com cobranças do Asaas. As demais são históricas sem vínculo em nenhum dos dois bancos.

## Webhooks (Asaas, ambos ativos, não interrompidos, API v3, token presente)
| Nome | URL | Eventos |
|---|---|---|
| JornalIR - Pagamentos | `controle.altnix.com.br/api/integrations/asaas/webhook` | `PAYMENT_RECEIVED`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED` |
| ASAAS_WEBHOOK_TOKEN (nome do webhook) | `painel.altnix.com.br/api/webhooks/asaas` | `PAYMENT_CONFIRMED`, `_RECEIVED`, `_OVERDUE`, `_DELETED`, `_REFUNDED`, `CHECKOUT_CREATED/PAID/EXPIRED/CANCELED` |

- **Sobreposição:** `PAYMENT_RECEIVED`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED` chegam aos **dois** endpoints.
- **Duplicidade:** não há processamento duplicado. Cada sistema só grava para o que reconhece: o IR devolve `ignored/manualReconciliation` para cobrança desconhecida; o Informativo registra o evento, não encontra a fatura (`externalReference` = id interno) e responde `ok/deferred` com `processing_error` (4 eventos de 2026-07 a 2026-10, inclusive os de 13/10 que o IR processou). `payment_charges` do IR e `billing_payments` do Informativo: **0** duplicados de `provider_charge_id`/`provider_payment_id`.
- **Necessidade de manter os dois:** hoje sim, até conciliar o legado — o endpoint do Informativo é o único que trata `CHECKOUT_*`, `PAYMENT_CONFIRMED`/`OVERDUE` e as 2 faturas legadas (e dispara o aviso por WhatsApp do Informativo). Desativá-lo só deve ocorrer depois de congelar/migrar as faturas legadas do Informativo e confirmar que nenhum cliente paga por lá. Quando isso acontecer, remover os eventos sobrepostos do Informativo é a menor mudança (sem apagar histórico).
- **E-mails de alerta:** a API mostra **`suporte@altnix.com.br` nos dois webhooks**, não `altnixfinanceiro@gmail.com`. Conferir/aplicar no painel do Asaas (a alteração informada não aparece na API; não foi modificada por mim).
- **Último evento:** nenhum evento Asaas em nenhum dos bancos depois de 2026-10-13.

## Recomendações (todas dependem do proprietário)
1. Confirmar no painel do Asaas o e-mail de alerta dos dois webhooks.
2. Guardar `ASAAS_WEBHOOK_TOKEN` (IR) e as três credenciais do Informativo em cofre DPAPI (cópia que hoje só existe na Vercel).
3. Decidir o encerramento gradual do webhook do Informativo após conciliar as faturas legadas.