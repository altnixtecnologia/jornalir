# Finalização das pendências antes da auditoria geral (30/11/2026)

**Estado: TUDO LOCAL.** Sem push, deploy, merge remoto, migration em produção, GitHub Actions, build remoto, cobrança, disparo real,
ativação de automação, classificação do R$ 5,00 ou mudança de identidade comercial. Sem novo cron, polling ou infraestrutura.
A única interação com produção foi **leitura** (SELECT/HEAD no PostgREST; só contagens, estados e existência de objetos; nenhum conteúdo, nome ou segredo foi impresso).
A auditoria geral **não** foi iniciada. Complementa `docs/CONSOLIDACAO-FINAL-AJUSTES-20261129.md`.

## 1. Integração cadastral por sistema

- **Informativo (já existia, conferido):** a descoberta (`app/apk/api/admin/jornalir/cadastro/discover`) deriva só da seleção do Jornal IR (`selection=altnix_informativo`), não aceita IDs/documentos do navegador, não reativa nem duplica fichas arquivadas e confere conflito de documento antes de gravar. Nada precisou mudar.
- **Platform (novo):** `GET /api/platform/jornalir/clientes` (administrador Altnix) consulta a rota própria `platform-clients` do Jornal IR (segredo `ALTNIX_PLATFORM_CLIENT_SYNC_SECRET` e flag próprios; a autorização é aplicada no servidor do Jornal IR) e cruza com as empresas **já existentes** por CPF/CNPJ: "empresa já cadastrada" (leva à empresa), "sem empresa no Platform" ou "documento em mais de uma empresa" (nada é vinculado).
  Somente leitura: não cria empresa, contrato, cobrança, licença nem usuário. Empresas independentes (sem correspondência) não aparecem nem são tocadas. Painel na lista de empresas do Platform.
- Participação simultânea: um cliente habilitado nos dois sistemas aparece nos dois (tabelas independentes, testado no SQL).

## 2. Contratos externos nos consumidores

- Informativo (ficha financeira do cliente) e Platform (aba Contrato da empresa) exibem os contratos externos oficiais: forma de assinatura, data, vigência, partes, hash/tamanho, se foi substituído por correção, e **"Gerenciar no Jornal IR"** (link validado para `https://controle.altnix.com.br/sistema/...`).
- Chamada única ao abrir, sem polling; `GET .../contracts?system=…&client=…` com segredo do respectivo sistema; resposta fora do formato é descartada; o Jornal IR só devolve clientes habilitados ao sistema.
- **Sem duplicar PDF nem registro:** nada é gravado localmente; o PDF original só abre no Jornal IR (login e permissões de lá). Os contratos manuais do Platform (tabela `contracts`, upload e "contrato vigente") **continuam intactos** e aparecem na mesma aba, em seção própria; nenhum documento real foi migrado.

## 3. Financeiro individual — layout

- Conferido pelo código e CSS: a ficha usa o contêiner `finance-client-page` (cards compactos em `auto-fit`, linhas em flex com quebra, ações à direita) e as seções de contratos e serviços com situação, cobranças e vencimentos, pagamentos, recibos e avulsas em lista própria, **com as classes do próprio Informativo**. O layout compacto está ativo e agora recebe dados (a correção do endpoint **não foi repetida**).
- Lacuna encontrada e corrigida: o Platform e o portal não têm esse contêiner, então as listas caíam no grid largo de 4 colunas. Os painéis novos (contratos externos e clientes do Platform) adotam o mesmo contêiner compacto.
- **Não verificado visualmente** (sem sessão autenticada/dados reais).

## 4. Responsividade (conferência estática, sem sessão autenticada)

| Tela | Resultado |
|---|---|
| Relatório de exibições — filtros fixos | **Problema real em 390 px:** os filtros empilham em uma coluna e, fixos, cobririam a tabela ao rolar. Corrigido: fixos só ≥ 901 px (estáticos no modal). |
| Relatório — tabelas, botões, X das datas | Regras responsivas existentes (≤ 900 px: 2 colunas; ≤ 520 px: 1 coluna; abas e atalhos com rolagem horizontal) cobrem; X reposicionado dentro do campo, sem sobrepor o rótulo. |
| Relatório impresso | Layout de impressão independente da largura da tela. |
| Financeiro individual / painéis novos | `finance-client-page`: linhas em flex com `flex-wrap` e mínimos de 120/220 px; 390 px vira coluna única sem rolagem horizontal. |
| Revisão da contratação (Jornal IR) | Resumo em `dl` com `repeat(auto-fit, minmax(240px, 1fr))` e formulário em `form-grid` já responsivo; sem alteração necessária. |
| Contrato externo (Jornal IR) | Lista em cartões e `form-grid`; sem alteração necessária. |
| Modais | Nenhum modal novo; o modal de relatório mantém o comportamento anterior. |

