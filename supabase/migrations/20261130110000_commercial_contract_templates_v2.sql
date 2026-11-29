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
-- {{contratada.*}} (Dados da empresa). Nenhuma multa, percentual, prazo ou obrigação comercial foi inventada:
-- tudo o que depende de decisão do proprietário é variável nomeada (encargos_inadimplencia,
-- tolerancia_inadimplencia_dias, prazo_cancelamento_dias, prazo_material_dias, criterio_compensacao,
-- comarca_foro, valor_diaria_atraso, condicao_renovacao, aviso_rescisao_dias) e fica pendente até ele decidir;
-- depois da decisão basta publicar uma nova versão com o texto fixo.
--
-- Idempotente (on conflict do nothing). Não altera dados existentes.

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '5465fe55-5587-470c-9dd6-9c9c166659f4', 'aa5ffd76-06f4-477c-9ee1-1423a5c074fe', 2,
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
2.2 O atraso no pagamento sujeita o CONTRATANTE a {{encargos_inadimplencia}}.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "label": "Condição de renovação da assinatura (decisão do proprietário: automática com aviso de X dias, ou sem renovação automática)",
    "required": true
  },
  {
    "key": "aviso_rescisao_dias",
    "label": "Antecedência (dias) para rescisão sem multa (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Dias de tolerância após o vencimento antes de suspender o serviço (decisão do proprietário, 0 a 30)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'b76047ae-086e-4d32-b9b5-80f3efccc360', '90d20f4d-d50f-4bb2-a393-e705b00c0e5e', 2,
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
4.1 O atraso no pagamento de qualquer vencimento sujeita o CONTRATANTE a {{encargos_inadimplencia}}.
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato.
4.3 Regularizado o pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.4 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL PUBLICITÁRIO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_dias}} dias da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

6. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. Salvo disposição diversa no campo "Renovação" do próprio serviço, não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.

7. CANCELAMENTO E RESCISÃO
7.1 O CONTRATANTE pode solicitar o cancelamento de um serviço com antecedência mínima de {{prazo_cancelamento_dias}} dias da data de início da veiculação ou do fechamento da edição; solicitações feitas em prazo menor não geram restituição proporcional do valor do período.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "key": "prazo_material_dias",
    "label": "Antecedência (dias) para entrega do material publicitário (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Dias de tolerância após o vencimento antes de suspender o serviço (decisão do proprietário, 0 a 30)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Antecedência mínima (dias) para cancelamento sem perda de valor (decisão do proprietário)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'ac091587-3af2-4f44-8074-70265d546ce6', 'ef6e4d9f-fc3d-4358-8700-d7986f6bd0b7', 2,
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
4.1 O atraso no pagamento de qualquer vencimento sujeita o CONTRATANTE a {{encargos_inadimplencia}}.
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato.
4.3 Regularizado o pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.4 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL PUBLICITÁRIO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_dias}} dias da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

6. MÉTRICAS
{{metricas_acordadas}}. A CONTRATADA não garante resultado comercial, apenas a exibição conforme especificado.

7. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. Salvo disposição diversa no campo "Renovação" do próprio serviço, não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.

8. CANCELAMENTO E RESCISÃO
8.1 O CONTRATANTE pode solicitar o cancelamento de um serviço com antecedência mínima de {{prazo_cancelamento_dias}} dias da data de início da veiculação ou do fechamento da edição; solicitações feitas em prazo menor não geram restituição proporcional do valor do período.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "key": "prazo_material_dias",
    "label": "Antecedência (dias) para entrega do material publicitário (decisão do proprietário)",
    "required": true
  },
  {
    "key": "metricas_acordadas",
    "label": "Métricas acordadas (impressões, cliques, período)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Critério de compensação por indisponibilidade técnica (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Dias de tolerância após o vencimento antes de suspender o serviço (decisão do proprietário, 0 a 30)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Antecedência mínima (dias) para cancelamento sem perda de valor (decisão do proprietário)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '8393411c-5f00-4825-b31c-dd8048764002', '34400bd0-6642-4d02-b79a-263b134ac239', 2,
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
4.1 O atraso no pagamento de qualquer vencimento sujeita o CONTRATANTE a {{encargos_inadimplencia}}.
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato.
4.3 Regularizado o pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.4 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL PUBLICITÁRIO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_dias}} dias da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

6. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. Salvo disposição diversa no campo "Renovação" do próprio serviço, não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.

7. CANCELAMENTO E RESCISÃO
7.1 O CONTRATANTE pode solicitar o cancelamento de um serviço com antecedência mínima de {{prazo_cancelamento_dias}} dias da data de início da veiculação ou do fechamento da edição; solicitações feitas em prazo menor não geram restituição proporcional do valor do período.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "key": "prazo_material_dias",
    "label": "Antecedência (dias) para entrega do material publicitário (decisão do proprietário)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Critério de compensação por indisponibilidade técnica (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Dias de tolerância após o vencimento antes de suspender o serviço (decisão do proprietário, 0 a 30)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Antecedência mínima (dias) para cancelamento sem perda de valor (decisão do proprietário)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'd03255d6-c3e0-411c-a167-87a9463004a7', 'a93bebd6-5275-4ab3-8c61-d094d0231dfc', 2,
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
4.1 O atraso no pagamento de qualquer vencimento sujeita o CONTRATANTE a {{encargos_inadimplencia}}.
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato.
4.3 Regularizado o pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.4 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. CONDIÇÕES ESPECÍFICAS DE CADA SERVIÇO
Aplicam-se a cada serviço as condições técnicas e operacionais da cláusula 2 e do Anexo Operacional. O valor do pacote representa a contratação conjunta e pode refletir condição comercial diferenciada em relação à soma dos serviços contratados separadamente.

