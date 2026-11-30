# Consolidação final de ajustes — Jornal IR, Informativo e Platform (29/11/2026)

**Estado: TUDO LOCAL.** Nenhum push, merge remoto, publicação, migration em produção, automação ativada, cobrança, envio real,
GitHub Actions ou build remoto. Script de classificação do R$ 5,00 **não executado**. NovaStar/ALT-CPU-001 intocados.
Desligado por padrão: bot financeiro, avisos de solicitações, consulta de contratos/Platform, App Links.

## Branches e commits (locais, empilhadas)

**Jornal IR** — worktree `C:/JornalIR-worktrees/jornalir-integracao-20261127` (cada branch parte da anterior; integrar nesta ordem):

| # | Branch | Commit | Conteúdo |
|---|---|---|---|
| 1 | `feat/contratos-comerciais-voltar-20261129` | `b417b430` | módulo de contratos comerciais (encerrado; inalterado nesta rodada) |
| 2 | `feat/telegram-financeiro-notificacoes-20261129` | `b0a95978` | itens 5 e 6 |
| 3 | `feat/deep-links-ir-controle-20261129` | `69262be5` | item 7 (servidor) |
| 4 | `feat/disponibilidade-cadastral-sistemas-20261129` | `2d69e67a` | item 4 |
| 5 | `feat/contratos-externos-centralizados-20261129` | `73399900` + docs | item 3 + documentação |

**App IR Controle** — worktree `C:/JornalIR-worktrees/ir-controle-app-links-20261129`, `feat/ir-controle-app-links-20261129` (`039382cc`, a partir da release v002 `c3582812`): manifest com App Links. **Sem build/APK.**

**Informativo:** `C:/JornalIR-worktrees/informativo-relatorio-20261129` → `feat/relatorio-comprovacao-20261129` (`6cf31a2b`, item 1);
`C:/JornalIR-worktrees/informativo-financeiro-20261127` → `fix/financeiro-individual-20261129` (`8ef98db6` sobre `13c8f755`, item 2).
O checkout principal do Informativo (`dev/main-novastar-20261127`, trabalho NovaStar não commitado) **não foi tocado**.

## 1. Relatório documental de exibições (Informativo)

- Impressão reescrita: logo do Informativo Regional, cabeçalho compacto, título "Relatório de comprovação de exibições" com a finalidade documental,
  dados do cliente (nome e documento), período, data/hora de geração, total do período, **agrupamento por mídia** com dia, horário, tela, playlist e ID da prova
  de cada exibição e **total da mídia ao final do grupo**; rodapé explicando o ID da prova (mecanismo de verificação existente, preservado).
- Só usa os eventos já registrados (`screen_media_playback_events`); eventos repetidos contam uma vez; nada é estimado. Dia civil em America/Sao_Paulo.
- **Páginas em branco corrigidas:** a regra antiga escondia o resto da página por `visibility:hidden` (continuava ocupando altura); agora os demais filhos de `<body>`
  ficam `display:none` durante a impressão. Margens e cabeçalho reduzidos. Numeração "Página X de Y" via `@page` (exige Chromium ≥ 131; em navegador antigo some o número, sem quebrar).
- Tela: filtros fixos na rolagem (`position: sticky`, estático dentro do modal), **X** para limpar Início (volta a hoje) e Fim (volta a "só o dia do Início").
- Filtros e contadores conferidos: contadores de mídia derivam do mesmo conjunto filtrado; sem divergência encontrada.

## 2. Financeiro individual do Informativo

- **Causa da falha de consulta ao Jornal IR:** a rota `finance-reconciliation?view=central` devolvia `centralFinance`, mas o painel (`CentralFinancePanel`) exige
  `overview` e `receiptsEnabled`; sem eles toda resposta virava "Não foi possível consultar o Jornal IR". O commit anterior importou `projectFinanceOverview` e
  `portalReceiptEnabled` sem usar. Corrigido na rota (mesma consulta existente, sem polling, sem chamada nova) + teste de contrato.
- O painel já traz cards compactos, contratos e serviços com situação, cobranças e vencimentos, histórico de pagamentos, recibos e cobranças avulsas em lista própria,
  nas classes visuais do próprio Informativo; com os dados chegando passa a aparecer. **O Jornal IR segue como autoridade financeira.**

## 3. Contratos externos centralizados (Jornal IR)

- Já existia: contrato **institucional** "redigido externamente" com upload do PDF (`externallyDrafted`). **Comercial não tinha** equivalente.
- Novo: `external_contract_records` (migration `20261201140000`) para comercial e institucional: forma (assinador próprio, Gov.br, cartório, documento externo), data de assinatura
  (não futura), vigência, partes, PDF original no bucket privado `contract-documents`, SHA-256, tamanho. **Append-only** (trigger impede UPDATE/DELETE); correção cria novo registro e marca o anterior como substituído (histórico).
