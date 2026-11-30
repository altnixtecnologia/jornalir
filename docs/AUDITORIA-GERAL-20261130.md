# Auditoria geral consolidada — Jornal IR, Informativo e Platform (30/11/2026)

**Estado: SOMENTE LOCAL. Publicação NÃO autorizada.** Sem push, deploy, merge remoto, migration/SQL de alteração em produção, GitHub Actions, build remoto,
cobrança, pagamento, disparo, ativação de automação ou suspensão, classificação do R$ 5,00, aprovação jurídica ou mudança de nomes comerciais.
Produção foi tocada **somente por leitura** (contagens/existência de objetos via PostgREST e logs da Vercel; nenhum conteúdo, nome ou segredo impresso).

## 1. Branches e commits auditados

| Repositório | Branch de consolidação (local) | Composição |
|---|---|---|
| Jornal IR | `consolidacao/jornalir-auditoria-20261130` | cadeia linear (cada branch contém a anterior, verificado por `merge-base --is-ancestor`): `feat/contratos-comerciais-voltar-20261129` → `feat/telegram-financeiro-notificacoes-20261129` → `feat/deep-links-ir-controle-20261129` → `feat/disponibilidade-cadastral-sistemas-20261129` → `feat/contratos-externos-centralizados-20261129` (`1478f231`), + 1 commit de correção desta auditoria |
| Informativo / Platform | `consolidacao/informativo-auditoria-20261130` (`92e8dd53`+docs) | `fix/financeiro-individual-20261129` + `feat/integracao-sistemas-jornalir-20261130` (fast-forward) + `feat/relatorio-comprovacao-20261129` (merge **sem conflito**) |
| App IR Controle | `feat/ir-controle-app-links-20261129` (`039382cc`), conferida à parte | diff contra a release v002 = **só** +12 linhas no `AndroidManifest.xml` (intent-filter `autoVerify`, host/caminhos do sistema); sem código nativo novo, sem build |

Base de produção do Jornal IR: `origin/solicitacoes-financeiro-contratos-irc-20261031` (a consolidação está 14 commits à frente, 0 atrás). GitHub consultado com `fetch --prune` (somente leitura).
Preservados e não incorporados: branches originais, NovaStar, ALT-CPU-001, NFS-e, 3+8 stashes, as **13 alterações do checkout principal do Informativo** (intocadas; contêm relatórios/scripts que citam credenciais) e o trabalho de NFS-e/Resend do Site-sistema.
Varredura de segredos nos diffs de ambas as consolidações (JWT, tokens do Telegram, `sb_secret_`, chaves privadas): **nenhum**; nenhum `.env` rastreado.

## 2. Problemas encontrados

