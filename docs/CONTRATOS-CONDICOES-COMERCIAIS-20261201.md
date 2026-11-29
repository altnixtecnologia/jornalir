# Condições comerciais dos contratos — padrões, revisão da contratação e modelos (01/12/2026)

**Estado: PREPARADO LOCALMENTE.** Nenhum push, deploy, migration em produção, cobrança, envio ou GitHub Actions. Nenhum modelo aprovado
ou ativado. Substitui a seção 4.1 (decisões do proprietário) de `CONTRATOS-MODELOS-REVISAO-CONSOLIDADA-20261130.md`.

## 1. Padrões administrativos (Configurações → Condições contratuais padrão)

Tabela única `commercial_contract_default_terms` (migration local `20261201100000_commercial_contract_terms.sql`), com os valores do proprietário:

| Condição | Padrão |
|---|---|
| Multa por atraso | 0% |
| Juros mensais | 0% |
| Tolerância para suspensão por inadimplência | 10 dias |
| Aviso prévio de cancelamento (serviços recorrentes) | 30 dias |
| Entrega de material publicitário | 48 horas de antecedência |
| Foro | Santa Rosa do Sul – SC, respeitada a legislação aplicável |
| Renovação automática | desativada |
| Indisponibilidade técnica | compensação proporcional, sem prejuízo dos direitos do CONTRATANTE |
| Cancelamento parcial de pacote | preservam-se os valores individuais acordados dos serviços mantidos, salvo condição específica na proposta |
| Locação (caução, diária de atraso) | iniciam em R$ 0,00 e são editáveis na revisão da contratação; logística definida na contratação |
| Permuta, comodato, cortesia | campos e modalidades já existentes da venda (aprovado) |

- Só **administrador/proprietário** altera (RLS repete; auditado em `audit_events`, sem dado pessoal). Quem prepara/revisa lê por função estreita.
- Limites no banco: percentuais 0–100, tolerância 0–30, aviso 0–365, material 0–720 h.
- Alterar os padrões **não modifica contratos existentes**: valem só para contratações futuras.

## 2. Etapa de revisão da contratação (reaproveita o painel atual)

No painel "Contratação dos serviços" (rascunho) há o bloco **Condições da contratação** → **Revisar condições**, que abre a página compacta:

- Já preenchido e somente leitura: partes (contratante e contratada), serviços com valor e período, valor total, forma de pagamento e vencimentos
  (títulos do Financeiro), vigência, condições de permuta/comodato/cortesia quando houver, e o resumo de suspensão/restabelecimento.
- Editável e **só o que se aplica aos serviços**: multa, juros, tolerância, aviso de cancelamento, material (exceto só locação), renovação, foro,
  compensação (site/painel/combinado/outros; não para só-impresso/só-locação), cancelamento parcial (vários serviços ou pacote), caução, diária de atraso e logística (locação).
- Botões: **Voltar**, **Prévia do contrato** (salva o rascunho das condições e abre a minuta PDF de conferência, não assinável) e **Finalizar**
  (grava as condições efetivamente acordadas).
- **Persistência:** `commercial_contract_package_terms` (snapshot jsonb por contratação). Os documentos (prévia, PDF de conferência e emissão)
  leem **somente** este snapshot, nunca os padrões atuais. Após sair do rascunho, ou com documento/aditivo emitido, o snapshot é imutável (trigger);
  editar de novo exige nova confirmação.
- **Gating:** "Encaminhar para revisão jurídica" só habilita com as condições finalizadas; a emissão também recusa condições não finalizadas.
- **Dispensar contrato** (justificativa + confirmação) permanece como estava; com formalização dispensada o banco não grava condições.
- Contratos já existentes não são tocados (nenhuma migração de dados).

## 3. Suspensão automática (conferida, nada criado)

O mecanismo existente (migration `20261127110057` + `20261127200000`) já cumpre o pedido, e **não foi alterado**:

- Opt-in por serviço vinculado (`financial_grace_days` ou herança do padrão operacional), só **painel LED do Altnix Informativo**; fila de
  entrega única (outbox), sem consulta nos aparelhos.
- Inadimplência só após a tolerância (`overdue_after_grace`); título cancelado, indevido ou fora de `open/partially_paid/paid` → **revisão**, nunca suspensão;
  **cobranças de teste** classificadas (`report_excluded_at`) saem do plano; venda multiproduto não rateia pagamento (não suspende outro serviço);
  permuta, comodato, cortesia e demais condições não monetárias → revisão; suspensão **manual** nunca é desfeita pelo pagamento; regularização confirmada restabelece.