- Tela na venda: "Contrato assinado fora do sistema" (registrar, corrigir, abrir PDF por link assinado de 60 s), com a permissão `publicidade/contratos_preparar`.
- Consulta para Informativo e Platform: `GET /api/integrations/altnix/contracts?system=…&client=…` (somente leitura, segredo e flag por sistema, só clientes disponibilizados ao sistema, **sem PDF nem caminho**, com `manageUrl` para o gerenciamento no Jornal IR sujeito a login/permissões).
- Platform: `origin_system='altnix_platform'` + `origin_reference` preparam o vínculo com contratos manuais existentes **sem copiar, mover, sobrescrever ou apagar** nada. Empresas independentes do Platform não são tocadas.
- **Não feito:** a interface de consulta nos próprios Informativo/Platform (a API está pronta); o registro de contrato **institucional** pela tela do Jornal IR (a tabela e o RPC já suportam; a tela atual de contratos institucionais continua com seu painel de documentos); nenhum documento real foi migrado.

## 4. Disponibilidade cadastral por sistema (Jornal IR)

- Informativo: `client_digital_export_permissions` reaproveitada, inalterada. Platform: **não havia** autorização específica; criada `client_platform_export_permissions` (migration `20261201130000`) com o mesmo desenho e `set_client_platform_export_permission` (admin/owner).
- Seleção independente na ficha do cliente ("Serviços digitais vinculados": Altnix Informativo e Altnix Platform); o mesmo CPF/CNPJ pode estar nos dois. Habilitar só marca a disponibilidade; **não cria contrato, cobrança, licença, usuário nem ativa serviço**; desabilitar só grava `enabled=false` (nada é apagado; FK `restrict`).
- Servidor: rota nova `GET /api/integrations/altnix/platform-clients` (segredo `ALTNIX_PLATFORM_CLIENT_SYNC_SECRET`, flag `ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED`, só clientes ativos autorizados ao Platform). A rota do Informativo ficou **idêntica**.
- **Não feito:** o consumo no Platform (tela/sincronização que chama a rota nova).

## 5. Bot financeiro do Telegram

- Eventos: vencido, pagamento parcial, pagamento integral, serviço suspenso por inadimplência, serviço restabelecido. Cada mensagem traz cliente, competência (do campo `competency_date`; sem ele diz **"não cadastrada"**, nunca deduz de vencimento/pagamento), serviço (alocação real do título; sem ela "Serviço não identificado"), valor, vencimento, data/hora da confirmação, forma de pagamento, saldo restante (parcial) e link do título no IR Controle.
- Gatilhos **reaproveitados**: pagamento confirmado → webhook oficial do Asaas (após a baixa local; parcial x integral pelo saldo real); vencidos, suspensão e restabelecimento → a rotina diária já existente (`/api/cron/altnix-service-finance`). **Nenhum novo webhook, cron ou polling.**
- Proteções: título de teste classificado não notifica; reserva idempotente ANTES do envio (`finance_telegram_dispatches`, chave por cobrança/título/evento); 4xx = falha definitiva (até 3 tentativas), 5xx/timeout = incerto (nunca reenviado às cegas); vencidos só da janela de 1–3 dias; suspensões só das últimas 48 h; nunca lança nem altera o resultado financeiro.
- Variáveis (vazias, desligado): `FINANCE_TELEGRAM_BOT_TOKEN`, `FINANCE_TELEGRAM_CHAT_ID`, `FINANCE_TELEGRAM_ENABLED=false` em `apps/sistema/.env.example` **e** no `apps/sistema/.env.local` local do proprietário (acrescentadas ao final; credenciais existentes preservadas). O bot **não foi criado** e nenhuma credencial real foi configurada.

## 6. Avisos de solicitações comerciais do portal

- Mecanismo existente: `site_interest_requests` (tipos assinatura, publicidade, combinada). "Solicitação de serviços" **não tem tipo próprio** hoje; é a solicitação de publicidade com serviços selecionados e a mensagem diz "Interesse em publicidade / solicitação de serviços".
- Novo (migration `20261201120000`): gatilho no INSERT real → cria o aviso no **sininho** (`admin_notifications`, novo `kind='site_request'`, com contador de não lidas, marcação individual/geral, histórico e RLS já existentes; duplicidade impedida por `event_key`) e enfileira o aviso ao grupo **Agenda e Pauta**.
- Envio pelo bot da agenda, dentro da rota do pg_cron **existente** (`invoke_agenda_telegram_cron` passa a considerar "aviso pendente"); **sem novo cron**. Mensagem: tipo, cliente, cidade, origem, data/hora e link da lista de solicitações. Desligado por `SITE_REQUEST_TELEGRAM_ENABLED=false`.
- Falha do aviso nunca impede nem desfaz a solicitação do visitante (bloco protegido; testado).

## 7. Abertura dos links