| # | Gravidade | Problema | Situação |
|---|---|---|---|
| 1 | **Média** | Rolagem horizontal em 390 px: `/sistema/clientes/[id]` (página com 669 px) e `/sistema/notificacoes` (408 px). A barra de ações do cabeçalho era `nowrap`. Preexistente (não causado pelas branches), achado só na verificação visual real. | **Corrigido** (CSS ≤ 640 px: quebra de linha). Reverificado no navegador: 390/390. |
| 2 | Média | Relatório de exibições: filtros fixos cobririam a tabela em 390 px. | **Corrigido** (rodada anterior; fixo só ≥ 901 px). |
| 3 | **Média** | Histórico de migrations **não é reproduzível do zero**: `20261031120000` usa `staff_can_module_action`, criada só em `20261102…`; `20261117193000` tem `do $ begin` (um `$` em vez de `$$`) e arrasta `20261119002405`; `20261122340300` exige pré-condição que não existe em banco vazio. `supabase db reset` para nessa primeira. Em produção essas migrations já foram aplicadas por outro caminho. | **Não corrigido de propósito** (editar migration já aplicada é proibido). Contornado só no ambiente local com aplicação até ponto fixo. Registrado como dívida técnica. As 7 migrations pendentes **não** têm esse defeito. |
| 4 | **Alta (para publicação)** | Dependências de produção: `next 15.5.29` (Jornal IR sistema/site e Informativo) com avisos de DoS (Server Components) e outros; `tar`/`@mapbox/node-pre-gyp`/`canvas` via `pdfjs-dist` (críticos, caminho de extração/instalação); `node-forge`, `undici`, `markdown-it`, `nanoid`, `postcss`, `source-map-js`. `platform-next` (Next 16.3.4): 1 crítico + 2 altos. Totais: Jornal IR 2 críticos/10 altos/26 moderados; Informativo 0/3/1; Platform 1/2/0. | **Aberto, sem atualização indiscriminada.** A correção do `next` exige salto de versão maior com ciclo próprio de testes; recomendada como etapa separada, antes ou logo após a publicação (decisão do proprietário). |
| 5 | Baixa | Testes do Informativo `scripts/test-*-real-pg.mjs`, `test-platform-admin-sql`, `test-media-replacement-ui-browser` precisam do stack Supabase local **do Informativo** (porta 54321 fixa, pglite, navegador); falham neste ambiente. | Ambiente, não defeito. Os scripts são fixos em `127.0.0.1` (não alcançam produção). |
| 6 | Baixa | Funções trigger `SECURITY DEFINER` com `EXECUTE` herdado por `anon` (36); nenhuma é RPC de dados; as RPC públicas intencionais são `search_public_articles`, `submit_site_interest_request_v4` e o pareamento da TV. Nenhuma das 12 funções novas é executável por `anon`. | Preexistente; sem ação. |
| 7 | Baixa (observação) | Tabela de parcelas simulada da venda aparece cortada em 390 px (painel de reestruturação), sem causar rolagem da página. | Preexistente; não alterada. |
| — | Informação | Três testes TS dependem de fim de linha LF (`indexOf('…\n…')`): falham em checkout Windows com `autocrlf`; passam com LF (Vercel/Linux). | Documentado; não é defeito de produto. |

## 3. Segurança e integridade (verificado)

- **Servidor:** todas as rotas novas exigem autenticação própria: consultas entre sistemas por segredo por sistema com comparação em tempo constante, `VERCEL_ENV=production` e flag; Platform por `withPlatformAdmin`; ficha do Informativo por `requireAdmin('finance.view')`, conta principal e cliente ativo vinculado; ações de contrato externo por `checkModuleAction('publicidade','contratos_preparar')` **e** RPC com a mesma checagem; PDF por link assinado de 60 s depois da RLS do usuário.
- **RLS (banco local, schema completo):** 0 tabelas públicas sem RLS; as 6 tabelas novas com RLS ligada, sem acesso de `anon` e sem escrita direta por `authenticated`, exceto os padrões de condições (escrita só admin/proprietário por política + auditoria, testado); 0 funções `SECURITY DEFINER` sem `search_path` fixo.
- **Isolamento:** disponibilidade do Informativo e do Platform independentes (tabelas e segredos distintos); consulta de contratos só devolve clientes habilitados ao sistema; Platform sem cadastro duplicado (cruza por CPF/CNPJ, documento repetido vira "ambíguo").
- **Cadastro único:** índices únicos parciais `clients_cpf_unique` e `clients_cnpj_unique`.
- **Histórico:** `external_contract_records` imutável (trigger bloqueia UPDATE/DELETE; só a substituição é gravada); FKs `restrict`; snapshot de condições imutável após sair do rascunho; pacotes não têm política de DELETE; tabelas de permissão preservam histórico ao desabilitar.
- **Autoridades:** Jornal IR segue como autoridade cadastral/contratual/financeira (Informativo e Platform só leem); contrato permanente do Informativo Regional não é serviço de venda, sem vínculo operacional, nunca suspenso; suspensão só do serviço do débito e só por inadimplência (teste SQL: gravar condições ou mudar padrões não altera a avaliação financeira nem ativa tolerância).
- **Idempotência e duplicidades (SQL):** reserva do Telegram financeiro por cobrança/título/evento (até 3 tentativas só em falha definitiva; incerto nunca reenviado), reserva do aviso de solicitação, `event_key` único no sininho, UNIQUE no Telegram da agenda, índices únicos no WhatsApp ao cliente. Falha do aviso nunca desfaz a solicitação do visitante (testado).

