# Pacote de submissão à Meta — 6 templates automáticos (28/11/2026)

**Nada foi submetido, alterado ou removido na Meta.** Texto, ordem das variáveis e valores de exemplo seguem exatamente o payload da aplicação (`apps/sistema/src/lib/notifications/whatsappTemplates.ts`, `buildTemplateParams`). Os templates aprovados existentes (`autenticacao`, `fatura_disponivel`, `confirmacao_pagamento_ir`, `pagamento_confirmado`, `lembrete_vencimento`, `aviso_atraso` etc.) ficam intactos.

Parâmetros comuns: categoria **UTILITY**, idioma **pt_BR**, **sem botões**, sem cabeçalho e sem rodapé (o rodapé é a última frase do corpo). Tipo de parâmetro: texto. A aplicação já remove quebras de linha/tabulação e limita tamanho (`sanitizeTemplateParam`); o valor chega como `R$ 1.234,56` e a data como `dd/mm/aaaa`.

Ao ser aprovado, o nome vai na variável de ambiente indicada (hoje nenhuma está configurada em produção).

| # | Nome (exato) | Evento | Variável de ambiente |
|---|---|---|---|
| 1 | `nova_cobranca_ir` | nova obrigação | `WHATSAPP_TEMPLATE_NEW_OBLIGATION` |
| 2 | `lembrete_vencimento_ir` | vencimento próximo | `WHATSAPP_TEMPLATE_DUE_SOON` |
| 3 | `cobranca_em_atraso_ir` | atraso (marcos configuráveis) | `WHATSAPP_TEMPLATE_OVERDUE` |
| 4 | `recibo_disponivel_ir` | recibo disponível (automático e manual) | `WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE` |
| 5 | `servico_suspenso_ir` | suspensão efetiva | `WHATSAPP_TEMPLATE_SERVICE_SUSPENDED` |
| 6 | `servico_restabelecido_ir` | restabelecimento efetivo | `WHATSAPP_TEMPLATE_SERVICE_RESTORED` |

## 1. `nova_cobranca_ir`
Corpo:
> Olá, {{1}}. Há uma nova cobrança referente a {{2}}, no valor de {{3}}, com vencimento em {{4}}. Você pode consultar e pagar pelo portal do cliente. Jornal Informativo Regional.

Variáveis / exemplos: `{{1}}` nome → `Maria`; `{{2}}` referência → `Mensalidade de dezembro`; `{{3}}` valor → `R$ 150,00`; `{{4}}` vencimento → `15/12/2026`.

## 2. `lembrete_vencimento_ir`
> Olá, {{1}}. Lembrete: a cobrança referente a {{2}}, no valor de {{3}}, vence em {{4}}. Consulte e pague pelo portal do cliente. Jornal Informativo Regional.

Exemplos: `Maria` · `Mensalidade de dezembro` · `R$ 150,00` · `15/12/2026`.

## 3. `cobranca_em_atraso_ir`
> Olá, {{1}}. Não identificamos o pagamento da cobrança referente a {{2}}, no valor de {{3}}, vencida em {{4}}. Se já pagou, desconsidere esta mensagem. Para regularizar, acesse o portal do cliente. Jornal Informativo Regional.

Exemplos: `Maria` · `Mensalidade de novembro` · `R$ 150,00` · `15/11/2026`.

## 4. `recibo_disponivel_ir`
> Olá, {{1}}. O recibo referente a {{2}}, no valor pago de {{3}}, já está disponível no portal do cliente: {{4}}. Jornal Informativo Regional.

Exemplos: `Maria` · `Mensalidade de novembro` · `R$ 150,00` · `https://cliente.altnix.com.br`.
*Ajuste desta rodada:* o texto anterior no código usava os placeholders fora de ordem (`{{1}}`, `{{3}}`, `{{2}}`, `{{4}}`), com risco de recusa; agora aparecem em sequência e na mesma ordem do payload (nome, referência, valor pago, endereço do portal). O aviso automático de recibo só liga com `WHATSAPP_RECEIPT_PORTAL_READY=true`.

## 5. `servico_suspenso_ir`
> Olá, {{1}}. Por pendência financeira, a exibição da sua campanha nas telas do Informativo Regional foi suspensa. Regularize o pagamento pelo portal do cliente para restabelecer o serviço. Jornal Informativo Regional.

Variável: `{{1}}` nome → `Maria`.

## 6. `servico_restabelecido_ir`
> Olá, {{1}}. Recebemos a regularização e a exibição da sua campanha nas telas do Informativo Regional foi restabelecida. Obrigado! Jornal Informativo Regional.

Variável: `{{1}}` nome → `Maria`.