- Constatado: o app IR Controle (`com.jornalir.controle`, WebView Capacitor com `@capacitor/app` já instalado) **não tinha** App Links nem assetlinks.
- Preparado: os links enviados (Telegram/sininho) são HTTPS comuns `https://controle.altnix.com.br/sistema/...`. Android: intent-filter `autoVerify` no manifest (branch do app, **sem build**) + `AppLinkNavigator` no sistema, que navega pelo evento `appUrlOpen` só para host e caminhos permitidos (`/sistema/…`, `/agenda`, sem `//`, `..`, porta ou credenciais) e **passa pelo login normal**. iOS e computador: abrem no navegador/sistema. Sem esquema de URL paralelo.
- `/.well-known/assetlinks.json` é gerado de `IR_CONTROLE_ANDROID_CERT_SHA256`; **vazio = 404** (nunca impressão fictícia) e o Android abre o navegador.
- Para valer em campo: informar o SHA-256 do certificado de assinatura do APK, publicar o sistema e **gerar/assinar o novo APK (fora desta rodada)**, com `versionCode` novo e canal de OTA; só então o `autoVerify` passa a abrir o app.

## 8. Conferências complementares

- Alertas do Telegram: conferidos **apenas pelo código e pelas migrations** (cron `agenda-telegram-reminders` com reserva UNIQUE e execução condicionada a trabalho pendente). Não há acesso nem autorização para ler os registros de produção nesta rodada; a conferência com `agenda_telegram_delivery` de produção fica pendente.
- Responsividade em 390 px: **não verificada visualmente** (sem sessão autenticada nem dados). Os componentes novos usam as mesmas classes responsivas existentes (`form-grid` auto-fit, `report-filters` com regras de 390 px já existentes).
- Nenhum teste anterior foi repetido sem necessidade, exceto as asserções SQL dos módulos encadeados (todas OK).

## 9. Identidade comercial

Apenas documentada em `docs/IDENTIDADE-COMERCIAL-PROPOSTAS-20261129.md` (Vitrinix e inFormare, não aprovadas). Nada alterado.

## Testes realizados

- Jornal IR: `tsc` limpo; **1034 testes TypeScript do sistema: 1031 passam, 2 ignorados, 1 falha preexistente e não relacionada** (`usuarios-modal-cadastro-compacto` depende do diretório de execução; passa na raiz). Novos: `finance-telegram` (7), `site-request-telegram` (5), `ir-controle-deep-links` (3), `platform-clients-availability` (5), `external-contracts` (7). Ajustado um teste existente (assinatura de `setClientDigitalExportAction`).
- SQL em banco local completo, cada arquivo em transação com ROLLBACK, todos OK: `telegram-notifications-assertions`, `client-platform-availability-assertions`, `external-contract-registry-assertions` e, reexecutados, os de condições, modelos v2 e dispensa.
- Informativo: `tsc` limpo; `delivery-report-groups` (3) e `finance-central-route-contract` (1).
- Supabase local foi iniciado só para os testes e parado.

## Migrations novas (todas locais, NÃO aplicadas) — ordem

`20261130100000` → `20261130110000` → `20261201100000` (já documentadas) → **`20261201110000_finance_telegram_bot`** → **`20261201120000_site_request_notifications`** → **`20261201130000_client_platform_availability`** → **`20261201140000_external_contract_registry`**.
(`…120000` redefine `invoke_agenda_telegram_cron`; `…140000` depende de `…130000`.)

## Configurações pendentes

`FINANCE_TELEGRAM_*` (criar o bot e informar token/chat) · `SITE_REQUEST_TELEGRAM_ENABLED` (+ bot/grupo da agenda já existentes) · `IR_CONTROLE_ANDROID_CERT_SHA256` · `ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED/SECRET` (e segredo equivalente no Platform) · ativação da suspensão por inadimplência dos painéis LED (documento de condições, seção 6).

## Limitações de homologação

Nada foi visto numa sessão autenticada: relatório impresso, painel financeiro do Informativo, painel de contrato externo, ficha com as duas seleções e responsividade em 390 px precisam de verificação visual com dados reais. Telegram, Asaas e App Links não foram exercitados contra serviços reais.

## Pendências efetivas para publicação

1. Aplicar as migrations acima no Jornal IR, na ordem, **antes** de publicar o código (rotas e painéis novos dependem delas; sem elas os painéis degradam e a emissão de condições fica bloqueada).
2. Publicar Jornal IR → Informativo → Platform; integrar as branches empilhadas na ordem da tabela.
3. Criar o bot financeiro e preencher as variáveis; decidir o momento de ligar cada flag.
4. Gerar/assinar o novo APK do IR Controle com o manifest preparado e configurar o fingerprint (decisão e geração separadas).
5. Construir o consumo no Informativo/Platform da API de contratos e, no Platform, do cadastro por sistema; decidir o tratamento dos contratos manuais do Platform (vínculo, nunca migração automática).
6. Aprovação jurídica e ativação dos 7 modelos; ativar a suspensão LED; executar (ou não) a classificação do R$ 5,00.
7. Auditoria geral consolidada, a ser feita antes da autorização de publicação (conforme combinado).
