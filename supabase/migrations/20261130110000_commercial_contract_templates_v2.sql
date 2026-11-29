-- Modelos de contrato comerciais — REVISÃO CONSOLIDADA (30/11/2026). PREPARADA LOCALMENTE; NÃO aplicada em produção.
--
-- Cria a VERSÃO 2 dos seis modelos existentes (as v1 permanecem intactas, imutáveis e consultáveis) e o novo modelo
-- genérico (commercial_generic v1) para redes sociais, pacotes e demais serviços cadastrados.
--
-- Pelo banco (contract_templates_force_safe_insert) toda linha inserida entra INATIVA, sem modo de teste e SEM
-- aprovação jurídica. Nada aqui registra aprovação nem ativa modelo: a aprovação é feita por admin/proprietário via
-- record_contract_template_legal_approval e a ativação via set_contract_template_active, sobre a versão mais
-- recente (v2). Como só a versão mais recente pode ser aprovada/ativada, a v1 deixa de ser candidata.
--
-- Preenchimento: os textos usam {{servicos.clausulas}} (cláusula 2 por serviço: valor individual e total, vigência,
-- local, entrega, renovação, encerramento e independência), {{pagamento.condicao}}/{{pagamento.vencimentos}}
-- (venda + títulos do Financeiro), {{venda.vigencia}}, {{venda.descricao}}, {{cliente.qualificacao}} e
-- {{contratada.*}} (Dados da empresa). Nenhuma multa, percentual, prazo ou obrigação comercial é fixa no texto:
-- as condições (encargos_inadimplencia, tolerancia_inadimplencia_dias, prazo_cancelamento_dias, prazo_material_horas,
-- criterio_compensacao, comarca_foro, regra_renovacao, cancelamento_parcial_pacote, e na locação valor_caucao,
-- valor_diaria_atraso e logistica_retirada_entrega) vêm das CONDIÇÕES ACORDADAS da contratação
-- (commercial_contract_package_terms, snapshot da revisão), preenchidas a partir dos padrões configuráveis
-- (commercial_contract_default_terms, migration 20261201100000). Multa e juros em 0% resultam em texto sem encargo.
-- Esta versão 2 ainda não foi aplicada em nenhum banco compartilhado; por isso foi ajustada no lugar (a v1 de produção
-- permanece intacta).
--
-- Idempotente (on conflict do nothing). Não altera dados existentes.

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '185205bd-59d3-4bbf-b1f2-7dcd3e0a54e2', 'aa5ffd76-06f4-477c-9ee1-1423a5c074fe', 2,
  'Assinatura anual do jornal impresso (MINUTA v2)',
  'Versão 2 (revisão consolidada, 30/11/2026). Mecanismo institucional: preenche cliente e contrato automaticamente; a CONTRATADA vem do cabeçalho gerado pelos Dados da empresa. Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação.',
  'assinaturas',
  'institutional',
  $content$CONTRATO DE ASSINATURA DO JORNAL INFORMATIVO REGIONAL — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

CONTRATANTE: {{cliente.nome}}, CPF/CNPJ {{cliente.cpf_cnpj}}, com endereço em {{cliente.endereco}}.
CONTRATADA: a empresa qualificada no cabeçalho deste documento (Dados cadastrais da CONTRATADA).
Contrato: {{contrato.referencia}}.

1. OBJETO
{{contrato.objeto}}

2. VALOR, PAGAMENTO E INADIMPLÊNCIA
2.1 Valor: {{contrato.valor}}, pagável conforme {{forma_pagamento}}.
2.2 {{encargos_inadimplencia}}
2.3 Persistindo o inadimplemento por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a entrega do jornal até a regularização do pagamento, restabelecendo-a em seguida.

3. VIGÊNCIA E RENOVAÇÃO
De {{contrato.vigencia_inicio}} a {{contrato.vigencia_fim}}. Renovação: {{condicao_renovacao}}.

4. ENTREGA
{{periodicidade_entrega}}

5. OBRIGAÇÕES DO CONTRATANTE
Manter atualizado o endereço de entrega e efetuar o pagamento nos prazos acordados.