## Regras de despacho verificadas no código (sem enviar nada)
- **Automático** só liga com: `VERCEL_ENV=production`, `WHATSAPP_AUTOMATIC_FINANCE_ENABLED=true`, `JORNALIR_NOTIFICATION_TEST_CLASSIFICATION_DONE=true`, `WHATSAPP_FINANCE_NOTIFICATIONS_SINCE` (aaaa-mm-dd; eventos anteriores nunca disparam) e ao menos um nome de template configurado. Hoje: tudo desligado.
- **Manual** (`fatura_disponivel`, `confirmacao_pagamento_ir`, `recibo_disponivel_ir`) usa os mesmos nomes aprovados e nunca cria cobrança.
- **Destinatário:** WhatsApp canônico do cadastro central; sem número válido não há envio e não há troca por outro telefone.
- **Idempotência e reenvio:** tabela de despachos com `customer_notification_enqueue/claim/mark_call_started/finish` (migration `20261127170000`), um despacho por evento/obrigação/marco e tentativas limitadas (coberto pela suíte `whatsapp-notification-module`).
- **Gatilho de atraso:** marcos em `WHATSAPP_OVERDUE_REMINDER_DAYS` (padrão 1, até 3 valores de 1 a 60); vencimento próximo em `WHATSAPP_DUE_SOON_DAYS` (padrão 3).
- **Pré-requisito do proprietário antes de ligar:** classificar os registros de teste (a flag `…TEST_CLASSIFICATION_DONE` só deve ir a `true` depois).

## 7. `pre_cadastro_link_ir` (acrescentado em 06/12/2026; nada submetido)

Envio do link individual do pré-cadastro, só por ação confirmada da equipe (modal "Enviar cadastro"). Mesma conta e mesmo
número do Jornal IR (`WHATSAPP_PHONE_NUMBER_ID` do projeto `jornalir-sistema`) e mesma assinatura dos demais
("Jornal Informativo Regional."). Sem marca Altnix. Categoria **UTILITY**, idioma **pt_BR**, sem botões, sem cabeçalho e sem rodapé.

Corpo (texto exato de `preRegistrationTemplateBody`):
> Olá! Recebemos o seu pedido de cadastro. Para preencher os seus dados com segurança, use o link individual: {{1}} O link vale por 72 horas e pode ser usado uma única vez. Se não reconhece este pedido, desconsidere esta mensagem. Jornal Informativo Regional.

Variável / exemplo: `{{1}}` link → `https://controle.altnix.com.br/pre-cadastro/3f9a…` (64 caracteres hexadecimais).
Não leva nome: a identificação provisória é interna e nunca vai ao cliente.
Ao aprovar, configurar `WHATSAPP_TEMPLATE_PRE_REGISTRATION=pre_cadastro_link_ir`. Sem a variável, o botão informa
"template aguardando aprovação" e nada é enviado.

## 8. Configuração única dos templates pendentes (atualizada em 06/12/2026)

Ainda **nenhuma** destas variáveis está configurada em produção (último registro: STATUS do projeto). Ativação, quando decidida,
depende também das chaves já existentes (chave mestra das notificações, data de início, `WHATSAPP_ACCESS_TOKEN`/`WHATSAPP_TOKEN` e
`WHATSAPP_PHONE_NUMBER_ID`).

| Template (nome a submeter) | Uso | Variável de ambiente |
|---|---|---|
| `nova_cobranca_ir` | nova obrigação | `WHATSAPP_TEMPLATE_NEW_OBLIGATION` |
| `lembrete_vencimento_ir` | vencimento próximo | `WHATSAPP_TEMPLATE_DUE_SOON` |
| `cobranca_em_atraso_ir` | atraso | `WHATSAPP_TEMPLATE_OVERDUE` |
| `aviso_suspensao_ir` | véspera da suspensão (proposto em 02/12) | `WHATSAPP_TEMPLATE_SUSPENSION_NOTICE` |
| `recibo_disponivel_ir` | recibo disponível | `WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE` |
| `servico_suspenso_ir` | suspensão efetiva | `WHATSAPP_TEMPLATE_SERVICE_SUSPENDED` |
| `servico_restabelecido_ir` | restabelecimento | `WHATSAPP_TEMPLATE_SERVICE_RESTORED` |
| `pre_cadastro_link_ir` | link do pré-cadastro (manual, confirmado) | `WHATSAPP_TEMPLATE_PRE_REGISTRATION` |
| (a definir) convite de assinatura | link de assinatura de contrato | `WHATSAPP_SIGNATURE_INVITE_TEMPLATE` |
| (a definir) aviso de vencimento de Assinaturas | mês/ano de vencimento | `WHATSAPP_DUE_REMINDER_TEMPLATE` |

Já aprovados e em uso (não mexer): `fatura_disponivel` (`WHATSAPP_BILLING_TEMPLATE`), `confirmacao_pagamento_ir`
(`WHATSAPP_PAYMENT_CONFIRMED_TEMPLATE`) e os demais listados no início deste documento.