Nenhum redesenho. Verificação visual real em 390 px e desktop continua pendente (limitação de homologação).

## 5. Telegram — registros existentes (produção, somente leitura)

- `agenda_telegram_delivery`: **0 registros**. `agenda_events`: 16 compromissos, **nenhum com lembrete configurado** (último compromisso em 12/11/2026), então o lembrete automático **nunca teve trabalho a processar**: a ausência de entregas é esperada e **não prova defeito nem funcionamento**. A confirmação ponta a ponta depende de um compromisso real com lembrete (não criado nesta rodada, para não provocar disparo).
- `contract_signature_delivery_outbox`: 0 registros (nenhum aviso de assinatura concluída por Telegram). `admin_notifications`: 2 registros (`payment_received` 1, `whatsapp_failed` 1), do painel; não são Telegram.
- Manual x automático: **mensagens enviadas manualmente não deixam registro**; só os eventos automáticos têm tabela de reserva (`agenda_telegram_delivery` e o outbox de contratos). Portanto, hoje não há como atribuir mensagens manuais por registro.
- As tabelas do bot financeiro e dos avisos do portal **não existem em produção** (migrations pendentes); o bot financeiro segue preparado, desligado e sem credenciais.

## 6. Organização dos repositórios locais

**As "13 alterações" do VS Code** são exatamente o estado do checkout principal do Informativo
(`C:/Users/caber/OneDrive/Altnix/Projetos/Altnix Informativo/altnix-informativo`, branch `dev/main-novastar-20261127`), **anteriores a esta frente de trabalho** (datas de 30/10 a 28/11) e **não foram tocadas**:

| Tipo | Arquivo | Origem provável | Ação |
|---|---|---|---|
| M | `AGENTS.md`, `CLAUDE.md`, `docs/CODEX-APKS-HANDOFF.md` | instruções operacionais editadas à parte (NovaStar/APK/Vercel) | preservado; decisão do proprietário |
| M | `dashboard-next/app/screens/[screenId]/settings/page.tsx` | texto NovaStar/VC2 (mesma mudança está no `stash@{0}` "pre-sync-20261127") | preservado; pertence ao módulo NovaStar |
| ?? | `.vscode/settings.json` | configuração do editor | preservado |
| ?? | `RELATORIO-AUDITORIA-CREDENCIAIS-20261125.md`, `RELATORIO-VERCEL-SYNC-20261125.md` | relatórios de 25/11 que **mencionam credenciais**: **não commitar** | preservado |
| ?? | `dashboard-next/scripts/_tmp-box002-diag{,2,3,4}.mjs` | scripts temporários de diagnóstico (03/11) que **mencionam chaves/tokens**: **não commitar** | preservado |
| ?? | `hs_err_pid24276.log`, `replay_pid24276.log` | queda da JVM (Gradle/Android) em 30/10 por falta de memória | descartável pelo proprietário; **não** removido |

Outros estados (todos preservados, nenhum alterado por mim):

- **Site-sistema** (`feature/nfse-entrega-email-whatsapp-r2-20261113`, 35 atrás): 4 modificados e 4 novos do trabalho de **NFS-e/Resend** (e `apps/pauta-tv-android/`). Módulo independente; não misturar.
- `migracao-vercel-20261125` (HEAD solto): 3 docs não rastreados/modificados da migração Vercel; `ir-controle-release`: 2 arquivos Gradle gerados por `cap sync`; worktrees `nfse-*`: `next-env.d.ts` (arquivo gerado). Sem relação com esta rodada.
- Stashes preservados: Jornal IR 3 (`solicitacoes-financeiro…` ×2 e `site-lancamento…` ×1) e Informativo 8 (NovaStar/VC2, kiosk, playlist etc.). Nenhum foi aplicado, descartado ou alterado.
- Branches de NovaStar e ALT-CPU-001 (`feature/alt-cpu-001-sync-leve-20261125`, `fix/novastar-*`, `release/novastar-0.2.07`) intocadas.

**Nada necessário ficou esquecido:** todo o trabalho desta frente está em commits locais nas branches abaixo; árvores de trabalho dessas branches estão limpas.

### Sequência de integração (branches e commits que compõem a próxima publicação)

**Jornal IR** — worktree `C:/JornalIR-worktrees/jornalir-integracao-20261127`, cada branch parte da anterior; `dev/jornalir-integracao-20261127` (`feb7e72b`) é ancestral de todas:

1. `feat/contratos-comerciais-voltar-20261129` → `b417b430` (inclui `82e6a3aa`, `05810b0d`, `4e0c05a2`, `81c96620`, `074fbf30`)
2. `feat/telegram-financeiro-notificacoes-20261129` → `b0a95978`
3. `feat/deep-links-ir-controle-20261129` → `69262be5`
4. `feat/disponibilidade-cadastral-sistemas-20261129` → `2d69e67a`
5. `feat/contratos-externos-centralizados-20261129` → `d89efc1f` (`73399900` + documentação)