6. OBRIGAÇÕES DA CONTRATADA
Garantir a entrega regular, salvo caso fortuito ou força maior, e comunicar qualquer interrupção programada com antecedência razoável.

7. RESCISÃO
Qualquer parte pode rescindir a qualquer momento, mediante comunicação com {{aviso_rescisao_dias}} dias de antecedência, sem multa, respeitada a devolução proporcional de valores já pagos e não usufruídos.

8. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

9. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

10. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: {{data.hoje}}.

_____________________________          _____________________________
CONTRATANTE                             CONTRATADA$content$,
  '[
  {
    "key": "periodicidade_entrega",
    "label": "Periodicidade e quantidade de exemplares entregues",
    "required": true
  },
  {
    "key": "forma_pagamento",
    "label": "Forma de pagamento",
    "required": true
  },
  {
    "key": "condicao_renovacao",
    "label": "Condição de renovação da assinatura (padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "aviso_rescisao_dias",
    "label": "Antecedência (dias) do aviso prévio de rescisão (padrão: aviso de cancelamento)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '6b088cde-75fd-454b-a101-136c15126509', '90d20f4d-d50f-4bb2-a393-e705b00c0e5e', 2,
  'Publicidade no jornal impresso (MINUTA v2)',
  'Versão 2 (revisão consolidada, 30/11/2026): usa os dados já cadastrados (cliente, empresa, venda, serviços e financeiro). Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação. Selecionável automaticamente para vendas com canal newspaper.',
  'commercial_newspaper',
  'commercial',
  $content$VEICULAÇÃO DE PUBLICIDADE IMPRESSA — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, representada por {{contratada.representante}}.

As partes acima ajustam o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}.

1. OBJETO
Veiculação de publicidade em edição(ões) impressa(s) do Jornal Informativo Regional. Os serviços, quantidades, valores, vigência, local e condições específicas de cada um constam na cláusula 2 e no Anexo Operacional, que integram este contrato.

{{servicos.clausulas}}

3. PREÇO E PAGAMENTO
3.1 Valor total: {{venda.valor}}. O valor individual de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os títulos de cobrança de cada vencimento são emitidos pela CONTRATADA no seu sistema financeiro.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato nem serviços não relacionados ao débito.
4.3 A suspensão decorre apenas de cobrança vencida e devida do próprio serviço; não decorre de cobrança cancelada, indevida ou de teste.
4.4 Confirmada a regularização financeira, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL PUBLICITÁRIO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

6. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}

7. CANCELAMENTO E RESCISÃO
7.1 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE de {{prazo_cancelamento_dias}} dias; os valores relativos ao período do aviso e aos serviços já executados permanecem devidos.
7.2 O cancelamento ou o encerramento de um serviço não cancela os demais.
7.3 Em caso de descumprimento de obrigação contratual pela outra parte, a parte inocente pode rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.

8. RESPONSABILIDADES
A CONTRATADA presta os serviços com diligência, conforme descritos na cláusula 2, e responde pelos danos diretos comprovadamente causados por falha na sua prestação, nos termos da lei. Nenhuma das partes responde por caso fortuito ou força maior.

9. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

10. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

11. DISPOSIÇÕES GERAIS
11.1 O Anexo Operacional, com os dados da venda {{venda.referencia}} e de cada serviço, integra este contrato.
11.2 Cada serviço tem vigência, valor e encerramento próprios e independentes dos demais.
11.3 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.

12. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: conforme registro da assinatura eletrônica.

_____________________________          _____________________________
CONTRATANTE                             CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material publicitário (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; automática desativada por padrão)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento (condições acordadas)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'efa255a5-8d28-4ac4-ba2f-6cd295f4fe89', 'ef6e4d9f-fc3d-4358-8700-d7986f6bd0b7', 2,
  'Publicidade digital — site (MINUTA v2)',
  'Versão 2 (revisão consolidada, 30/11/2026): usa os dados já cadastrados (cliente, empresa, venda, serviços e financeiro). Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação. Selecionável automaticamente para vendas com canal website.',
  'commercial_website',
  'commercial',
  $content$PUBLICIDADE DIGITAL — SITE — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, representada por {{contratada.representante}}.

