# Finalização local — WhatsApp, contratos e assinaturas + consolidação (06/12/2026)

> **Somente local.** Sem commit, push, deploy, migration em produção, alteração na Meta, cobrança, pagamento, mensagem
> real ou ativação de automação. Consultas a produção foram apenas de leitura (catálogo do banco e configuração do
> Supabase Auth, sem segredos). **A publicação não foi iniciada.**
>
> Continua `FINALIZACAO-INTEGRACAO-CADASTRO-20261206.md` (pré-cadastro, contrato antigo, cadastro único) sem repetir o que já estava pronto.

## 1. Onde está cada coisa

| Lote | Worktree / branch (sem commit) | Base |
|---|---|---|
| **Integração final (todos os lotes concluídos)** | `C:/JornalIR-worktrees/integracao-final-20261206` · `integracao/final-20261206` | `5964493a` = linha de produção `origin/solicitacoes-financeiro-contratos-irc-20261031` |
| Lote local (portal, notificações, redes, D5, Broadcast, login) | `lote-local-20261206` · `integracao/lote-local-20261206` (origem preservada) | `5964493a` |
| Pré-cadastro, envio oficial, contrato antigo, páginas públicas | `precadastro-contrato-antigo-20261206` · `feat/precadastro-contrato-antigo-20261206` (origem) | `5964493a` |
| Rotina financeira só com trabalho | `financeiro-cron-gate-20261206` · `fix/financeiro-cron-somente-com-trabalho-20261206` (origem) | `5964493a` |
| Informativo — cadastro único | `informativo-cadastro-unico-20261206` · `feat/cadastro-unico-integracao-20261206` | `9a8427f5` = `origin/main` |

**Como a integração foi montada:**
- O diff de cada origem foi aplicado com `git apply --3way` e os arquivos novos foram copiados.
- Não houve conflito de código. Os únicos conflitos foram em `STATUS-E-HANDOFF.md` e `PENDENCIAS-UNICAS.md`, resolvidos mantendo as duas versões.
- Conferência arquivo a arquivo: os 97 arquivos são idênticos aos das origens. A única diferença é o fim de linha (LF/CRLF, `core.autocrlf=true`), que o commit normaliza.
- Todas as branches, os 32 worktrees anteriores e os 3 stashes estão preservados.

## 2. Pré-cadastro — envio direto pela API oficial

**Modal único "Enviar cadastro"** (reaproveita o `ConfirmDialog` do painel):
- mostra o WhatsApp de destino, a mensagem (texto exato do template) e os botões Cancelar e Confirmar envio;
- também é usado em "Salvar e enviar cadastro", na criação do pré-cadastro.

**Ao confirmar:**
1. salva os dados pendentes;
2. reserva o envio e gera um link novo, revogando o anterior;
3. envia uma única vez pela API oficial (`sendTemplate`, a mesma do financeiro e do convite de assinatura);
4. grava o resultado.

**Resultados possíveis:**
- **aceito**: a Meta devolveu o identificador da mensagem;
- **falha**: a Meta recusou e nada foi entregue;
- **incerto**: sem resposta conclusiva. Nunca é reenviado automaticamente; um novo envio só sai com confirmação explícita no próprio modal, depois de conferir com o cliente.

**Proteção contra duplicidade:**
- cada abertura do modal gera um `request_id`; o mesmo pedido nunca dispara duas mensagens;
- só um envio por cliente pode estar em andamento;
- os botões ficam travados durante o envio.

**O que continua igual:** validade de 72 h, uso único, revogação, token guardado só como hash, nenhum dado comercial, auditoria de início e de resultado.

**Consumo:** nenhum cron, fila periódica, polling ou nova tentativa automática.

**Template para a Meta:** `pre_cadastro_link_ir`, com a identidade do Jornal IR ("Jornal Informativo Regional.", número do Jornal IR, sem marca Altnix).
- Variável única: o link. O nome não vai no template, porque a identificação provisória é interna.
- Foi reunido com os templates financeiros pendentes em `docs/operacao/whatsapp-templates-meta-pacote-submissao-20261128.md` §7–8.
- Sem `WHATSAPP_TEMPLATE_PRE_REGISTRATION`, o botão explica que o template aguarda aprovação e nada é enviado.

**Arquivos e testes:**
- Migration: `20261215101000_client_pre_registration_whatsapp.sql`, com rollback.
- Código: `pre-cadastro/actions.ts` (`sendPreRegistrationWhatsappAction`), `PreRegistrationSendDialog.tsx`, painel e formulário. O `ConfirmDialog` ganhou `busy`, opcional e compatível.
- O caminho manual via `wa.me` foi removido.