**App IR Controle** — `feat/ir-controle-app-links-20261129` → `039382cc` (a partir da release v002 `c3582812`; **sem build**). Independente dos itens acima.

**Informativo / Platform** (mesma base de código) — nesta ordem; `merge-tree` confirmou **ausência de conflito** entre elas:

1. `fix/financeiro-individual-20261129` → `31099ae2` (`c11c8eb3`, `13c8f755`, `8ef98db6`, docs)
2. `feat/integracao-sistemas-jornalir-20261130` → `5acdaa6f` (`7da73bc1`, `ff41e659`; parte da anterior)
3. `feat/relatorio-comprovacao-20261129` → `c4a11428` (`6cf31a2b`, `88d07cf8`; arquivos disjuntos)

Publicação (quando autorizada): Jornal IR **depois** das migrations; Informativo/Platform depois do Jornal IR (consultas novas respondem 503/vazio enquanto o Jornal IR não tiver as rotas).

### Relação definitiva das migrations pendentes (Jornal IR) — situação **verificada em produção por leitura**

| Ordem | Migration | Em produção |
|---|---|---|
| 1 | `20261130100000_commercial_contract_waiver` | **ausente** (`packages.formalization` não existe) |
| 2 | `20261130110000_commercial_contract_templates_v2` | **ausente** (só os modelos v1 existem; sem `commercial_generic`) |
| 3 | `20261201100000_commercial_contract_terms` | **ausente** |
| 4 | `20261201110000_finance_telegram_bot` | **ausente** |
| 5 | `20261201120000_site_request_notifications` | **ausente** (redefine `invoke_agenda_telegram_cron`) |
| 6 | `20261201130000_client_platform_availability` | **ausente** |
| 7 | `20261201140000_external_contract_registry` | **ausente** (depende da 6) |

Já aplicadas (conferido): `20261127150000` (exclusão de teste) e `20261127170000` (notificações ao cliente).
Nenhuma migration nova nesta etapa; nenhuma aplicada.

## 7. Testes direcionados desta etapa

- Informativo (`feat/integracao-sistemas…`): `jornalir-systems-contract` (5) e `finance-central-route-contract` (1) passam; `tsc` limpo.
- Informativo (`feat/relatorio…`): `delivery-report-groups` (3) passam.
- Jornal IR: nenhum código novo nesta etapa (só documentação), portanto nenhum teste repetido; a suíte completa não foi reexecutada, conforme pedido.
- **Os números "1031 de 1034" e "uma falha":** a execução completa tinha **1034 testes: 1031 aprovados + 2 ignorados (skip) + 1 falha = 1034**. Não há contradição: os 2 restantes **não falharam**, foram ignorados de propósito (smoke de fontes TTF/DANFSe: "runner sem fonte livre instalada"). A única falha (`usuarios-modal-cadastro-compacto`) é **preexistente e não relacionada**: o teste monta o caminho a partir da pasta atual e falha quando executado de `apps/sistema`; **executado da raiz do repositório passa (2/2)**.

## 8. Limitações de homologação

Sem sessão autenticada e sem dados reais: relatório impresso, painéis do Informativo/Platform, ficha com as duas seleções, revisão de contratos, contrato externo e 390 px não foram vistos em tela. Telegram, Asaas, Meta e App Links não foram exercitados contra serviços reais. As rotas de consulta novas dependem de segredos/flags ainda não configurados.

## 9. Impedimentos reais para a auditoria geral

1. **Nenhum item novo está integrado nem publicado:** as branches (Jornal IR ×5, app, Informativo ×3) precisam ser integradas na ordem acima antes da auditoria do conjunto.
2. **Sete migrations pendentes, ausentes em produção:** a auditoria de comportamento em ambiente real só é possível depois de aplicadas (ou em ambiente de homologação equivalente).
3. **Sem homologação visual** (autenticada) disponível para as telas alteradas.
4. **13 alterações do módulo NovaStar** no checkout principal do Informativo e trabalho de NFS-e no Site-sistema aguardam decisão do proprietário (commitar, descartar ou guardar); contêm relatórios/scripts com referência a credenciais que **não devem** entrar em commit.
5. **Telegram da agenda sem massa de teste:** nenhum compromisso com lembrete existe; a confirmação automática ponta a ponta exige um compromisso real (ou ambiente de homologação com bot de teste).
6. Configurações ainda ausentes: `FINANCE_TELEGRAM_*`, `SITE_REQUEST_TELEGRAM_ENABLED`, `IR_CONTROLE_ANDROID_CERT_SHA256`, `ALTNIX_PLATFORM_CLIENT_SYNC_*` (Jornal IR e Informativo/Platform) e novo APK do IR Controle.