As partes acima ajustam o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}.

1. OBJETO
Veiculação de publicidade digital no site do Jornal Informativo Regional. Os serviços, quantidades, valores, vigência, local e condições específicas de cada um constam na cláusula 2 e no Anexo Operacional, que integram este contrato.

{{servicos.clausulas}}

3. PREÇO E PAGAMENTO
3.1 Valor total: {{venda.valor}}. O valor individual de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os títulos de cobrança de cada vencimento são emitidos pela CONTRATADA no seu sistema financeiro.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato nem serviços não relacionados ao débito.
4.3 A suspensão decorre apenas de cobrança vencida e devida do próprio serviço; não decorre de cobrança cancelada, indevida ou de teste.
4.4 Confirmada a regularização financeira, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL PUBLICITÁRIO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

6. MÉTRICAS
{{metricas_acordadas}}. A CONTRATADA não garante resultado comercial, apenas a exibição conforme especificado.

7. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}

8. CANCELAMENTO E RESCISÃO
8.1 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE de {{prazo_cancelamento_dias}} dias; os valores relativos ao período do aviso e aos serviços já executados permanecem devidos.
8.2 O cancelamento ou o encerramento de um serviço não cancela os demais.
8.3 Em caso de descumprimento de obrigação contratual pela outra parte, a parte inocente pode rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.

9. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a exibição ou veiculação contratada, por causa imputável à CONTRATADA, aplica-se o seguinte critério de compensação: {{criterio_compensacao}}.

10. RESPONSABILIDADES
A CONTRATADA presta os serviços com diligência, conforme descritos na cláusula 2, e responde pelos danos diretos comprovadamente causados por falha na sua prestação, nos termos da lei. Nenhuma das partes responde por caso fortuito ou força maior.

11. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

12. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

13. DISPOSIÇÕES GERAIS
13.1 O Anexo Operacional, com os dados da venda {{venda.referencia}} e de cada serviço, integra este contrato.
13.2 Cada serviço tem vigência, valor e encerramento próprios e independentes dos demais.
13.3 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.

14. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: conforme registro da assinatura eletrônica.

_____________________________          _____________________________
CONTRATANTE                             CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material publicitário (condições acordadas)",
    "required": true
  },
  {
    "key": "metricas_acordadas",
    "label": "Métricas acordadas (impressões, cliques, período)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Compensação por indisponibilidade técnica (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; automática desativada por padrão)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento (condições acordadas)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '20d4fd90-4268-4d41-b1fd-f9ce94c17470', '34400bd0-6642-4d02-b79a-263b134ac239', 2,
  'Publicidade em painel LED (MINUTA v2)',
  'Versão 2 (revisão consolidada, 30/11/2026): usa os dados já cadastrados (cliente, empresa, venda, serviços e financeiro). Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação. Selecionável automaticamente para vendas com canal led_panel; o local de cada painel vem das condições do serviço.',
  'commercial_led_panel',
  'commercial',
  $content$PUBLICIDADE EM PAINEL LED — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, representada por {{contratada.representante}}.

As partes acima ajustam o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}.

1. OBJETO
Exibição de conteúdo publicitário em painel LED, nos locais e períodos indicados. Os serviços, quantidades, valores, vigência, local e condições específicas de cada um constam na cláusula 2 e no Anexo Operacional, que integram este contrato.

{{servicos.clausulas}}

3. PREÇO E PAGAMENTO
3.1 Valor total: {{venda.valor}}. O valor individual de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os títulos de cobrança de cada vencimento são emitidos pela CONTRATADA no seu sistema financeiro.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato nem serviços não relacionados ao débito.
4.3 A suspensão decorre apenas de cobrança vencida e devida do próprio serviço; não decorre de cobrança cancelada, indevida ou de teste.
4.4 Confirmada a regularização financeira, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL PUBLICITÁRIO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

6. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}