## 4. Consumo da infraestrutura

**Medições comprovadas (leitura em produção):**

- Banco do Jornal IR: `articles` 23.643 · `newspaper_editions` 499 · `audit_events` 915 · `notification_events` 30 · `native_push_deliveries` 23 · `clients` 4 · `receivables` 1 · `commercial_sales` 0 · `billing_webhook_events` 2 · `agenda_events` 16 (**0 com lembrete**) · `agenda_telegram_delivery` 0. Volume financeiro/contratual é mínimo: nenhum risco de crescimento relevante nas tabelas novas (uma linha por evento).
- Banco do Informativo: **`screen_media_playback_events` 833.402 linhas** (única tabela grande; 4 telas; ledger que não pode ser reescrito) · `screen_media_daily_counts` 7.923 · `media_assets` 174 · `playlist_items` 53. Ritmo medido por `delivery_date`: 24–27/11 ≈ 15 mil eventos/dia; 28/11 = 5.951; 29/11 = 5.144 (dia parcial/menos telas). Índices por `(ad_client_id, delivery_date)`, `(screen_id, delivery_date, completed_at)` e `(media_id, delivery_date)` cobrem os relatórios; uma consulta sem filtro de cliente (mínimo global) estourou o tempo limite, o que não ocorre nos relatórios.
- **Vercel:** conta Hobby (equipe única). Os logs de requisição e os custos (`/v1/billing/charges` → 404 "Costs not found") **não retornam dados** nesta conta; portanto **não há medição de invocações de função**. Tudo abaixo sobre invocações é **estimativa a partir do código**, não medição.

**Achados por código (estimativas, rotuladas):**

- pg_cron por minuto (4 jobs): `publish-due-scheduled-articles` e `publish-due-newspaper-editions` rodam **dentro do banco** (sem HTTP/Vercel); `edition-materias-worker` e `agenda-telegram-reminders` só chamam a Vercel quando há trabalho pendente (otimização de 28/11 **preservada**). A migration `…120000` só acrescenta um `EXISTS` sobre índice parcial a esse portão: não cria cron nem invocação nova, e hoje (0 avisos pendentes e 0 lembretes) o cron não chama a Vercel.
- Rotina diária (`altnix-service-finance`): +2 RPCs/dia do Telegram financeiro, e **só** se `FINANCE_TELEGRAM_ENABLED=true` (desligado = retorno imediato).
- Polling no navegador: sininho do sistema a cada 30 s **só com aba visível** (3 contagens + realtime); `SiteRequestNotificationBell` (30 s sem checar visibilidade) é **código morto** (não montado); central de avisos do site a cada 120 s; **Pauta TV consulta o snapshot a cada 5 s por aparelho (≈ 17.280 invocações/dia por TV ligada — estimativa)**, mais `router.refresh` a cada 60 s. É o maior consumidor potencial por desenho; recomendação: aumentar o intervalo ou usar realtime, mediante decisão e teste na TV (não alterado: funcionalidade existente).
- Novas chamadas entre sistemas: ficha do Informativo e aba Contrato do Platform fazem **2 consultas ao Jornal IR por abertura** (financeiro + contratos externos), sem polling; a lista do Platform faz `2·⌈N/20⌉` chamadas sequenciais por abertura (N = clientes habilitados; hoje ≈ 0) mais 1 consulta local; sem cache. Aceitável hoje; candidato a cache curto se N crescer.
- Sem N+1 novo: consultas em lote com `in(...)`/RPC; sem crons redundantes criados; o bot financeiro e os avisos de solicitações reutilizam rotinas existentes.

## 5. Notificações (auditadas por código, SQL e leitura de produção)