## 3. Assinatura eletrônica

- **"1º a assinar assume a caixa CONTRATANTE": já estava corrigido** no código em produção (`3a3f1d01`, 03/12/2026, na base `5964493a`).
  - A vaga vem da **função** definida no convite (`contratante-N`, `testemunha-N`) e da ordem de **cadastro** dentro da função, nunca da ordem de assinatura.
  - Testemunha nunca ocupa o bloco do contratante; um segundo contratante não ocupa o do primeiro.
  - Vaga já assinada ou não prevista vira folha complementar, com evidências próprias.
  - A CONTRATADA assina antes, pela empresa.
  - Rubricas, hashes, QR e auditoria são preservados (`external-signature-placement`, `company-signature-*`: aprovados).
  - Não reconstruí nada.
- **Limite que permanece, documentos antigos sem âncora do padrão documental:**
  - só o primeiro contratante usa a caixa reservada, e só se assinar primeiro; caso contrário, recebe folha complementar;
  - a identificação nunca fica errada, só o lugar;
  - não alterei esse caso: não há marca no PDF que prove que a caixa ainda está livre, e um carimbo duplicado seria pior.
- **Código de verificação inválido ia para o login da equipe: corrigido.**
  - Causa: as páginas públicas chamavam `notFound()`, e o 404 geral do painel redireciona visitantes sem sessão para `/login`.
  - Correção: `not-found.tsx` público próprio em cada rota por link (verificar-contrato, assinar-contrato, assinar-contrato-comercial, complementar-cadastro, pré-cadastro, pagamento, recibo), com mensagem adequada, sem consulta ao banco e sem link para o painel.
  - Conferido no Chrome headless (390×844) com servidor local e variáveis fictícias: cada rota mostra a sua mensagem e nenhuma abre o login.
  - O 404 do painel continua igual.
- **OTP por e-mail e verificação: configurações conferidas, nada alterado.** Supabase Auth de produção, só leitura:

  | Item | Situação | Efeito |
  |---|---|---|
  | Modelos de e-mail com `{{ .Token }}` | **ausente** (magic link e confirmação) | o assinante recebe link, **não o código**: o fluxo de assinatura não fecha |
  | SMTP próprio | **não configurado** | limite do Supabase de **2 e-mails/hora** no projeto inteiro |
  | Tamanho do código | 8 dígitos, validade de 1 h | o assinador aceita 6–8 dígitos: compatível |
  | Cadastro por e-mail | permitido (`disable_signup=false`) | necessário para `signInWithOtp` |
  | `SIGNATURE_VERIFICATION_SECRET` / `_BASE_URL` | **ausentes** no último registro verificado na Vercel (STATUS) | sem elas a finalização da assinatura falha. Não foi possível reconferir: o token local não tem acesso ao projeto (403) e o vínculo `.vercel` local está inválido; não o refiz |

## 4. Contratos e integração financeira

- **"Contrato já existente (antigo)", compatibilidade revisada.** Todo o código que lê `formalization` foi conferido nos dois repositórios.
  - **Cobrança:** a ativação de assinaturas e a geração de títulos não dependem da formalização (ativação manual, `assinaturas_ativar`), então o contrato antigo cobra normalmente.
  - **Condições:** `commercial_save_package_terms` só bloqueia `waived`; contrato antigo continua editável, sem mudança de regra.
  - **Informativo:** aceita e exibe (seção 3.1 do relatório anterior).
  - **Platform:** recebe a visão já processada pelo Informativo, sem o campo, e não é afetado.
- **Vincular cliente existente quando autorizado, sem duplicidade.**
  - Antes, a reserva por (conta, documento) ficava presa no primeiro modo usado (criar ou vincular).
  - Agora (Informativo, migration `20261215140000`), a rota libera a reserva **somente** quando o Jornal IR prova que nada aconteceu: documento já existente na criação; fora do escopo ou inválido no vínculo.
  - Reserva concluída, com âncora, nunca é liberada, e nada é apagado.
  - A tela então mostra **"Vincular cadastro existente"** só para aquele documento.
  - O servidor continua conferindo liberação para o Informativo, permissão do usuário e duplicidade de ficha.
  - Resultado incerto ("unavailable") nunca libera a reserva.
  - Para administradores, a descoberta automática continua vinculando o que o Jornal IR liberou.