7. CANCELAMENTO E RESCISÃO
7.1 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE de {{prazo_cancelamento_dias}} dias; os valores relativos ao período do aviso e aos serviços já executados permanecem devidos.
7.2 O cancelamento ou o encerramento de um serviço não cancela os demais.
7.3 Em caso de descumprimento de obrigação contratual pela outra parte, a parte inocente pode rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.

8. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a exibição ou veiculação contratada, por causa imputável à CONTRATADA, aplica-se o seguinte critério de compensação: {{criterio_compensacao}}.

9. RESPONSABILIDADES
A CONTRATADA presta os serviços com diligência, conforme descritos na cláusula 2, e responde pelos danos diretos comprovadamente causados por falha na sua prestação, nos termos da lei. Nenhuma das partes responde por caso fortuito ou força maior.

10. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

11. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

12. DISPOSIÇÕES GERAIS
12.1 O Anexo Operacional, com os dados da venda {{venda.referencia}} e de cada serviço, integra este contrato.
12.2 Cada serviço tem vigência, valor e encerramento próprios e independentes dos demais.
12.3 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.

13. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: conforme registro da assinatura eletrônica.

_____________________________          _____________________________
CONTRATANTE                             CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material publicitário (condições acordadas)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Compensação por indisponibilidade técnica (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; automática desativada por padrão)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento (condições acordadas)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'dbd1f9e6-d752-4353-920e-96cd6c76d5cc', 'a93bebd6-5275-4ab3-8c61-d094d0231dfc', 2,
  'Contratação combinada de vários serviços (MINUTA v2)',
  'Versão 2 (revisão consolidada, 30/11/2026): usa os dados já cadastrados (cliente, empresa, venda, serviços e financeiro). Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação. Selecionável automaticamente quando a contratação usa documento único (document_mode combined); cada serviço mantém suas condições na cláusula 2.',
  'commercial_combined',
  'commercial',
  $content$CONTRATAÇÃO COMBINADA DE VÁRIOS SERVIÇOS — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, representada por {{contratada.representante}}.

As partes acima ajustam o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}.

1. OBJETO
Contratação combinada dos serviços detalhados na cláusula 2, que formam um único instrumento sem perder as condições individuais de cada serviço. Os serviços, quantidades, valores, vigência, local e condições específicas de cada um constam na cláusula 2 e no Anexo Operacional, que integram este contrato.

{{servicos.clausulas}}

3. PREÇO E PAGAMENTO
3.1 Valor total: {{venda.valor}}. O valor individual de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os títulos de cobrança de cada vencimento são emitidos pela CONTRATADA no seu sistema financeiro.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato nem serviços não relacionados ao débito.
4.3 A suspensão decorre apenas de cobrança vencida e devida do próprio serviço; não decorre de cobrança cancelada, indevida ou de teste.
4.4 Confirmada a regularização financeira, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. CONDIÇÕES ESPECÍFICAS DE CADA SERVIÇO
5.1 Aplicam-se a cada serviço as condições técnicas e operacionais da cláusula 2 e do Anexo Operacional. O valor do pacote representa a contratação conjunta e pode refletir condição comercial diferenciada em relação à soma dos serviços contratados separadamente.
5.2 Em caso de cancelamento parcial, {{cancelamento_parcial_pacote}}.

6. MATERIAL PUBLICITÁRIO
6.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
6.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
6.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

7. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}

8. CANCELAMENTO E RESCISÃO
8.1 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE de {{prazo_cancelamento_dias}} dias; os valores relativos ao período do aviso e aos serviços já executados permanecem devidos.
8.2 O cancelamento ou o encerramento de um serviço não cancela os demais.
8.3 Em caso de descumprimento de obrigação contratual pela outra parte, a parte inocente pode rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.

9. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a exibição ou veiculação contratada, por causa imputável à CONTRATADA, aplica-se o seguinte critério de compensação: {{criterio_compensacao}}.

10. RESPONSABILIDADES
A CONTRATADA presta os serviços com diligência, conforme descritos na cláusula 2, e responde pelos danos diretos comprovadamente causados por falha na sua prestação, nos termos da lei. Nenhuma das partes responde por caso fortuito ou força maior.

11. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

12. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

13. DISPOSIÇÕES GERAIS
13.1 O Anexo Operacional, com os dados da venda {{venda.referencia}} e de cada serviço, integra este contrato.
13.2 Cada serviço tem vigência, valor e encerramento próprios e independentes dos demais.
13.3 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.

14. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: conforme registro da assinatura eletrônica.

_____________________________          _____________________________
CONTRATANTE                             CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material publicitário (condições acordadas)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Compensação por indisponibilidade técnica (condições acordadas)",
    "required": true
  },
  {
    "key": "cancelamento_parcial_pacote",
    "label": "Cancelamento parcial de pacote (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; automática desativada por padrão)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento (condições acordadas)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'def38939-cbf2-4234-88cf-4526e1a8052d', 'def38939-cbf2-4234-88cf-4526e1a8052d', 1,
  'Serviços de publicidade e divulgação — modelo genérico (MINUTA v1)',
  'Novo modelo genérico (30/11/2026) para serviços sem modelo próprio: redes sociais, pacotes e demais serviços cadastrados (canais social_media, package e other). Usado só em documentos individuais. Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação.',
  'commercial_generic',
  'commercial',
  $content$SERVIÇOS DE PUBLICIDADE E DIVULGAÇÃO — MODELO GENÉRICO (MINUTA V1) — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, representada por {{contratada.representante}}.

As partes acima ajustam o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}.

1. OBJETO
Prestação do serviço descrito na cláusula 2 e na descrição da contratação: {{venda.descricao}}. Os serviços, quantidades, valores, vigência, local e condições específicas de cada um constam na cláusula 2 e no Anexo Operacional, que integram este contrato.

{{servicos.clausulas}}

3. PREÇO E PAGAMENTO
3.1 Valor total: {{venda.valor}}. O valor individual de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os títulos de cobrança de cada vencimento são emitidos pela CONTRATADA no seu sistema financeiro.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato nem serviços não relacionados ao débito.
4.3 A suspensão decorre apenas de cobrança vencida e devida do próprio serviço; não decorre de cobrança cancelada, indevida ou de teste.
4.4 Confirmada a regularização financeira, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL E INFORMAÇÕES DO CONTRATANTE
5.1 Quando o serviço depender de material ou informações do CONTRATANTE, ele os fornecerá com antecedência mínima de {{prazo_material_horas}} horas da data de início do serviço, nas especificações informadas pela CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material que fornecer e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material ou informações fornecidos fora do prazo ou em desacordo com as especificações.

6. PACOTES E CANCELAMENTO PARCIAL
Tratando-se de pacote, em caso de cancelamento parcial, {{cancelamento_parcial_pacote}}.

7. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}

8. CANCELAMENTO E RESCISÃO
8.1 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE de {{prazo_cancelamento_dias}} dias; os valores relativos ao período do aviso e aos serviços já executados permanecem devidos.
8.2 O cancelamento ou o encerramento de um serviço não cancela os demais.
8.3 Em caso de descumprimento de obrigação contratual pela outra parte, a parte inocente pode rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.

9. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a exibição ou veiculação contratada, por causa imputável à CONTRATADA, aplica-se o seguinte critério de compensação: {{criterio_compensacao}}.

10. RESPONSABILIDADES
A CONTRATADA presta os serviços com diligência, conforme descritos na cláusula 2, e responde pelos danos diretos comprovadamente causados por falha na sua prestação, nos termos da lei. Nenhuma das partes responde por caso fortuito ou força maior.

11. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

12. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

13. DISPOSIÇÕES GERAIS
13.1 O Anexo Operacional, com os dados da venda {{venda.referencia}} e de cada serviço, integra este contrato.
13.2 Cada serviço tem vigência, valor e encerramento próprios e independentes dos demais.
13.3 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.

14. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: conforme registro da assinatura eletrônica.