WhatsApp financeiro (reserva única por cobrança/título/evento; incerto não reenvia), Telegram da agenda (UNIQUE por evento+janela), Telegram de contratos (outbox, 0 linhas), bot financeiro (preparado, desligado, tabelas ainda ausentes em produção), solicitações do portal (sininho + grupo; desligado por flag) e links Android/navegador (validador `resolveInAppPath`; `assetlinks` 404 sem fingerprint). Duplicidades: nenhuma por construção. **Alerta automático do Telegram não confirmável em produção:** nenhum compromisso tem lembrete configurado (0 de 16), então não houve trabalho; mensagens manuais não deixam registro. Nenhuma mensagem real foi enviada nem automação ativada.

## 6. Migrations (sete pendentes) — validadas

Ordem e dependências: `20261130100000` (dispensa) → `20261130110000` (modelos v2; depende dos modelos v1) → `20261201100000` (condições) → `20261201110000` (bot financeiro; depende de exclusão de teste, `altnix_operational` e alocações) → `20261201120000` (avisos do portal; redefine `invoke_agenda_telegram_cron`) → `20261201130000` (Platform) → `20261201140000` (contratos externos; depende da `…130000`).
Validação: aplicadas em banco local reconstruído a partir do zero, **todas OK em passada única**, e todas as asserções SQL passam (condições, modelos v2, dispensa, Telegram/avisos, Platform, contratos externos, mais 11 *postflight* de esquema completo). `commercial-auto-contract-assertions.sql` não roda isolada (exige o fixture `commercial-template-sandbox-setup`).
Compatibilidade/dados: todas aditivas (tabelas/funções novas e `create or replace` da função do cron; `…110000` insere modelos v2 **inativos e não aprovados**, preservando os v1 de produção); produção tem 0 vendas e volume mínimo; nada apagado.
**Ledger de produção:** a tabela do ledger não é exposta por PostgREST e não há credencial de banco/`link`; verificado **por existência de objetos** (somente leitura): aplicadas `20261127150000` e `20261127170000`; **ausentes** as sete. Nenhuma migration corretiva nova foi necessária.

## 7. Interface e responsividade — verificação visual REAL (Jornal IR)

Navegador (Chrome/Playwright) contra o app local (`next dev`), Supabase **local** e dados controlados (usuário proprietário, cliente, venda aprovada, solicitação do portal), em 1366 px e 390 px:
- Telas: notificações (com o aviso `site_request` e contador no sininho), ficha do cliente (duas caixas: Altnix Informativo e Altnix Platform), venda (contratação, revisão das condições, contrato externo, dispensa) e condições contratuais padrão — todas renderizam sem erro de aplicação; único erro de console = websocket do realtime (serviço desligado localmente).
- Fluxos executados de ponta a ponta: **Revisar condições** (Voltar, Prévia do contrato, Finalizar presentes; caução/diária gravadas como R$ 0,00; condições confirmadas no banco) e **Registrar contrato externo com PDF** (2 registros, 2 objetos no bucket privado, hash gravado). Sem rolagem horizontal após a correção do item 1.
- Um defeito de dados de teste meu (snapshot incompleto) apareceu e foi corrigido no seed; não é defeito do produto.
**Não homologado visualmente:** Informativo/Platform (o banco do Informativo não existe localmente) e portal público. Para o relatório impresso do Informativo foi feito apenas um **fixture estático** com o CSS real (3 mídias, 135 linhas): o PDF saiu com 3 páginas, sem páginas em branco apesar de um shell de 1.500 px; isto valida o CSS de impressão, **não** o componente com dados reais.

## 8. Compilação e testes (consolidação)

| Alvo | Resultado |
|---|---|
| Jornal IR sistema — `tsc` / `next build` | limpo / **compila** (com variáveis locais fictícias) |
| Jornal IR site (portal público) — `tsc` / `next build` / testes | limpo / **compila** / **58/58** |
| `packages/core` — testes | **323/323** |
| Jornal IR sistema — testes (LF) | **1034 = 1031 aprovados + 2 ignorados + 1 falha preexistente** (cwd; passa da raiz). Em checkout Windows com CRLF aparecem +3 falhas artificiais (item "Informação") |
| Informativo `dashboard-next` (inclui painel do Platform) — `tsc` / `next build` | limpo / **compila** |
| `platform-next` (Next 16) — `tsc` / `next build` | limpo / **compila** (`npm ci` pelo lockfile) |
| Informativo — scripts de teste (92 arquivos) | **74 aprovados, 18 falham, todos por ambiente** (itens 5 e `test-client-media-filters`, que checa a página do cliente que **não foi alterada**) |
| SQL | todas as asserções dos módulos e 11 *postflight* OK |
APK **não** gerado. `next-env.d.ts` regenerados pelos builds foram restaurados; árvores de trabalho limpas.

