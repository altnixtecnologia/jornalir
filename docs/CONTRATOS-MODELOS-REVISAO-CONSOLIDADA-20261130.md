# Modelos de contratos comerciais — revisão consolidada (30/11/2026)

**Estado: PREPARADO LOCALMENTE. Nenhuma migration aplicada em produção. Nenhum modelo aprovado ou ativado.** Todos os textos são
minutas pendentes de aprovação jurídica (o banco impede, por trigger, que uma linha nova entre ativa ou aprovada).

## 1. O que foi feito

Reaproveitada integralmente a estrutura existente (`contract_templates` versionada, `assign_commercial_contract_default_templates`,
`renderCommercialLegalDraft`, `compileCommercialDocuments`, `buildContractTemplatePdf`, assinador comercial). Nada paralelo.

| # | Modelo | Categoria | Seleção automática | Versão nova | Versão anterior |
|---|---|---|---|---|---|
| 1 | Assinatura do jornal impresso | `assinaturas` (contrato institucional, mecanismo A) | manual (assinaturas não passam pelo pipeline de vendas) | v2 | v1 preservada |
| 2 | Publicidade no jornal impresso | `commercial_newspaper` | canal `newspaper` | v2 | v1 preservada |
| 3 | Publicidade digital — site | `commercial_website` | canal `website` | v2 | v1 preservada |
| 4 | Publicidade em painel LED | `commercial_led_panel` | canal `led_panel` | v2 | v1 preservada |
| 5 | Locação de equipamentos | `commercial_equipment_rental` | canal `equipment_rental` | v2 | v1 preservada |
| 6 | Contratação combinada | `commercial_combined` | documento único (`combined`) | v2 | v1 preservada |
| 7 | **Genérico (novo)**: redes sociais, pacotes e demais serviços | `commercial_generic` | canais `social_media`, `package`, `other` (documento individual) | v1 | — |

Migration local: `supabase/migrations/20261130110000_commercial_contract_templates_v2.sql` (idempotente; versões 1 intactas e imutáveis).
Como só a versão mais recente pode ser aprovada/ativada, a aprovação jurídica e a ativação passam a ser feitas **na v2** (e no genérico).

### Preenchimento automático (nada é digitado de novo)
Os modelos usam: `{{cliente.qualificacao}}` (cadastro, CPF/CNPJ, representante), `{{contratada.*}}` (Configurações → Dados da empresa e
representante escolhido), `{{servicos.clausulas}}` (cláusula 2 por serviço: valor individual e total, vigência, local, entrega, renovação,
encerramento e independência entre serviços), `{{venda.valor}}`, `{{venda.referencia}}`, `{{venda.vigencia}}`, `{{venda.descricao}}`,
`{{pagamento.condicao}}` (à vista, parcelado, permuta, comodato, cortesia ou outra, conforme a venda) e `{{pagamento.vencimentos}}`
(vencimentos e valores dos títulos já emitidos no Financeiro central; sem plano completo o campo **bloqueia** em vez de presumir datas; sem
cobrança em dinheiro vale "não se aplica"). O Anexo Operacional continua sendo anexado automaticamente.

### Correções de código encontradas na revisão
1. A **verificação antes da revisão jurídica** e o **PDF de conferência** não incluíam a contratada nem as cláusulas por serviço (só a emissão
   incluía): com os modelos que declaram `contratada.*` o operador teria de redigitar dados já cadastrados. Os três caminhos agora usam o mesmo
   mapa de variáveis (`commercialPredefinedVariables` + `loadCommercialTemplateContext`).
2. A tela de preparação pedia os quatro campos `contratada.*` mesmo com os Dados da empresa cadastrados. Agora só pede se a empresa não estiver
   cadastrada (único jeito de preencher nesse caso).

### Contratos anteriores do Altnix Informativo
Não há texto jurídico no Informativo; o que existia eram as modalidades comerciais (mensalidade normal, brinde/demonstração, comodato,
permuta) e as regras operacionais. Foram reaproveitadas como condições da venda no Jornal IR (`cash`, `installments`, `trade`, `bailment`,
`courtesy`, `other`), a independência por serviço, a renovação padrão "sem renovação automática" e a tolerância por serviço (0 a 30 dias,
decisão humana por serviço). O contrato permanente do Informativo Regional não foi tocado.

## 2. Cláusulas consolidadas (todos os modelos comerciais)

Objeto · serviços (cláusula 2 automática) · preço e pagamento · inadimplência, suspensão e restabelecimento **por serviço** · material publicitário
(impresso, site, LED, combinado, genérico) · vigência e renovação · cancelamento e rescisão · indisponibilidade técnica e compensação (site, LED,
combinado, genérico) · responsabilidades · proteção de dados (LGPD) · assinatura eletrônica · disposições gerais (múltiplos serviços, anexo, aditivo)
· foro. A locação mantém logística, vistoria, responsabilidade por danos e atraso na devolução. Nenhum modelo contém multa, percentual, prazo ou valor
fixo: tudo isso é variável nomeada (abaixo).