_____________________________          _____________________________
CONTRATANTE                             CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material publicitário (condições acordadas)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Compensação por indisponibilidade técnica (condições acordadas)",
    "required": true
  },
  {
    "key": "cancelamento_parcial_pacote",
    "label": "Cancelamento parcial de pacote (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; automática desativada por padrão)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento (condições acordadas)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '2a5fff19-b3a0-422f-ab36-2d9651a10f42', 'e1e1ec1a-c2ab-4af0-907a-755e7bbd8a53', 2,
  'Locação de equipamentos (MINUTA v2)',
  'Versão 2 (revisão consolidada, 30/11/2026): usa os dados já cadastrados (cliente, empresa, venda, serviços e financeiro). Minuta pendente de aprovação jurídica; não ativar sem registro de aprovação. Selecionável automaticamente para vendas com canal equipment_rental; o inventário e a vistoria continuam no módulo de locações.',
  'commercial_equipment_rental',
  'commercial',
  $content$CONTRATO DE LOCAÇÃO DE EQUIPAMENTOS — MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO.

LOCATÁRIO: {{cliente.qualificacao}}
LOCADORA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, representada por {{contratada.representante}}.

As partes acima ajustam o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}.

1. OBJETO
Locação de equipamento(s) da LOCADORA ao LOCATÁRIO. Os serviços, quantidades, valores, vigência, local e condições específicas de cada um constam na cláusula 2 e no Anexo Operacional, que integram este contrato.

{{servicos.clausulas}}

3. PREÇO E PAGAMENTO
3.1 Valor total: {{venda.valor}}. O valor individual de cada item locado consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Caução: {{valor_caucao}}.
3.5 {{encargos_inadimplencia}}

4. LOGÍSTICA
{{logistica_retirada_entrega}}

5. VISTORIA
A entrega e a devolução do equipamento serão registradas por vistoria (estado, acessórios e eventuais avarias), no módulo de locações da LOCADORA.

6. RESPONSABILIDADE POR DANOS
O LOCATÁRIO responde por danos ou perda do equipamento durante o período de locação, deduzidos do valor da caução quando houver, ou cobrados separadamente quando o dano exceder a caução.

7. ATRASO NA DEVOLUÇÃO
A devolução fora do prazo acordado gera cobrança adicional de {{valor_diaria_atraso}} por dia de atraso.

8. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}

9. CANCELAMENTO E RESCISÃO
9.1 O cancelamento da locação depende de aviso prévio escrito do LOCATÁRIO de {{prazo_cancelamento_dias}} dias; os valores relativos ao período do aviso e aos serviços já executados permanecem devidos.
9.2 O cancelamento ou o encerramento de um item não cancela os demais.
9.3 Em caso de descumprimento de obrigação contratual pela outra parte, a parte inocente pode rescindir o item afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.

10. PROTEÇÃO DE DADOS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD) e adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

11. ASSINATURA ELETRÔNICA
Este contrato é firmado por assinatura eletrônica, por meio da plataforma de assinatura utilizada pela CONTRATADA, que registra data, hora e demais evidências técnicas de cada assinatura. As partes reconhecem a assinatura eletrônica como forma válida de comprovar a autoria e a integridade do documento, nos termos da legislação aplicável.

12. DISPOSIÇÕES GERAIS
12.1 O Anexo Operacional, com os dados da venda {{venda.referencia}} e de cada serviço, integra este contrato.
12.2 Cada serviço tem vigência, valor e encerramento próprios e independentes dos demais.
12.3 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.

13. FORO
Fica eleito o foro de {{comarca_foro}}, respeitada a legislação aplicável, para dirimir controvérsias deste contrato.

Local e data: conforme registro da assinatura eletrônica.

_____________________________          _____________________________
LOCATÁRIO                             LOCADORA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada",
    "required": true
  },
  {
    "key": "valor_caucao",
    "label": "Caução (definida na contratação; \"Não se aplica\" se não houver)",
    "required": true
  },
  {
    "key": "logistica_retirada_entrega",
    "label": "Logística de retirada e entrega (definida na contratação)",
    "required": true
  },
  {
    "key": "valor_diaria_atraso",
    "label": "Diária de atraso na devolução (definida na contratação)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (multa e juros das condições acordadas; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; automática desativada por padrão)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;