- **Rotina financeira (`20261215120000`): revisão encontrou duas lacunas e corrigiu antes de integrar.** A rotina só chama a Vercel quando há:
  - vínculo de serviço habilitado;
  - título aberto ou parcial;
  - evento pendente na fila de saída;
  - **recibo dos últimos 3 dias ainda sem aviso** (título quitado não fica em aberto; lacuna corrigida);
  - **aviso ao cliente pendente com tentativas** (lacuna corrigida);
  - **Telegram com falha dentro do limite**.

  As colunas usadas foram conferidas no catálogo de produção. O job (ativo em produção), a agenda, o Vault e as chaves não foram alterados, e nenhuma rotina nova foi criada.

## 5. Testes (somente os necessários; dados fictícios; ambientes descartáveis)

| Verificação | Resultado |
|---|---|
| SQL pré-cadastro + envio oficial + contrato antigo (PG 18 descartável) | **111/111** (84 anteriores + 27 do envio) |
| Rollbacks em ordem inversa (110000 → 101000 → 100000) | OK; clientes e histórico de envio preservados |
| SQL rotina financeira só com trabalho | **15/15** |
| SQL liberação de reserva do Informativo (com rollback) | **10/10** |
| `tsc` integração: `apps/sistema` e `apps/site` | 0 erros |
| `tsc` Informativo `dashboard-next` | 0 erros |
| Testes ligados às mudanças, na integração (27 arquivos, 205 casos) | 204 aprovados, 1 falha **pré-existente** (abaixo) |
| Novos: `client-pre-registration` (7), `public-link-not-found` (2) | todos aprovados |
| Informativo `scripts/test-jornalir-*` (8) | 8/8 |
| Páginas públicas no navegador (Chrome headless, celular) | mensagem pública, sem login, sem rolagem horizontal |

**Os "4 não aprovados" do relatório anterior são duas coisas diferentes.** A suíte do Jornal IR tinha 1265 casos: 1261 aprovados, 2 falhas e 2 ignorados.
- **2 falhas pré-existentes:** falham igual na base `5964493a`, sem nenhuma alteração local:
  - `commercial-contract-templates-v3` (qualificação institucional: argumento indefinido no teste);
  - `financeiro-notificacoes-20261202` (frase obrigatória na mensagem de atraso).
- **2 ignorados de propósito (`# SKIP`):** testes de fonte TTF do DANFSe que só rodam com uma fonte livre instalada; esta máquina não tem.
- **Não executados por falta de ferramenta (Informativo):** `test-device-credentials-reactivation-sql` e `test-platform-admin-sql` (pglite ausente), `test-media-replacement-ui-browser` (pacote playwright ausente).
- **Falha pré-existente no Informativo:** `test-client-media-filters` (tela `clients/[clientId]`, não alterada).

## 6. Migrations — ordem de aplicação (nenhuma aplicada)

**Jornal IR.** Já em produção: `20261208`, `20261209`, `20261211`.

| Ordem | Migration | Lote | Depende de | Observação |
|---|---|---|---|---|
| (opcional) | `20261207100000_portal_revalidate_on_article_status` | lote | Vault | só com o segredo do portal |
| 1 | `20261210100000_social_scheduling_instagram_advance` | lote | — | antes do deploy das redes |
| 2 | `20261212100000_bell_private_signals` | lote | — | nasce desligada |
| 3 | `20261213100000_cron_log_retention` | lote | — | job desativado |
| 4 | `20261214100000_agenda_tv_broadcast_signals` | lote | 2 | nasce desligada |
| 5 | `20261215100000_client_pre_registration` | pré-cadastro | — | antes do deploy das telas |
| 6 | `20261215101000_client_pre_registration_whatsapp` | pré-cadastro | 5 | antes do deploy do envio |
| 7 | `20261215110000_commercial_legacy_contract` | contrato antigo | — | antes de usar o botão |
| 8 | `20261215120000_altnix_service_finance_cron_work_gate` | financeiro | — | independente; só reduz chamadas |

**Informativo:** `20261215140000_jornalir_cadastro_intent_release`, antes do deploy da tela de cadastro. Sem ela, a rota segue como antes (a liberação não acontece e o vínculo explícito não aparece).

Todas têm rollback em `supabase/rollback/`.

## 7. Configurações externas necessárias (nenhuma feita)