## 3. Como aprovar e ativar (fluxo oficial, não executado)
1. Aplicar as migrations `20261130100000` e `20261130110000` no Jornal IR (nessa ordem; só com autorização).
2. Revisão jurídica de cada v2 + genérico; `record_contract_template_legal_approval` (admin/proprietário, com parecer e evidência).
3. `set_contract_template_active` (só a versão mais recente e aprovada).
4. Cadastrar Dados da empresa e representante com poderes vigentes; emitir o plano de cobrança no Financeiro antes da minuta/emissão.

## 4. LISTA ÚNICA de pendências (proprietário e jurídico)

> **ATUALIZAÇÃO 01/12/2026:** o proprietário definiu as condições; ver `CONTRATOS-CONDICOES-COMERCIAIS-20261201.md` (seção 6 traz as pendências que restam). A tabela abaixo é histórica; `prazo_material_dias` virou `prazo_material_horas`.

### 4.1 Decisões comerciais do proprietário (HISTÓRICO) (viram texto fixo numa nova versão do modelo ou são digitadas por documento)
| # | Decisão | Variável | Modelos |
|---|---|---|---|
| 1 | Encargos por atraso (multa e juros) | `encargos_inadimplencia` | todos |
| 2 | Dias de tolerância após o vencimento antes de suspender o serviço (0 a 30, igual ao limite do sistema) | `tolerancia_inadimplencia_dias` | assinatura, impresso, site, LED, combinado, genérico |
| 3 | Antecedência mínima para cancelar sem perda de valor | `prazo_cancelamento_dias` | impresso, site, LED, combinado, genérico, locação |
| 4 | Antecedência para entrega do material publicitário | `prazo_material_dias` | impresso, site, LED, combinado, genérico |
| 5 | Critério de compensação por indisponibilidade técnica (a v1 do LED dizia "exibição adicional equivalente, sem reembolso em dinheiro": confirmar se é a política) | `criterio_compensacao` | site, LED, combinado, genérico |
| 6 | Comarca do foro | `comarca_foro` | todos |
| 7 | Assinatura impressa: renovação automática (com aviso de quantos dias) ou sem renovação automática; antecedência de rescisão; confirmar o texto herdado da v1 "sem multa, com devolução proporcional" | `condicao_renovacao`, `aviso_rescisao_dias` | assinatura |
| 8 | Locação: valor da diária de atraso e política de caução | `valor_diaria_atraso`, `valor_caucao` | locação |
| 9 | Pacote combinado: o que ocorre com o preço do pacote em cancelamento parcial | (texto) | combinado |
| 10 | Permuta, comodato e cortesia: basta a descrição da venda ou são necessários campos próprios (bem/serviço trocado, prazo, devolução) | `venda.descricao` | todos |
| 11 | Confirmar a renovação padrão já existente no sistema ("sem renovação automática; depende de novo ajuste") | — | todos |

Por contratação (não é decisão): métricas do site (`metricas_acordadas`), logística de retirada/entrega (`logistica_retirada_entrega`) e
periodicidade/quantidade de exemplares da assinatura (`periodicidade_entrega`).

### 4.2 Aprovação jurídica (7 minutas)
Revisar, em especial: responsabilidade (diretos comprovados), proteção de dados, referência à validade da assinatura eletrônica, rescisão por
descumprimento, suspensão por inadimplência e restabelecimento, cláusula de independência dos serviços e o texto da assinatura impressa (a
CONTRATADA é identificada pelo cabeçalho gerado a partir dos Dados da empresa, que precisam estar cadastrados). Registrar o parecer pelo fluxo oficial.

### 4.3 Configuração necessária para emitir contrato formal
Dados da empresa + representante com poderes vigentes (Configurações); plano de cobrança emitido no Financeiro; modelos v2 aprovados e ativos.

## 5. Validação executada (local)
`apps/sistema/test/commercial-contract-templates-v2.test.ts` (15): estrutura e versões, ausência de aprovação/ativação, `ContractTemplateService` real,
variáveis declaradas × usadas, ausência de número comercial fixo, preenchimento automático (PJ e PF, individual e combinado, todas as condições de
pagamento), campos pendentes por nome, minuta em PDF pelo gerador do assinador, canais cobertos, três caminhos com o mesmo preenchimento e tela de
preparação. SQL em schema completo (rollback): `tests/security/commercial-contract-templates-v2-assertions.sql` (inativos, v1 preservada, v1 não
aprovável/ativável após a v2, caminho oficial de aprovação/ativação só em teste, seleção automática por canal incluindo o genérico, combinado e dispensa).