- O **contrato permanente do Informativo Regional** não é serviço de venda e não tem vínculo operacional: nunca é suspenso por esta regra.
- **Não foram criados crons, polling ou mecanismos paralelos**, e nada foi ativado: a tolerância de 10 dias é a condição **contratual**; a política operacional
  (`altnix_configure_finance_default` / vínculo por serviço) continua uma decisão separada, sem execução nesta rodada (ver pendência 4).
- Teste SQL (`commercial-contract-terms-assertions.sql`): gravar condições e alterar padrões não muda `altnix_assess_service_finance` e não ativa nenhum `financial_grace_days`.

## 4. Modelos (7 minutas) adequados às condições

A v2 (ainda só local) foi regenerada: `encargos_inadimplencia` (sentença completa; **0%/0% = "não gera multa nem juros de mora"**), `tolerancia_inadimplencia_dias`,
`prazo_cancelamento_dias`, `prazo_material_horas` (antes dias), `criterio_compensacao`, `comarca_foro`, `regra_renovacao`, `cancelamento_parcial_pacote` e, na locação,
`valor_caucao`, `valor_diaria_atraso`, `logistica_retirada_entrega` vêm das condições acordadas e **não são pedidas de novo** ao operador. Novidades de texto:
suspensão só por cobrança vencida do próprio serviço (não por cobrança cancelada/indevida/de teste) e não afeta outros serviços; restabelecimento após regularização confirmada;
cancelamento de serviço recorrente por aviso prévio; foro com "respeitada a legislação aplicável"; cancelamento parcial de pacote nos modelos combinado e genérico.
No contrato de assinatura (mecanismo institucional) e na montagem de contratação, as variáveis de condições são **pré-preenchidas com os padrões** (editáveis).
Versões anteriores (v1 de produção) preservadas; v2 não chegou a nenhum banco compartilhado, por isso foi ajustada no lugar. Aprovação jurídica e ativação continuam pelas funções oficiais.

## 5. Testes desta rodada

- TypeScript: `commercial-contract-terms.test.ts` (12) + suítes de contratos, emissão, composição, dispensa e Voltar: **127 passam**; `tsc` limpo.
- SQL em schema completo real (ROLLBACK): `commercial-contract-terms-assertions.sql` (permissões, auditoria, limites, snapshot imutável, independência dos padrões,
  suspensão intacta, dispensa) OK; reexecutados `commercial-contract-templates-v2-assertions.sql` e `commercial-contract-waiver-assertions.sql` com os modelos regenerados: OK.
- Não executado: verificação visual autenticada da nova tela (sem sessão/dados reais); teste fica para a publicação autorizada.

## 6. Pendências reais (lista única)

**Aprovação jurídica (7 minutas)** — revisar em especial: consequência do cancelamento ("valores do período do aviso e dos serviços executados permanecem devidos");
suspensão/restabelecimento; responsabilidade; LGPD; assinatura eletrônica; texto da assinatura impressa (rescisão "sem multa, com devolução proporcional" herdada da v1);
**se "Santa Rosa do Sul – SC" corresponde à comarca competente** (o modelo diz "foro de …"); texto da renovação automática caso seja ativada.

**Decisões do proprietário: todas fechadas (módulo encerrado em 01/12/2026)**
1. Cancelamento parcial de pacote: preservar os valores individuais acordados, salvo condição específica na proposta. (Aplicado no padrão.)
2. Permuta, comodato e cortesia: usar os campos existentes. (Nenhuma alteração necessária.)
3. Caução e diária de atraso: iniciam zeradas (R$ 0,00), editáveis na revisão. (Aplicado.)
4. Suspensão automática: **somente painéis LED**, exclusivamente por inadimplência após a tolerância contratual (início 10 dias), restabelecimento automático após a regularização confirmada pelo Jornal IR, só do serviço do débito; demais modalidades seguem manuais. O código já cumpre isso (seção 3); **a ativação em produção não foi feita**: depende de, na publicação autorizada, (a) aplicar as migrations, (b) definir o padrão operacional com `altnix_configure_finance_default(<ator>, 10)` e (c) marcar cada serviço LED vinculado em modo `inherit` (`altnix_configure_service_finance_mode`), reaproveitando as telas/ações existentes de autorização operacional. Notificações de suspensão e restabelecimento já existem (`service_suspended`/`service_restored`) e dependem de modelos/flags próprios, também não ativados.

**Publicação (nada feito; só com autorização)**
- Aplicar no Jornal IR, nesta ordem: `20261130100000`, `20261130110000`, `20261201100000` (sem a última, o botão "Revisar condições" não grava e a emissão fica bloqueada).
- Publicar Jornal IR → Informativo → Platform; aprovar/ativar a v2 e o genérico pelo fluxo oficial; cadastrar Dados da empresa e representante; emitir o plano de cobrança antes da minuta.
- Script de classificação do R$ 5,00 continua preparado e não executado.