6. MATERIAL PUBLICITÁRIO
6.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_dias}} dias da data de início da veiculação ou do fechamento da edição, nas especificações técnicas informadas pela equipe comercial da CONTRATADA.
6.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
6.3 A CONTRATADA não responde por atraso ou falha decorrente de material entregue fora do prazo ou em desacordo com as especificações.

7. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. Salvo disposição diversa no campo "Renovação" do próprio serviço, não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.

8. CANCELAMENTO E RESCISÃO
8.1 O CONTRATANTE pode solicitar o cancelamento de um serviço com antecedência mínima de {{prazo_cancelamento_dias}} dias da data de início da veiculação ou do fechamento da edição; solicitações feitas em prazo menor não geram restituição proporcional do valor do período.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "key": "prazo_material_dias",
    "label": "Antecedência (dias) para entrega do material publicitário (decisão do proprietário)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Critério de compensação por indisponibilidade técnica (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Dias de tolerância após o vencimento antes de suspender o serviço (decisão do proprietário, 0 a 30)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Antecedência mínima (dias) para cancelamento sem perda de valor (decisão do proprietário)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'fa292bb9-33f2-48ff-8c93-4b48d1aaed23', 'fa292bb9-33f2-48ff-8c93-4b48d1aaed23', 1,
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
4.1 O atraso no pagamento de qualquer vencimento sujeita o CONTRATANTE a {{encargos_inadimplencia}}.
4.2 Persistindo o inadimplemento de um título por mais de {{tolerancia_inadimplencia_dias}} dias após o vencimento, a CONTRATADA poderá suspender a prestação do serviço a que o título se refere, sem afetar os demais serviços deste contrato.
4.3 Regularizado o pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.4 A suspensão por inadimplemento não extingue as obrigações financeiras já assumidas.

5. MATERIAL E INFORMAÇÕES DO CONTRATANTE
5.1 Quando o serviço depender de material ou informações do CONTRATANTE, ele os fornecerá com antecedência mínima de {{prazo_material_dias}} dias da data de início do serviço, nas especificações informadas pela CONTRATADA.
5.2 O CONTRATANTE declara ser titular ou licenciado dos direitos sobre o material que fornecer e responde pelo seu conteúdo, inclusive perante terceiros e autoridades.
5.3 A CONTRATADA não responde por atraso ou falha decorrente de material ou informações fornecidos fora do prazo ou em desacordo com as especificações.

6. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. Salvo disposição diversa no campo "Renovação" do próprio serviço, não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.

7. CANCELAMENTO E RESCISÃO
7.1 O CONTRATANTE pode solicitar o cancelamento de um serviço com antecedência mínima de {{prazo_cancelamento_dias}} dias da data de início da veiculação ou do fechamento da edição; solicitações feitas em prazo menor não geram restituição proporcional do valor do período.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "key": "prazo_material_dias",
    "label": "Antecedência (dias) para entrega do material publicitário (decisão do proprietário)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Critério de compensação por indisponibilidade técnica (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Dias de tolerância após o vencimento antes de suspender o serviço (decisão do proprietário, 0 a 30)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Antecedência mínima (dias) para cancelamento sem perda de valor (decisão do proprietário)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '700e9e9c-cf3a-4a8d-8536-c4ec2e4358a4', 'e1e1ec1a-c2ab-4af0-907a-755e7bbd8a53', 2,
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
3.5 O atraso no pagamento de qualquer vencimento sujeita o LOCATÁRIO a {{encargos_inadimplencia}}.

4. LOGÍSTICA
{{logistica_retirada_entrega}}

5. VISTORIA
A entrega e a devolução do equipamento serão registradas por vistoria (estado, acessórios e eventuais avarias), no módulo de locações da LOCADORA.

6. RESPONSABILIDADE POR DANOS
O LOCATÁRIO responde por danos ou perda do equipamento durante o período de locação, deduzidos do valor da caução quando houver, ou cobrados separadamente quando o dano exceder a caução.

7. ATRASO NA DEVOLUÇÃO
A devolução fora do prazo acordado gera cobrança adicional de {{valor_diaria_atraso}} por dia de atraso.

8. VIGÊNCIA E RENOVAÇÃO
A vigência de cada serviço consta na cláusula 2. Salvo disposição diversa no campo "Renovação" do próprio serviço, não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.

9. CANCELAMENTO E RESCISÃO
9.1 O LOCATÁRIO pode solicitar o cancelamento da locação com antecedência mínima de {{prazo_cancelamento_dias}} dias da data de retirada ou entrega; solicitações feitas em prazo menor não geram restituição proporcional do valor do período.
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
Fica eleito o foro da comarca de {{comarca_foro}} para dirimir controvérsias deste contrato.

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
    "label": "Valor da caução (informe \"Não se aplica\" se não houver)",
    "required": true
  },
  {
    "key": "logistica_retirada_entrega",
    "label": "Logística de retirada e entrega",
    "required": true
  },
  {
    "key": "valor_diaria_atraso",
    "label": "Valor da diária de atraso na devolução (decisão do proprietário)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso no pagamento (decisão do proprietário: multa e juros que ele definir)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Antecedência mínima (dias) para cancelamento sem perda de valor (decisão do proprietário)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Comarca do foro eleito (decisão do proprietário)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;
