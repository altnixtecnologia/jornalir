# Homologação integrada Jornal IR ↔ Altnix Informativo — piloto SP Material de Construção (19/12/2026)

> Auditoria **somente leitura** em produção (consultas por `sb-sql.ps1`, três GET sem credencial para ler 401/503) e trabalho **local**.
> Nada foi publicado, nenhuma migration aplicada, nenhuma flag alterada, nenhuma cobrança gerada, nenhuma mensagem enviada.
> Branch: `feat/piloto-sp-permuta-20261219` (worktree `C:/JornalIR-worktrees/piloto-sp-permuta-20261219`), a partir de `3fd53727`.

## 1. Caso do piloto

SP cede o espaço do painel LED; o Jornal veicula a publicidade da SP e paga a energia; **sem aluguel em dinheiro**.
No sistema isso é: venda em **permuta** (`commercial_condition = trade`), um serviço `led_panel`, **formalização dispensada**
(ou "Contrato já existente"), sem título, sem Pix, sem aviso de vencimento. A contrapartida (cessão do espaço + energia)
**não tem campo estruturado**: registrar no motivo da dispensa (20–1000 caracteres) e na descrição da venda.

## 2. O que funciona hoje em produção (comprovado)

| Fluxo | Evidência |
|---|---|
| Pré-cadastro, link por WhatsApp (manual), conferência e conclusão | migrations `20261213225835/225851`, `20261215130000` no ledger; 2 pré-cadastros em `completo` (pessoas físicas) |
| Contrato antigo / dispensa de formalização | `20261130100000` e `20261215110000` aplicadas; registro, evento imutável e restauração |
| Rotina financeira só com trabalho | `20261215120000` aplicada; job `altnix-service-finance-daily` ativo e ocioso (0 vínculos) |
| Venda em permuta sem cobrança | guarda de faturamento recusa `trade/bailment/courtesy/other`; 0 títulos criados |
| **Permuta não gera inadimplência nem suspensão** | cenário em Postgres descartável com a migration real: `altnix_assess_service_finance` → `review / non_monetary_or_undefined`; `altnix_configure_service_finance` → recusa; `altnix_apply_service_finance` → `disabled`; rotina diária → 0; autorização manual do proprietário → `authorized`; 0 títulos. Controle monetário em atraso → `suspended` (a regra funciona onde deve) |
| Autorização do serviço não depende de contrato assinado | exige vínculo, exportação liberada e decisão do proprietário (`contratos_revisar` + papel `owner`) |
| Sem duplicar cliente | índice único `ad_clients_jornalir_identity_by_tenant_uidx (client_id, jornalir_client_id)`; descoberta nunca reassocia por nome nem recria arquivado; conflito por CPF/CNPJ abre a ficha existente |
| Portal do anunciante (acesso) | 16 portais, 5 membros, 19 pedidos de login por WhatsApp já realizados |
| Histórico de exibições | ledger `screen_media_playback_events`: 55 mil eventos nos últimos 7 dias, 2 telas, último evento de hoje |
| Contratos de permuta/comodato no legado do Informativo | 1 permuta + 9 comodatos ativos com `monthly_amount_cents = 0`, entrega ativa: padrão já em uso |

## 3. O que está desligado ou ainda não homologado

| Item | Estado | Consequência para a SP |
|---|---|---|
| `ALTNIX_CLIENT_SYNC_ENABLED` (leitura cadastral Jornal → Informativo) | **desligado** (GET do Jornal responde 503 "desativada") | O Informativo não descobre nem relê a SP no Jornal. **A documentação de 14/12 dizia que não era necessária; para a descoberta/vínculo pela tela, é.** Os 4 vínculos existentes foram feitos antes, fora desse caminho |
| `ALTNIX_CLIENT_WRITE_ENABLED` / `CREATE_ENABLED` | desligados | Edição/criação pelo Informativo não funcionam (adequado ao piloto) |
| `JORNALIR_SERVICE_AUTH_WRITE_ENABLED` | **desligado** (POST do Informativo → 503 `disabled`) | Sem vínculo serviço↔campanha nem decisão do proprietário |
| `OPERATIONAL_DELIVERY_RELEASED` | `false` no código | Player usa a regra legada (anunciante ativo e não `overdue`); autorização do Jornal não age |
| Congelamento financeiro legado | **ligado** (`jornalir_finance_legacy_freeze`) | Não é possível criar `ad_contracts` novo no Informativo (gatilho `guard_jornalir_legacy_contract`) |
| Entrega do PDF por e-mail | desligada (preparada) | Não afeta a permuta com dispensa |
| Contrato LED v4 | inativo/sem aprovação (e é monetário) | Não usar na SP; a dispensa não emite documento |
| Pré-cadastro de **pessoa jurídica** | validado por teste, **nunca exercido em produção** | Homologar com CNPJ real da SP (ou da empresa do proprietário) |
| Solicitação/aprovação/troca de material pelo portal | tabelas e rotas existem; **0 pedidos** e **0 alvos de tela** | Ver bloqueios B2 e B3 |

## 4. Bloqueios reais encontrados (ordem de importância)