1. **Meta:** submeter os templates da tabela única (`pacote-submissao` §8), incluindo `pre_cadastro_link_ir`. Ao aprovar, preencher as variáveis correspondentes.
2. **Supabase Auth (Jornal IR):**
   - colocar `{{ .Token }}` no modelo de e-mail usado pelo `signInWithOtp` (Magic Link);
   - configurar um SMTP próprio, porque o limite atual é de 2 e-mails por hora.
3. **Vercel `jornalir-sistema`:**
   - criar `SIGNATURE_VERIFICATION_SECRET` (≥ 32 caracteres) e `SIGNATURE_VERIFICATION_BASE_URL` (HTTPS);
   - opcionais da assinatura: e-mail final, Telegram de contratos, backup R2 e `WHATSAPP_SIGNATURE_INVITE_TEMPLATE`, já listadas no STATUS.
4. **Vercel CLI local:** o vínculo `.vercel` em `jornalir-integracao-20261127` não carrega mais o projeto, e o token local recebe 403. Isso só afeta conferências locais; não refiz o vínculo.

## 8. Pendências reais

1. **[A]** Publicação agrupada (seção 9).
2. **[P]** Configurações externas (seção 7). Sem os itens 2 e 3, **nenhuma assinatura eletrônica fecha em produção**.
3. **[P]** Aprovação na Meta dos templates. Até lá, o envio do pré-cadastro fica indisponível com aviso claro, e o link pode ser reenviado depois.
4. **[L]** Conferência visual da página pública do pré-cadastro com link válido, em celular real, na homologação.
5. **[L]** Duas falhas pré-existentes na suíte do Jornal IR e uma no Informativo. Ficam fora do escopo e não foram corrigidas.
6. **[P]** Assinatura em documento antigo, sem âncora: aceitar o limite (folha complementar quando o contratante não assina primeiro) ou planejar uma melhoria futura com marcação no PDF.

## 9. Roteiro consolidado de publicação (quando autorizado; cada etapa com sua própria decisão)

1. **Informativo** (`informativo-cadastro-unico-20261206`):
   - migration `20261215140000`;
   - deploy do painel.

   Precisa vir **antes** do Jornal IR por dois motivos: o validador antigo do Informativo rejeita `formalization: "legacy"`, e a tela de cadastro depende da migration.
2. **Jornal IR, banco:** migrations 1 a 8 da seção 6, uma a uma, cada uma conferida no catálogo.
3. **Jornal IR, deploy único do IR Controle** a partir de `integracao/final-20261206`, depois de commits por lote (a pedido) que preservem as origens. O portal (`apps/site`) segue a sequência de `CONSOLIDACAO-LOCAL-LOTE-20261206.md`.
4. **Configurações externas** (seção 7), conforme a decisão de ativar cada recurso. Nada liga sozinho.
5. **Homologação** (seção 10).
6. **Rollback:**
   - reverter os deploys;
   - rodar os rollbacks SQL em ordem inversa, só se necessário. O do contrato antigo exige 0 pacotes `legacy`.

## 10. Roteiro único de homologação (dados fictícios; números da própria equipe)

1. Seção 10 de `FINALIZACAO-INTEGRACAO-CADASTRO-20261206.md` (cadastro único, pré-cadastro, contrato antigo).
2. **Envio do pré-cadastro, com o template aprovado:**
   - "Enviar cadastro" mostra o destino e a mensagem;
   - Cancelar não envia nada;
   - Confirmar envia uma única vez, mesmo com duplo clique;
   - a ficha mostra "Enviado (aceito pela Meta)".
3. **Reenviar link:** o link anterior abre "Link indisponível" e o novo funciona.
4. **Links inválidos:** código de verificação adulterado e links de assinatura, pagamento e recibo inválidos mostram a mensagem pública, nunca o login.
5. **Assinatura com dois contratantes e uma testemunha cadastrados nessa ordem:**
   - a testemunha assina primeiro e fica como TESTEMUNHA;
   - cada contratante fica na sua vaga;
   - o código chega por e-mail (depois da configuração da seção 7) e o QR verifica.
6. **Informativo:**
   - crie um cliente com o CPF de um cadastro do Jornal IR liberado e não vinculado: aparece "Vincular cadastro existente";
   - vincule: a ficha oficial abre, sem duplicar;
   - com um CPF não liberado, aparece a recusa e "Cadastro completo".
7. **Rotina financeira (somente leitura):** `select public.altnix_service_finance_has_work();` devolve `false` sem operação real, e o job continua com o mesmo estado.

## 11. Consumo