## 9. Configurações pendentes

`FINANCE_TELEGRAM_BOT_TOKEN/CHAT_ID/ENABLED` · `SITE_REQUEST_TELEGRAM_ENABLED` (bot/grupo da agenda já existem) · `IR_CONTROLE_ANDROID_CERT_SHA256` · `ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED/SECRET` (Jornal IR **e** Informativo/Platform) · agendador externo da rotina diária (já existente) · política de suspensão dos painéis LED (`altnix_configure_finance_default`/modo `inherit`) · aprovação jurídica e ativação dos 7 modelos.

## 10. Ordem recomendada de publicação (quando autorizada)

1. Decidir antes: atualização do `next` (item 4) e se o Telegram da agenda será validado com compromisso real.
2. **Backup/ponto de restauração do Supabase** e conferência do ledger com acesso adequado.
3. Aplicar as 7 migrations **na ordem acima**, uma a uma, conferindo cada objeto (aditivas e reversíveis por `drop`, ver §11).
4. Publicar **Jornal IR** (`consolidacao/jornalir-auditoria-20261130`) e conferir login, ficha, venda, contrato externo, sininho; **antes** dos consumidores.
5. Publicar **Informativo/Platform** (`consolidacao/informativo-auditoria-20261130`) e conferir ficha financeira, relatório e as duas consultas novas.
6. Depois, configurar segredos/flags **um a um** (consulta Platform → contratos → avisos do portal → bot financeiro), validando cada um antes do seguinte.
7. APK do IR Controle (manifest de App Links), com fingerprint e `versionCode` novo, em etapa própria.

## 11. Procedimento de reversão

- Código: reverter a publicação da Vercel para o deployment anterior (projetos `jornalir-sistema`, `jornalir00`, `altnix-informativo`, `altnix-platform`); as branches originais e `origin/solicitacoes-financeiro-contratos-irc-20261031` permanecem intactas.
- Flags/segredos: manter desligados; desligar uma flag desativa a funcionalidade sem mexer em dados.
- Migrations (todas aditivas; nada preexistente é alterado, exceto a função do cron): reverter na ordem inversa — `20261201140000` (contratos externos), `20261201130000` (Platform), `20261201120000` (avisos do portal: restaurar `invoke_agenda_telegram_cron` da `20261128100000`, remover gatilho/tabela/RPCs e restaurar a restrição de tipos de `admin_notifications`), `20261201110000` (bot financeiro), `20261201100000` (condições), `20261130110000` (remover só as linhas v2/genérico dos modelos, mantendo os v1) e `20261130100000` (dispensa) — por `drop`, **apenas após** conferir que não há registros reais nas tabelas novas (todas nascem vazias). Registros de contrato externo são imutáveis: se já existirem, não reverter essa migration; desligar a funcionalidade pela flag.

## 12. Impedimentos reais para publicação

1. **Autorização do proprietário** (publicação e aplicação das migrations).
2. **Dependências vulneráveis** (item 4): decisão sobre o salto do `next`.
3. **Sem homologação visual** do Informativo/Platform e do relatório impresso com dados reais; sem sessão autenticada deles.
4. **Telegram da agenda sem prova de funcionamento em produção** (nenhum lembrete configurado).
5. **Medição de consumo na Vercel indisponível** (conta Hobby sem logs/custos): só estimativas, e o risco de maior consumo (TV a cada 5 s) é existente, não novo.
6. **Ledger de produção** conferido só por existência de objetos.
7. **13 alterações NovaStar e o trabalho de NFS-e** aguardam decisão do proprietário (fora da publicação).
8. Dívida técnica de migrations não reproduzíveis do zero (item 3), relevante apenas para recriar ambientes.