**B1 — Não existe tela para criar a campanha nem para marcar itens da playlist com a campanha.**
Produção: 0 campanhas. O vínculo do Jornal só lista campanhas existentes (`jornalir_list_binding_campaigns`) e a elegibilidade
integrada só aceita item com `campaign_id`. O editor de playlist preserva `campaign_id` de itens existentes, mas itens novos entram
sem campanha. Correção local preparada sem código novo: **runbook SQL** `docs/homologacao-sp/03-runbook-informativo-campanha-sp.sql`
(reaproveita `campaigns` e `playlist_items.campaign_id`; executar só com autorização). Uma tela de operação fica como decisão futura.

**B2 — "Painel correspondente" = alvo de tela do contrato legado, e o legado está congelado.**
A troca de material pelo portal e a aprovação (`approve_media_replacement_request`) só aceitam telas ligadas por
`ad_contract_screen_targets → ad_contracts (active/pending_payment)`. Produção: **0 alvos**; e criar contrato novo é bloqueado pelo
congelamento. Logo, nenhum anunciante (inclusive a SP) consegue pedir troca pelo portal hoje.
Opções (decisão do proprietário, não implementada):
- **A.** Exceção estreita no congelamento: permitir só `ad_contracts` de valor zero (`monthly_amount_cents = 0`, `commercial_mode` em `permuta/comodato/gift`) + alvo de tela. Menor mudança, usa o padrão que já existe em produção (10 contratos), não cria fatura.
- **B.** Fazer o portal e a aprovação derivarem as telas da campanha/projeção do Jornal (autoridade única). Correta a longo prazo, mexe na função de aprovação de 500+ linhas e exige pilha local do Supabase para teste.
- **C.** Para o piloto, operar a troca de material pela equipe (sem portal) e adiar A/B.
Recomendação: **C agora, A se o portal for necessário no piloto, B depois**.

**B3 — Fim da permuta não encerra a veiculação sozinho.** A avaliação automática só roda com política financeira (impossível em permuta).
Encerrar = decisão manual do proprietário (`ended`) ou data final da campanha/itens. Registrar a data no serviço e na campanha.

**B4 — Texto enganoso na dispensa** (corrigido localmente): o painel dizia que "as obrigações financeiras continuam valendo" mesmo em venda de permuta.
Agora, em venda `trade/bailment/courtesy`, mostra que não há título, cobrança, aviso nem suspensão e pede para registrar a contrapartida.
Arquivos: `CommercialContractWaiverPanel.tsx`, `vendas/[id]/page.tsx`; teste `test/pilot-permuta-no-billing.test.ts`.

**B5 — Nada impede o piloto de rodar pelo caminho legado** (anunciante `active`, `payment_status = paid` por padrão, mídia na playlist): é o que acontece hoje
com os comodatos. Isso entrega a veiculação, mas **sem** o controle de suspensão/encerramento pelo Jornal. Para o piloto integrado completo,
o portão (`OPERATIONAL_DELIVERY_RELEASED`) precisa abrir depois de B1 resolvido; nunca antes (item sem campanha fica inelegível).

## 5. Sequência de homologação proposta (cada passo exige autorização própria)

1. Decidir B2 (A, B ou C) e confirmar o uso da permuta com dispensa.
2. Jornal IR: pré-cadastro PJ da SP → conferência → cadastro completo (WhatsApp para o número do proprietário, nunca ao cliente real no teste).
3. Jornal IR: liberar exportação ao Informativo; **ligar só a leitura** `ALTNIX_CLIENT_SYNC_ENABLED` (secret idêntico nos dois lados; teste em "Testar comunicação").
4. Informativo: vincular o anunciante SP ao cliente (sem duplicar; conferir CPF/CNPJ).
5. Jornal IR: proposta/venda `trade`, serviço LED (local, vigência), **dispensa** com a contrapartida no motivo.
6. Informativo: campanha + itens (runbook), playlist da tela do painel.
7. Ligar `JORNALIR_SERVICE_AUTH_WRITE_ENABLED` nos dois lados; vincular serviço↔campanha; owner autoriza; conferir 1 evento aceito e 1 projeção.
8. Só então abrir o portão de entrega (constante + deploy do Informativo + variável) com teste em aparelho.
9. Troca de material (conforme B2) e conferência do histórico de exibições por anunciante.

## 6. Verificações executadas

- Jornal IR: `tsc` 0 erros; testes novos 4/4 (`pilot-permuta-no-billing`) e waiver 11/11; suíte anterior 1373/1379 (4 falhas pré-existentes e 2 ignorados, inalteradas).
- Informativo: `test-jornalir-cadastro.mjs` e `test-jornalir-finance-readonly.mjs` passam. As suítes "real-pg" do Informativo exigem a pilha local do Supabase (não disponível aqui): fluxo de projeção/elegibilidade foi auditado por leitura de SQL e por consulta de produção, **não** executado.
- Cenário SQL descartável: `docs/homologacao-sp/01` + `02` (migration `20261127110057` real sobre tabelas mínimas).
- Nenhum arquivo foi alterado no repositório do Informativo (árvore com alterações de outros módulos).

## 7. Segurança e custo

Nenhum segredo exibido. Nenhuma varredura ou carga: 6 GET sem credencial (respostas 401/503/405) e consultas pontuais de contagem. Nenhum cron ou polling novo.