- **Envio do pré-cadastro:** 1 chamada à Meta por confirmação, sem repetição automática.
- **Páginas públicas inválidas:** menos trabalho que antes. Não há mais consulta de sessão nem redirecionamento.
- **Informativo:** a liberação da reserva é 1 chamada RPC, só em recusa definitiva.
- **Rotina financeira:** 0 chamadas à Vercel sem trabalho (hoje, 30 por mês sem nada a processar). Com trabalho real, até 1 por dia.
- Nenhum build de produção foi gerado. Houve uma única execução do servidor de desenvolvimento local, para o teste das páginas públicas, e os artefatos foram removidos.

## Atualização 13/12/2026 — templates e pré-cadastro por WhatsApp

- **Aprovados e configurados em Production (`jornalir-sistema`) e nos `.env.local`:** `WHATSAPP_TEMPLATE_PRE_REGISTRATION=pre_cadastro_link_ir` (pt_BR, Utilidade) e `WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE=recibo_disponivel_ir`. O segundo habilita apenas o **aviso manual de recibo**; o despacho automático segue desligado (exige `WHATSAPP_AUTOMATIC_FINANCE_ENABLED`, classificação dos títulos de teste, data de início e, para recibo, `WHATSAPP_RECEIPT_PORTAL_READY=true` — nenhuma dessas variáveis foi definida).
- **Submetidos e em análise na última conferência (NÃO habilitados; sem variável, o evento continua desligado):** `nova_cobranca_ir`, `lembrete_vencimento_ir`, `cobranca_em_atraso_ir`, `aviso_suspensao_ir`, `servico_suspenso_ir`, `servico_restabelecido_ir`, `convite_assinatura_ir`, `vencimento_assinatura_ir`. Ao serem aprovados: informar o nome em `WHATSAPP_TEMPLATE_NEW_OBLIGATION`, `..._DUE_SOON`, `..._OVERDUE`, `..._SUSPENSION_NOTICE`, `..._SERVICE_SUSPENDED`, `..._SERVICE_RESTORED` (os dois de assinatura ainda não têm evento no catálogo).
- **Textos aprovados × prévias do sistema:** a credencial `WHATSAPP_TOKEN` não consegue localizar a conta WhatsApp Business (o nó do número não expõe o ID da conta e o `debug_token` não lista alvos), então os corpos aprovados **não puderam ser lidos pela API**. As prévias em `whatsappTemplates.ts` permanecem as propostas submetidas, sem alteração e sem texto inventado. Para sincronizar: informar o ID da conta (WABA) ou colar os textos aprovados; a consulta é somente leitura (`GET /<WABA>/message_templates`).
- **Preservado:** quantidade e ordem dos parâmetros, envio manual com confirmação, idempotência e proteção contra reenvio; sem botões nos modelos. Teste `phone-mask-and-db-errors.test.ts` cobre contagem/ordem de parâmetros e o desligamento dos eventos sem aprovação.
- **Perfil do número na Meta:** não alterado neste pacote.

## Atualização 14/12/2026 — dez templates aprovados e prévias sincronizadas (corrige a nota de 13/12)

- **Correção:** a nota de 13/12 dizia que oito modelos estavam "em análise" e que os textos não podiam ser lidos. Em 14/12, com o ID da conta WhatsApp Business (`1030840182915320`), a API da Meta confirmou **os dez templates `_ir` APROVADOS** (pt_BR, Utilidade, parâmetros posicionais, cabeçalho só texto sem variável, rodapé "Mensagem automática. Este canal não recebe respostas.", **sem botões**). A conta tem 24 templates aprovados no total; os antigos usados pelo sistema (`fatura_disponivel`, `confirmacao_pagamento_ir`) foram preservados.
- **Prévias sincronizadas** (`whatsappTemplates.ts`, modal do pré-cadastro e painel de Avisos): cabeçalho, corpo e rodapé aprovados; a ordem e a quantidade dos parâmetros não mudaram (nova cobrança/lembrete/atraso 4, suspensão 5, recibo 4, suspenso/restabelecido 1, pré-cadastro 1, convite de assinatura 3, vencimento de assinatura 3). `SIGNATURE_AND_SUBSCRIPTION_TEMPLATES` guarda os dois de assinatura.
- **Uso único do link de pré-cadastro (comportamento real):** o link vale 72 horas e só é consumido quando o cliente **envia** o cadastro com sucesso (`submit_client_pre_registration` marca o token `completed`); validação com erro não consome, e uma nova emissão revoga o anterior. O texto aprovado da Meta diz apenas "válido por 72 horas"; a página pública agora diz que o link "deixa de funcionar assim que o cadastro for enviado".
- **Variáveis configuradas em Production (sensíveis), `.env.local` oficial e do worktree e cofre `sistema.env.dpapi` (39 → 48 chaves):** `WHATSAPP_TEMPLATE_NEW_OBLIGATION=nova_cobranca_ir`, `_DUE_SOON=lembrete_vencimento_ir`, `_OVERDUE=cobranca_em_atraso_ir`, `_SUSPENSION_NOTICE=aviso_suspensao_ir`, `_SERVICE_SUSPENDED=servico_suspenso_ir`, `_SERVICE_RESTORED=servico_restabelecido_ir`, `WHATSAPP_SIGNATURE_INVITE_TEMPLATE=convite_assinatura_ir`, `WHATSAPP_DUE_REMINDER_TEMPLATE=vencimento_assinatura_ir` (+ `SIGNATURE_EMAIL_FROM`, ver doc Brevo). Só valem a partir do próximo deployment.
- **Rotinas automáticas continuam desligadas:** o despacho automático exige `WHATSAPP_AUTOMATIC_FINANCE_ENABLED`, classificação dos títulos de teste, data de início e (recibo) `WHATSAPP_RECEIPT_PORTAL_READY` — nenhuma existe; o aviso automático de vencimento de assinatura exige `WHATSAPP_DUE_REMINDER_SEND_ENABLED=true` (inexistente). Efeito visível após o deploy: o convite de assinatura por WhatsApp (ação **manual**, com confirmação) passa a ser oferecido no contrato.
- **Token do WhatsApp:** pendência de **rotação preventiva** (trecho exposto em diagnóstico em 14/12); ver `docs/BREVO-MIGRACAO-20261212.md`.

## Assinatura eletrônica — verificação pública e dependências (14/12/2026)

- **`SIGNATURE_VERIFICATION_SECRET` / `SIGNATURE_VERIFICATION_BASE_URL`:** não existiam em nenhum lugar (Vercel, `.env.local`, cofre) e **não há nenhum aceite assinado** (convites, solicitações e assinados: 0 nas quatro tabelas), portanto nenhum QR/código anterior depende de um segredo antigo. Criados em Production (sensíveis), nos `.env.local` e no cofre `sistema.env.dpapi` (48 → 50 chaves; cópia `.bak-20261214b`): segredo aleatório de 96 caracteres hex (≥ 32) e base `https://controle.altnix.com.br` (rota pública `/verificar-contrato/<código>`, que responde 404 próprio, sem login, para código inválido). Conferido o ciclo do código (criar → decodificar → adulterado rejeitado) com os valores locais. **Não trocar o segredo depois do primeiro contrato assinado:** invalidaria os QR já impressos nos PDFs. Vale só a partir do próximo deployment.
- **Modelos do Supabase Auth (Jornal IR):** `magic_link` e `confirmation` em português, com `{{ .Token }}` e `{{ .ConfirmationURL }}`; `recovery` e `invite` intactos. OTP de 8 dígitos / 1 h, cadastro por e-mail permitido, SMTP Brevo, 30 e-mails/h, `site_url` e redirects preservados.
- **Ainda ausentes e opcionais para assinar:** Prova Google (`NEXT_PUBLIC_GOOGLE_SIGNATURE_CLIENT_ID`, `SIGNATURE_GOOGLE_NONCE_SECRET` — o recurso fica oculto sem elas) e Telegram interno de contratos (`CONTRACTS_TELEGRAM_BOT_TOKEN`/`_CHAT_ID`).
- **Entrega do PDF final por e-mail:** `SIGNATURE_DELIVERY_ENABLED` não existe (desligada) — o cliente assina, mas o envio do PDF final não sai até a homologação.
- **Liberar a publicidade depois de assinado não é automático:** a autorização operacional ao Informativo é uma decisão do proprietário (`authorizeAltnixServiceAction`) e hoje está **bloqueada por configuração**: `JORNALIR_SERVICE_AUTH_WRITE_ENABLED=false` (e o mesmo flag/segredo `JORNALIR_SERVICE_AUTH_WRITE_SECRET` precisam existir e coincidir no Informativo), além de `ALTNIX_CLIENT_SYNC_ENABLED`/`ALTNIX_CLIENT_WRITE_ENABLED=false` e `JORNALIR_SERVICE_FINANCE_WORKER_ENABLED=false`. Ligar é decisão separada, com homologação do vínculo serviço↔campanha.