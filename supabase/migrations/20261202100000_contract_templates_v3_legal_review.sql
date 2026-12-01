-- Modelos de contrato — NOVAS VERSÕES após a revisão jurídica preliminar (02/12/2026). PREPARADA LOCALMENTE; NÃO aplicada em produção.
--
-- Aditiva: cria a versão 3 dos seis modelos e a versão 2 do genérico. Versões anteriores e documentos emitidos permanecem
-- intactos (conteúdo imutável por trigger). Pelo trigger contract_templates_force_safe_insert, toda linha nova entra
-- INATIVA, sem teste e SEM aprovação jurídica: nada aqui aprova ou ativa modelo.
--
-- Também (segurança jurídica e versionamento):
--  * Seleção automática passa a usar a versão OFICIAL (ativa + aprovada + texto igual ao aprovado), e não "a mais recente":
--    uma versão nova em revisão não desliga nem substitui a oficial vigente. O genérico só é sugerido para canais SEM modelo
--    próprio (nunca para impresso, site, LED ou locação), mesmo que o modelo próprio ainda não esteja aprovado.
--  * Documento definitivo (comercial ou institucional) só é registrado com modelo oficial e com a versão exata (trigger).
--  * Política conservadora de encargos: multa até 2% e juros até 1% ao mês; renovação automática bloqueada até existir
--    regra de reajuste. Vale para condições NOVAS; condições e contratos já gravados não são alterados.
--  * Texto padrão de cancelamento parcial deixa de remeter a "proposta comercial" (documento externo não incorporado).
-- Idempotente nos inserts (on conflict do nothing).

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '9ba72494-18d2-4b9c-a785-99e57caab019', 'aa5ffd76-06f4-477c-9ee1-1423a5c074fe', 3,
  'Contrato de assinatura do jornal impresso',
  'Versão 3 (revisão jurídica preliminar, 02/12/2026). Qualificação completa do contratante e contratada pelos Dados da empresa; data pela assinatura eletrônica. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'assinaturas',
  'institutional',
  $content$CONTRATO DE ASSINATURA DO JORNAL INFORMATIVO REGIONAL

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato de assinatura (referência {{contrato.referencia}}), que se regerá pelas cláusulas seguintes.

1. OBJETO
{{contrato.objeto}}

2. ENTREGA
2.1 Periodicidade e quantidade de exemplares: {{periodicidade_entrega}}.
2.2 A entrega será feita no endereço informado pelo CONTRATANTE, que deve mantê-lo atualizado.
2.3 Exemplar não entregue por falha da CONTRATADA será reposto ou terá o valor correspondente abatido, conforme escolha do CONTRATANTE, nos termos do art. 20 da Lei nº 8.078/1990, quando aplicável.

3. VALOR, PAGAMENTO E TRIBUTOS
3.1 Valor: {{contrato.valor}}, pagável conforme {{forma_pagamento}}.
3.2 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 O atraso no pagamento não suspende automaticamente a entrega dos exemplares. Persistindo o atraso e não havendo acordo de pagamento, a CONTRATADA poderá, somente por decisão expressa (sem suspensão automática) e mediante aviso prévio ao CONTRATANTE pelos canais de comunicação previstos neste contrato, suspender a entrega. Durante a suspensão não haverá entrega de exemplares.**
4.3 Enquanto houver negociação em andamento ou pagamentos parciais acordados, a entrega poderá ser mantida normalmente.
4.4 Confirmada a regularização do pagamento ou firmado acordo, a CONTRATADA restabelecerá a entrega a partir da edição seguinte possível.
4.5 A suspensão não extingue as obrigações financeiras já vencidas e não cancela a assinatura.

5. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
5.1 De {{contrato.vigencia_inicio}} a {{contrato.vigencia_fim}}. {{condicao_renovacao}}
5.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

6. OBRIGAÇÕES DAS PARTES
6.1 Do CONTRATANTE: manter atualizado o endereço de entrega e os contatos e efetuar o pagamento nos prazos acordados.
6.2 Da CONTRATADA: entregar regularmente os exemplares, salvo caso fortuito ou força maior, e comunicar com antecedência razoável qualquer interrupção programada.

7. RESCISÃO
7.1 Qualquer parte pode rescindir este contrato a qualquer momento, mediante comunicação com {{aviso_rescisao_dias}} dias de antecedência, sem multa, com a devolução proporcional dos valores pagos antecipadamente e correspondentes a exemplares ainda não entregues, nos termos da legislação aplicável.
7.2 Direito de arrependimento: quando o CONTRATANTE for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do serviço, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

8. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

9. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

10. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

11. ASSINATURA ELETRÔNICA
11.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da CONTRATADA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
11.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
11.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
11.4 Os registros da cláusula 11.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

12. DISPOSIÇÕES GERAIS
12.1 Este instrumento reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
12.2 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
12.3 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
12.4 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

13. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do CONTRATANTE consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
CONTRATANTE

____________________________________________
CONTRATADA$content$,
  '[
  {
    "key": "periodicidade_entrega",
    "label": "Periodicidade e quantidade de exemplares entregues (preenchimento manual)",
    "required": true
  },
  {
    "key": "forma_pagamento",
    "label": "Forma de pagamento",
    "required": true
  },
  {
    "key": "condicao_renovacao",
    "label": "Renovação (padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "aviso_rescisao_dias",
    "label": "Antecedência (dias) do aviso de rescisão (padrão: aviso de cancelamento, 30)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "comarca_foro",
    "label": "Foro (condições acordadas da contratação)",
    "required": true
  },
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  }
]'::jsonb,
  false
)
on conflict (group_id, version) do nothing;

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  'dff2fa6d-99dd-41cc-a362-c9e780256107', '90d20f4d-d50f-4bb2-a393-e705b00c0e5e', 3,
  'Contrato de publicidade no jornal impresso',
  'Versão 3 (revisão jurídica preliminar, 02/12/2026). Seleção automática para vendas com canal newspaper. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_newspaper',
  'commercial',
  $content$CONTRATO DE VEICULAÇÃO DE PUBLICIDADE NO JORNAL IMPRESSO

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}, que se regerá pelas cláusulas seguintes.

1. OBJETO
Veiculação de publicidade em edição(ões) impressa(s) do Jornal Informativo Regional, conforme o serviço discriminado na cláusula 2.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela CONTRATADA e enviados pelos canais de comunicação previstos neste contrato.
3.5 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação. O documento fiscal correspondente será emitido conforme a legislação aplicável.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 Persistindo o atraso de um vencimento por mais de {{tolerancia_inadimplencia_dias}} dias corridos, a CONTRATADA poderá suspender exclusivamente a prestação do serviço a que a cobrança vencida se refere, sem afetar os demais serviços deste contrato. A suspensão será precedida de aviso ao CONTRATANTE pelos canais de comunicação previstos neste contrato.**
4.3 A suspensão somente decorre de cobrança vencida e efetivamente devida referente ao próprio serviço. Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão.
4.4 Confirmada a regularização do pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão não extingue as obrigações financeiras já vencidas.

5. MATERIAL PUBLICITÁRIO, DIREITOS E CONTEÚDO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem, áudio ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas do início da veiculação ou do fechamento da edição, conforme as especificações técnicas informadas por escrito pela CONTRATADA.
5.2 Entregue o material fora do prazo ou em desacordo com as especificações, a CONTRATADA comunicará o CONTRATANTE e a veiculação poderá ser reprogramada para a próxima data disponível, de comum acordo. Não havendo reprogramação possível, as partes ajustarão por escrito o abatimento correspondente às veiculações não realizadas, sem cobrança por serviço não executado.
5.3 O CONTRATANTE declara ser titular ou licenciado dos direitos autorais sobre o material e possuir as autorizações de uso de imagem, nome, voz e marcas de terceiros nele contidos, e responde, nos termos da lei, pelos danos que lhe forem imputáveis em razão do conteúdo fornecido.
5.4 O CONTRATANTE autoriza a CONTRATADA, de forma não exclusiva e limitada ao objeto e ao período deste contrato, a reproduzir e exibir o material e a realizar as adequações técnicas necessárias (formato, dimensão, resolução, cor e compressão), sem alterar o seu conteúdo.
**5.5 A CONTRATADA poderá recusar ou retirar, mediante comunicação fundamentada ao CONTRATANTE, material ilegal, ofensivo, enganoso ou abusivo, que viole direitos de terceiros ou a legislação eleitoral, ou que seja incompatível com a sua política editorial. O CONTRATANTE poderá substituí-lo no prazo da cláusula 5.1; não havendo substituição, as veiculações não realizadas não serão cobradas.**
5.6 O conteúdo será veiculado de forma identificável como publicidade (art. 36 da Lei nº 8.078/1990), podendo a CONTRATADA inserir a indicação "Publicidade" ou equivalente.
5.7 Propaganda eleitoral, quando admitida no meio contratado, observará integralmente a Lei nº 9.504/1997 e as resoluções do Tribunal Superior Eleitoral, cabendo ao CONTRATANTE fornecer as informações exigidas pela legislação.
**5.8 A CONTRATADA não garante resultados comerciais, vendas, alcance, audiência ou conversões decorrentes da publicidade.**

6. ERRO DE PUBLICAÇÃO
Ocorrendo erro de publicação atribuível à CONTRATADA que comprometa a mensagem do anúncio (por exemplo, troca de material, omissão ou alteração de dados fornecidos corretamente), o CONTRATANTE poderá optar pela republicação sem custo na próxima edição disponível, pelo abatimento proporcional do preço ou por outra compensação acordada por escrito, sem prejuízo dos demais direitos previstos em lei.

7. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
7.1 A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}
7.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

8. CANCELAMENTO E RESCISÃO
8.1 O cancelamento de veiculação única ainda não realizada observará o que as partes ajustarem por escrito e a legislação aplicável, sem cobrança pela veiculação não realizada além dos custos comprovadamente incorridos a pedido do CONTRATANTE.
**8.2 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE com {{prazo_cancelamento_dias}} dias de antecedência. Permanecem devidos os valores do período do aviso e dos serviços efetivamente prestados; valores pagos antecipadamente por períodos posteriores serão restituídos proporcionalmente.**
8.3 O cancelamento ou o encerramento de um serviço não cancela os demais.
8.4 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
8.5 Direito de arrependimento: quando o CONTRATANTE for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do serviço, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

9. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

10. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

11. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

12. ASSINATURA ELETRÔNICA
12.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da CONTRATADA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
12.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
12.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
12.4 Os registros da cláusula 12.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

13. DISPOSIÇÕES GERAIS
13.1 Este instrumento reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
13.2 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
13.3 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
13.4 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

14. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do CONTRATANTE consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
CONTRATANTE

____________________________________________
CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas)",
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
  'd180d54b-a99a-4a37-aee0-8a1760b471b5', 'ef6e4d9f-fc3d-4358-8700-d7986f6bd0b7', 3,
  'Contrato de publicidade digital no site',
  'Versão 3 (revisão jurídica preliminar, 02/12/2026). Seleção automática para vendas com canal website. Sem promessa de métricas que o sistema não mede. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_website',
  'commercial',
  $content$CONTRATO DE PUBLICIDADE DIGITAL NO SITE

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}, que se regerá pelas cláusulas seguintes.

1. OBJETO
Veiculação de publicidade digital no site do Jornal Informativo Regional, conforme o serviço discriminado na cláusula 2.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela CONTRATADA e enviados pelos canais de comunicação previstos neste contrato.
3.5 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação. O documento fiscal correspondente será emitido conforme a legislação aplicável.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 Persistindo o atraso de um vencimento por mais de {{tolerancia_inadimplencia_dias}} dias corridos, a CONTRATADA poderá suspender exclusivamente a prestação do serviço a que a cobrança vencida se refere, sem afetar os demais serviços deste contrato. A suspensão será precedida de aviso ao CONTRATANTE pelos canais de comunicação previstos neste contrato.**
4.3 A suspensão somente decorre de cobrança vencida e efetivamente devida referente ao próprio serviço. Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão.
4.4 Confirmada a regularização do pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão não extingue as obrigações financeiras já vencidas.

5. MATERIAL PUBLICITÁRIO, DIREITOS E CONTEÚDO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem, áudio ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas do início da veiculação ou do fechamento da edição, conforme as especificações técnicas informadas por escrito pela CONTRATADA.
5.2 Entregue o material fora do prazo ou em desacordo com as especificações, a CONTRATADA comunicará o CONTRATANTE e a veiculação poderá ser reprogramada para a próxima data disponível, de comum acordo. Não havendo reprogramação possível, as partes ajustarão por escrito o abatimento correspondente às veiculações não realizadas, sem cobrança por serviço não executado.
5.3 O CONTRATANTE declara ser titular ou licenciado dos direitos autorais sobre o material e possuir as autorizações de uso de imagem, nome, voz e marcas de terceiros nele contidos, e responde, nos termos da lei, pelos danos que lhe forem imputáveis em razão do conteúdo fornecido.
5.4 O CONTRATANTE autoriza a CONTRATADA, de forma não exclusiva e limitada ao objeto e ao período deste contrato, a reproduzir e exibir o material e a realizar as adequações técnicas necessárias (formato, dimensão, resolução, cor e compressão), sem alterar o seu conteúdo.
**5.5 A CONTRATADA poderá recusar ou retirar, mediante comunicação fundamentada ao CONTRATANTE, material ilegal, ofensivo, enganoso ou abusivo, que viole direitos de terceiros ou a legislação eleitoral, ou que seja incompatível com a sua política editorial. O CONTRATANTE poderá substituí-lo no prazo da cláusula 5.1; não havendo substituição, as veiculações não realizadas não serão cobradas.**
5.6 O conteúdo será veiculado de forma identificável como publicidade (art. 36 da Lei nº 8.078/1990), podendo a CONTRATADA inserir a indicação "Publicidade" ou equivalente.
5.7 Propaganda eleitoral, quando admitida no meio contratado, observará integralmente a Lei nº 9.504/1997 e as resoluções do Tribunal Superior Eleitoral, cabendo ao CONTRATANTE fornecer as informações exigidas pela legislação.
**5.8 A CONTRATADA não garante resultados comerciais, vendas, alcance, audiência ou conversões decorrentes da publicidade.**

6. COMPROVAÇÃO DA VEICULAÇÃO
6.1 A veiculação é comprovada pelo registro de publicação do anúncio mantido pela CONTRATADA (datas, período, posição e formato), que poderá ser acompanhado de capturas de tela.
**6.2 A CONTRATADA não mede impressões, cliques ou conversões específicas do anúncio e não se obriga a fornecê-las.**
6.3 Indicadores gerais de audiência do site, quando informados, são obtidos pela ferramenta Google Analytics 4 e referem-se ao site como um todo, não ao anúncio.

7. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a veiculação ou exibição contratada por causa imputável à CONTRATADA, aplica-se o seguinte critério: {{criterio_compensacao}}. Esse critério não exclui os demais direitos assegurados ao CONTRATANTE pela legislação.

8. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
8.1 A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}
8.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

9. CANCELAMENTO E RESCISÃO
9.1 O cancelamento de veiculação única ainda não realizada observará o que as partes ajustarem por escrito e a legislação aplicável, sem cobrança pela veiculação não realizada além dos custos comprovadamente incorridos a pedido do CONTRATANTE.
**9.2 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE com {{prazo_cancelamento_dias}} dias de antecedência. Permanecem devidos os valores do período do aviso e dos serviços efetivamente prestados; valores pagos antecipadamente por períodos posteriores serão restituídos proporcionalmente.**
9.3 O cancelamento ou o encerramento de um serviço não cancela os demais.
9.4 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
9.5 Direito de arrependimento: quando o CONTRATANTE for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do serviço, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

10. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

11. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

12. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

13. ASSINATURA ELETRÔNICA
13.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da CONTRATADA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
13.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
13.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
13.4 Os registros da cláusula 13.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

14. DISPOSIÇÕES GERAIS
14.1 Este instrumento reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
14.2 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
14.3 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
14.4 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

15. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do CONTRATANTE consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
CONTRATANTE

____________________________________________
CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material (condições acordadas)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Compensação por indisponibilidade técnica (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas)",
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
  'ab96dabf-1887-4454-ab12-179a0394bfcd', '34400bd0-6642-4d02-b79a-263b134ac239', 3,
  'Contrato de publicidade em painel LED',
  'Versão 3 (revisão jurídica preliminar, 02/12/2026). Seleção automática para vendas com canal led_panel; o local de cada painel vem das condições do serviço. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_led_panel',
  'commercial',
  $content$CONTRATO DE PUBLICIDADE EM PAINEL LED

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}, que se regerá pelas cláusulas seguintes.

1. OBJETO
Exibição de conteúdo publicitário em painel(is) LED, no local e no período discriminados na cláusula 2.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela CONTRATADA e enviados pelos canais de comunicação previstos neste contrato.
3.5 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação. O documento fiscal correspondente será emitido conforme a legislação aplicável.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 Persistindo o atraso de um vencimento por mais de {{tolerancia_inadimplencia_dias}} dias corridos, a CONTRATADA poderá suspender exclusivamente a prestação da exibição a que a cobrança vencida se refere, sem afetar os demais serviços deste contrato. A suspensão será precedida de aviso ao CONTRATANTE pelos canais de comunicação previstos neste contrato.**
4.3 A suspensão somente decorre de cobrança vencida e efetivamente devida referente ao próprio serviço. Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão.
4.4 Confirmada a regularização do pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão não extingue as obrigações financeiras já vencidas.
4.6 A suspensão alcança somente a veiculação do CONTRATANTE inadimplente: não interrompe o funcionamento do painel nem a veiculação de outros anunciantes.
4.7 Nos serviços de painel LED, a suspensão poderá ser executada automaticamente pelo sistema de gestão no dia seguinte ao término da tolerância, somente se o débito do próprio serviço permanecer vencido na data da execução, e o restabelecimento ocorrerá automaticamente após a confirmação da regularização.

5. MATERIAL PUBLICITÁRIO, DIREITOS E CONTEÚDO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem, áudio ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas do início da veiculação ou do fechamento da edição, conforme as especificações técnicas informadas por escrito pela CONTRATADA.
5.2 Entregue o material fora do prazo ou em desacordo com as especificações, a CONTRATADA comunicará o CONTRATANTE e a veiculação poderá ser reprogramada para a próxima data disponível, de comum acordo. Não havendo reprogramação possível, as partes ajustarão por escrito o abatimento correspondente às veiculações não realizadas, sem cobrança por serviço não executado.
5.3 O CONTRATANTE declara ser titular ou licenciado dos direitos autorais sobre o material e possuir as autorizações de uso de imagem, nome, voz e marcas de terceiros nele contidos, e responde, nos termos da lei, pelos danos que lhe forem imputáveis em razão do conteúdo fornecido.
5.4 O CONTRATANTE autoriza a CONTRATADA, de forma não exclusiva e limitada ao objeto e ao período deste contrato, a reproduzir e exibir o material e a realizar as adequações técnicas necessárias (formato, dimensão, resolução, cor e compressão), sem alterar o seu conteúdo.
**5.5 A CONTRATADA poderá recusar ou retirar, mediante comunicação fundamentada ao CONTRATANTE, material ilegal, ofensivo, enganoso ou abusivo, que viole direitos de terceiros ou a legislação eleitoral, ou que seja incompatível com a sua política editorial. O CONTRATANTE poderá substituí-lo no prazo da cláusula 5.1; não havendo substituição, as veiculações não realizadas não serão cobradas.**
5.6 O conteúdo será veiculado de forma identificável como publicidade (art. 36 da Lei nº 8.078/1990), podendo a CONTRATADA inserir a indicação "Publicidade" ou equivalente.
5.7 Propaganda eleitoral, quando admitida no meio contratado, observará integralmente a Lei nº 9.504/1997 e as resoluções do Tribunal Superior Eleitoral, cabendo ao CONTRATANTE fornecer as informações exigidas pela legislação.
**5.8 A CONTRATADA não garante resultados comerciais, vendas, alcance, audiência ou conversões decorrentes da publicidade.**

6. EXIBIÇÃO, COMPROVAÇÃO, AUTORIZAÇÕES E LICENÇAS
6.1 As exibições são registradas pelo sistema de gestão dos painéis e podem ser apresentadas ao CONTRATANTE em relatório.
6.2 Compete à CONTRATADA manter as autorizações, licenças e cadastros exigidos pela legislação para a instalação e o funcionamento dos painéis de publicidade exterior.
6.3 Compete ao CONTRATANTE obter as autorizações relativas ao conteúdo do anúncio (marcas, imagem de pessoas e regras específicas do seu ramo de atividade).
6.4 A CONTRATADA poderá recusar conteúdo vedado pela legislação de publicidade exterior ou pela legislação eleitoral aplicável.

7. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a veiculação ou exibição contratada por causa imputável à CONTRATADA, aplica-se o seguinte critério: {{criterio_compensacao}}. Esse critério não exclui os demais direitos assegurados ao CONTRATANTE pela legislação.

8. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
8.1 A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}
8.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

9. CANCELAMENTO E RESCISÃO
9.1 O cancelamento de veiculação única ainda não realizada observará o que as partes ajustarem por escrito e a legislação aplicável, sem cobrança pela veiculação não realizada além dos custos comprovadamente incorridos a pedido do CONTRATANTE.
**9.2 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE com {{prazo_cancelamento_dias}} dias de antecedência. Permanecem devidos os valores do período do aviso e dos serviços efetivamente prestados; valores pagos antecipadamente por períodos posteriores serão restituídos proporcionalmente.**
9.3 O cancelamento ou o encerramento de um serviço não cancela os demais.
9.4 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
9.5 Direito de arrependimento: quando o CONTRATANTE for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do serviço, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

10. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

11. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

12. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

13. ASSINATURA ELETRÔNICA
13.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da CONTRATADA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
13.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
13.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
13.4 Os registros da cláusula 13.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

14. DISPOSIÇÕES GERAIS
14.1 Este instrumento reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
14.2 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
14.3 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
14.4 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

15. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do CONTRATANTE consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
CONTRATANTE

____________________________________________
CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material (condições acordadas)",
    "required": true
  },
  {
    "key": "criterio_compensacao",
    "label": "Compensação por indisponibilidade técnica (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas)",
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
  '3a8cbbec-15c8-461b-a6ba-6d1e2a080c3d', 'a93bebd6-5275-4ab3-8c61-d094d0231dfc', 3,
  'Contrato de contratação combinada de serviços',
  'Versão 3 (revisão jurídica preliminar, 02/12/2026). Selecionável quando a contratação usa documento único; cada serviço mantém suas condições na cláusula 2. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_combined',
  'commercial',
  $content$CONTRATO DE CONTRATAÇÃO COMBINADA DE SERVIÇOS DE PUBLICIDADE

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}, que se regerá pelas cláusulas seguintes e pelo Anexo Operacional.

1. OBJETO
Contratação combinada dos serviços discriminados na cláusula 2 e detalhados no Anexo Operacional, que integra este contrato, reunidos em um único instrumento, sem prejuízo das condições individuais de cada serviço.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}. O valor de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela CONTRATADA e enviados pelos canais de comunicação previstos neste contrato.
3.5 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação. O documento fiscal correspondente será emitido conforme a legislação aplicável.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 Persistindo o atraso de um vencimento por mais de {{tolerancia_inadimplencia_dias}} dias corridos, a CONTRATADA poderá suspender exclusivamente a prestação do serviço a que a cobrança vencida se refere, sem afetar os demais serviços deste contrato. A suspensão será precedida de aviso ao CONTRATANTE pelos canais de comunicação previstos neste contrato.**
4.3 A suspensão somente decorre de cobrança vencida e efetivamente devida referente ao próprio serviço. Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão.
4.4 Confirmada a regularização do pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão não extingue as obrigações financeiras já vencidas.
**4.6 A suspensão e o restabelecimento automáticos aplicam-se exclusivamente aos serviços de painel LED: a suspensão da exibição em painel LED poderá ser executada automaticamente pelo sistema de gestão no dia seguinte ao término da tolerância, somente se o débito do próprio serviço de painel LED permanecer vencido na data da execução, e o restabelecimento ocorrerá automaticamente após a confirmação da regularização. Nos demais serviços deste contrato não há suspensão nem restabelecimento automáticos: aplicam-se as cláusulas 4.2 e 4.4.**

5. CONDIÇÕES ESPECÍFICAS DE CADA SERVIÇO
5.1 Aplicam-se a cada serviço as condições técnicas e operacionais da cláusula 2 e do Anexo Operacional, com valores, períodos e encerramentos independentes.
**5.2 Em caso de cancelamento parcial, {{cancelamento_parcial_pacote}}.**
5.3 Para serviços de painel LED, a suspensão por inadimplência alcança somente a veiculação do CONTRATANTE, sem interromper o painel nem a veiculação de outros anunciantes; para serviços de site, aplica-se a comprovação por registro de publicação, sem medição de impressões ou cliques do anúncio.

6. MATERIAL PUBLICITÁRIO, DIREITOS E CONTEÚDO
6.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem, áudio ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas do início da veiculação ou do fechamento da edição, conforme as especificações técnicas informadas por escrito pela CONTRATADA.
6.2 Entregue o material fora do prazo ou em desacordo com as especificações, a CONTRATADA comunicará o CONTRATANTE e a veiculação poderá ser reprogramada para a próxima data disponível, de comum acordo. Não havendo reprogramação possível, as partes ajustarão por escrito o abatimento correspondente às veiculações não realizadas, sem cobrança por serviço não executado.
6.3 O CONTRATANTE declara ser titular ou licenciado dos direitos autorais sobre o material e possuir as autorizações de uso de imagem, nome, voz e marcas de terceiros nele contidos, e responde, nos termos da lei, pelos danos que lhe forem imputáveis em razão do conteúdo fornecido.
6.4 O CONTRATANTE autoriza a CONTRATADA, de forma não exclusiva e limitada ao objeto e ao período deste contrato, a reproduzir e exibir o material e a realizar as adequações técnicas necessárias (formato, dimensão, resolução, cor e compressão), sem alterar o seu conteúdo.
**6.5 A CONTRATADA poderá recusar ou retirar, mediante comunicação fundamentada ao CONTRATANTE, material ilegal, ofensivo, enganoso ou abusivo, que viole direitos de terceiros ou a legislação eleitoral, ou que seja incompatível com a sua política editorial. O CONTRATANTE poderá substituí-lo no prazo da cláusula 6.1; não havendo substituição, as veiculações não realizadas não serão cobradas.**
6.6 O conteúdo será veiculado de forma identificável como publicidade (art. 36 da Lei nº 8.078/1990), podendo a CONTRATADA inserir a indicação "Publicidade" ou equivalente.
6.7 Propaganda eleitoral, quando admitida no meio contratado, observará integralmente a Lei nº 9.504/1997 e as resoluções do Tribunal Superior Eleitoral, cabendo ao CONTRATANTE fornecer as informações exigidas pela legislação.
**6.8 A CONTRATADA não garante resultados comerciais, vendas, alcance, audiência ou conversões decorrentes da publicidade.**

7. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a veiculação ou exibição contratada por causa imputável à CONTRATADA, aplica-se o seguinte critério: {{criterio_compensacao}}. Esse critério não exclui os demais direitos assegurados ao CONTRATANTE pela legislação.

8. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
8.1 A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}
8.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

9. CANCELAMENTO E RESCISÃO
9.1 O cancelamento de veiculação única ainda não realizada observará o que as partes ajustarem por escrito e a legislação aplicável, sem cobrança pela veiculação não realizada além dos custos comprovadamente incorridos a pedido do CONTRATANTE.
**9.2 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE com {{prazo_cancelamento_dias}} dias de antecedência. Permanecem devidos os valores do período do aviso e dos serviços efetivamente prestados; valores pagos antecipadamente por períodos posteriores serão restituídos proporcionalmente.**
9.3 O cancelamento ou o encerramento de um serviço não cancela os demais.
9.4 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
9.5 Direito de arrependimento: quando o CONTRATANTE for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do serviço, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

10. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

11. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

12. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

13. ASSINATURA ELETRÔNICA
13.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da CONTRATADA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
13.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
13.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
13.4 Os registros da cláusula 13.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

14. DISPOSIÇÕES GERAIS
14.1 O Anexo Operacional, com os dados da venda {{venda.referencia}}, integra este contrato.
14.2 Havendo divergência entre o corpo deste contrato e o Anexo Operacional, prevalece este contrato, salvo quando o Anexo for mais favorável ao CONTRATANTE, observadas a interpretação mais favorável ao consumidor (art. 47 da Lei nº 8.078/1990) e ao aderente (art. 423 do Código Civil).
14.3 Este instrumento e seu Anexo reúnem todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
14.4 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
14.5 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
14.6 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

15. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do CONTRATANTE consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
CONTRATANTE

____________________________________________
CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material (condições acordadas)",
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
    "label": "Regra de renovação (condições acordadas; padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas)",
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
  '63cd9592-6f86-42e9-adb5-6e7fb29bbbd7', 'def38939-cbf2-4234-88cf-4526e1a8052d', 2,
  'Contrato de serviços de publicidade e divulgação',
  'Versão 2 (revisão jurídica preliminar, 02/12/2026). Somente para canais sem modelo próprio (redes sociais, pacotes e outros), em documento individual; nunca substitui impresso, site, LED ou locação. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_generic',
  'commercial',
  $content$CONTRATO DE SERVIÇOS DE PUBLICIDADE E DIVULGAÇÃO

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}, que se regerá pelas cláusulas seguintes.

1. OBJETO
Prestação do serviço discriminado na cláusula 2. Descrição da contratação: {{venda.descricao}}.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela CONTRATADA e enviados pelos canais de comunicação previstos neste contrato.
3.5 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação. O documento fiscal correspondente será emitido conforme a legislação aplicável.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 Persistindo o atraso de um vencimento por mais de {{tolerancia_inadimplencia_dias}} dias corridos, a CONTRATADA poderá suspender exclusivamente a prestação do serviço a que a cobrança vencida se refere, sem afetar os demais serviços deste contrato. A suspensão será precedida de aviso ao CONTRATANTE pelos canais de comunicação previstos neste contrato.**
4.3 A suspensão somente decorre de cobrança vencida e efetivamente devida referente ao próprio serviço. Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão.
4.4 Confirmada a regularização do pagamento, a CONTRATADA restabelecerá o serviço suspenso.
4.5 A suspensão não extingue as obrigações financeiras já vencidas.

5. MATERIAL PUBLICITÁRIO, DIREITOS E CONTEÚDO
5.1 Quando o serviço depender de material ou informações do CONTRATANTE, ele os fornecerá com antecedência mínima de {{prazo_material_horas}} horas do início da veiculação ou do fechamento da edição, conforme as especificações técnicas informadas por escrito pela CONTRATADA.
5.2 Entregue o material fora do prazo ou em desacordo com as especificações, a CONTRATADA comunicará o CONTRATANTE e a veiculação poderá ser reprogramada para a próxima data disponível, de comum acordo. Não havendo reprogramação possível, as partes ajustarão por escrito o abatimento correspondente às veiculações não realizadas, sem cobrança por serviço não executado.
5.3 O CONTRATANTE declara ser titular ou licenciado dos direitos autorais sobre o material e possuir as autorizações de uso de imagem, nome, voz e marcas de terceiros nele contidos, e responde, nos termos da lei, pelos danos que lhe forem imputáveis em razão do conteúdo fornecido.
5.4 O CONTRATANTE autoriza a CONTRATADA, de forma não exclusiva e limitada ao objeto e ao período deste contrato, a reproduzir e exibir o material e a realizar as adequações técnicas necessárias (formato, dimensão, resolução, cor e compressão), sem alterar o seu conteúdo.
**5.5 A CONTRATADA poderá recusar ou retirar, mediante comunicação fundamentada ao CONTRATANTE, material ilegal, ofensivo, enganoso ou abusivo, que viole direitos de terceiros ou a legislação eleitoral, ou que seja incompatível com a sua política editorial. O CONTRATANTE poderá substituí-lo no prazo da cláusula 5.1; não havendo substituição, as veiculações não realizadas não serão cobradas.**
5.6 O conteúdo será veiculado de forma identificável como publicidade (art. 36 da Lei nº 8.078/1990), podendo a CONTRATADA inserir a indicação "Publicidade" ou equivalente.
5.7 Propaganda eleitoral, quando admitida no meio contratado, observará integralmente a Lei nº 9.504/1997 e as resoluções do Tribunal Superior Eleitoral, cabendo ao CONTRATANTE fornecer as informações exigidas pela legislação.
**5.8 A CONTRATADA não garante resultados comerciais, vendas, alcance, audiência ou conversões decorrentes da publicidade.**

6. PLATAFORMAS DE TERCEIROS
6.1 Quando o serviço depender de plataformas de terceiros (redes sociais, buscadores, aplicativos de mensagens e similares), as partes reconhecem que alterações de regras, de políticas de conteúdo, de algoritmos e de alcance, bem como indisponibilidades e bloqueios dessas plataformas, não são controlados pela CONTRATADA.
6.2 A CONTRATADA não responde pelos eventos da cláusula 6.1, mas permanece responsável pelas falhas próprias na execução do serviço. Se o serviço não puder ser prestado por esses eventos, as partes ajustarão por escrito a forma de execução ou o abatimento proporcional.

7. PACOTES E CANCELAMENTO PARCIAL
**Tratando-se de pacote, em caso de cancelamento parcial, {{cancelamento_parcial_pacote}}.**

8. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
Havendo indisponibilidade técnica que impeça a veiculação ou exibição contratada por causa imputável à CONTRATADA, aplica-se o seguinte critério: {{criterio_compensacao}}. Esse critério não exclui os demais direitos assegurados ao CONTRATANTE pela legislação.

9. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
9.1 A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}}
9.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

10. CANCELAMENTO E RESCISÃO
10.1 O cancelamento de veiculação única ainda não realizada observará o que as partes ajustarem por escrito e a legislação aplicável, sem cobrança pela veiculação não realizada além dos custos comprovadamente incorridos a pedido do CONTRATANTE.
**10.2 O cancelamento de serviço recorrente depende de aviso prévio escrito do CONTRATANTE com {{prazo_cancelamento_dias}} dias de antecedência. Permanecem devidos os valores do período do aviso e dos serviços efetivamente prestados; valores pagos antecipadamente por períodos posteriores serão restituídos proporcionalmente.**
10.3 O cancelamento ou o encerramento de um serviço não cancela os demais.
10.4 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
10.5 Direito de arrependimento: quando o CONTRATANTE for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do serviço, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

11. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

12. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

13. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

14. ASSINATURA ELETRÔNICA
14.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da CONTRATADA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
14.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
14.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
14.4 Os registros da cláusula 14.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

15. DISPOSIÇÕES GERAIS
15.1 Este instrumento reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
15.2 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
15.3 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
15.4 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

16. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do CONTRATANTE consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
CONTRATANTE

____________________________________________
CONTRATADA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "prazo_material_horas",
    "label": "Antecedência (horas) para entrega do material (condições acordadas)",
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
    "label": "Regra de renovação (condições acordadas; padrão: sem renovação automática)",
    "required": true
  },
  {
    "key": "encargos_inadimplencia",
    "label": "Encargos por atraso (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "tolerancia_inadimplencia_dias",
    "label": "Tolerância (dias) para suspensão por inadimplência (condições acordadas)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas)",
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
  '41fdfa50-d77e-48d0-aa83-6fcc265307d1', 'e1e1ec1a-c2ab-4af0-907a-755e7bbd8a53', 3,
  'Contrato de locação de equipamentos',
  'Versão 3 (revisão jurídica preliminar, 02/12/2026). Terminologia LOCADORA/LOCATÁRIO. Seleção automática para vendas com canal equipment_rental. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_equipment_rental',
  'commercial',
  $content$CONTRATO DE LOCAÇÃO DE EQUIPAMENTOS

LOCATÁRIO: {{cliente.qualificacao}}
LOCADORA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato de locação de bens móveis, referente à venda {{venda.referencia}}, com período {{venda.vigencia}}, regido pelos arts. 565 a 578 do Código Civil e pelas cláusulas seguintes.

1. OBJETO
Locação, pela LOCADORA ao LOCATÁRIO, dos equipamentos discriminados na cláusula 2, para uso na finalidade ali indicada.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela LOCADORA e enviados pelos canais de comunicação previstos neste contrato.
3.5 {{encargos_atraso_locacao}}
3.6 Cada parte responde pelos tributos de que for contribuinte ou responsável, nos termos da legislação. O documento fiscal correspondente será emitido conforme a legislação aplicável.

4. CAUÇÃO
4.1 Caução: {{valor_caucao}}.
4.2 Havendo caução, ela será restituída ao LOCATÁRIO em até 10 (dez) dias úteis contados da devolução dos equipamentos e da conclusão da vistoria, deduzidos somente os valores de danos comprovados na vistoria e de obrigações vencidas e não pagas deste contrato, com demonstração discriminada ao LOCATÁRIO.

5. ENTREGA, RETIRADA E LOGÍSTICA
{{logistica_retirada_entrega}}

6. OBRIGAÇÕES DA LOCADORA
6.1 Entregar os equipamentos em condições adequadas de funcionamento, com os acessórios descritos na cláusula 2 ou no termo de vistoria.
6.2 Realizar a manutenção decorrente do desgaste natural do uso regular e reparar defeitos não causados pelo LOCATÁRIO.
6.3 Havendo defeito não imputável ao LOCATÁRIO que impeça o uso, a LOCADORA providenciará o reparo ou a substituição do equipamento; enquanto isso, o LOCATÁRIO poderá pedir a redução proporcional do valor da locação ou resolver o contrato quanto ao item afetado (art. 567 do Código Civil).

7. OBRIGAÇÕES DO LOCATÁRIO
7.1 Usar os equipamentos somente na finalidade contratada e conforme as instruções da LOCADORA, com o cuidado de quem zela pelo que é seu.
**7.2 Não sublocar, ceder, emprestar ou transferir os equipamentos a terceiros sem autorização prévia e escrita da LOCADORA.**
7.3 Comunicar imediatamente à LOCADORA qualquer defeito, dano, perda, furto ou roubo.
7.4 Permitir a vistoria dos equipamentos mediante aviso prévio.
7.5 Restituir os equipamentos ao final do período de locação no estado em que os recebeu, ressalvado o desgaste natural do uso regular.

8. VISTORIA
A entrega e a devolução dos equipamentos serão registradas em termo de vistoria, com o estado de conservação, os acessórios e o funcionamento, acompanhado de registro fotográfico quando possível, confirmado pelas partes.

9. DANOS E PERDAS
**9.1 O LOCATÁRIO responde pelos danos e pela perda dos equipamentos ocorridos durante o período em que estiverem sob sua posse, salvo desgaste natural do uso regular, defeito preexistente registrado na vistoria de entrega ou caso fortuito ou força maior a que não tenha dado causa, nos termos da lei.**
9.2 Os valores de reparo ou reposição serão apurados com base na vistoria e em orçamento ou documento fiscal, apresentados ao LOCATÁRIO.

10. DEVOLUÇÃO E ATRASO
10.1 Os equipamentos serão devolvidos ao término do período de locação ou do encerramento do contrato, na forma da cláusula 5.
**10.2 {{clausula_diaria_atraso}}**
10.3 Encerrado o contrato, inclusive por inadimplência, e não ocorrendo a devolução, a LOCADORA notificará o LOCATÁRIO e adotará as medidas legais cabíveis para a restituição, vedada a retomada dos equipamentos sem o consentimento do LOCATÁRIO ou ordem judicial.

11. VIGÊNCIA, RENOVAÇÃO E REAJUSTE
11.1 O período de locação de cada item consta na cláusula 2. {{regra_renovacao}}
11.2 Os valores contratados permanecem fixos durante a vigência. Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito entre as partes, com critério objetivo, observadas a periodicidade e os limites previstos na legislação.

12. ENCERRAMENTO ANTECIPADO E RESCISÃO
**12.1 O encerramento antecipado da locação depende de aviso prévio escrito do LOCATÁRIO com {{prazo_cancelamento_dias}} dias de antecedência. Permanecem devidos os valores do período do aviso e do período de locação já usufruído; valores pagos antecipadamente por períodos posteriores serão restituídos proporcionalmente.**
12.2 O encerramento da locação de um item não encerra a dos demais.
12.3 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir a locação do item afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
12.4 Direito de arrependimento: quando o LOCATÁRIO for consumidor, nos termos dos arts. 2º e 29 da Lei nº 8.078/1990 (o que pode incluir pessoa jurídica, conforme o caso), e a contratação ocorrer fora do estabelecimento comercial, inclusive a distância ou por meio eletrônico, poderá desistir do contrato no prazo de 7 (sete) dias contados da assinatura ou do recebimento do equipamento, com a devolução imediata dos valores eventualmente pagos, monetariamente atualizados (art. 49 da mesma lei).

13. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior, nos termos do art. 393 do Código Civil, ressalvado o disposto na cláusula 9. Nada neste contrato exclui ou limita direitos assegurados ao LOCATÁRIO consumidor pela Lei nº 8.078/1990.

14. PROTEÇÃO DE DADOS PESSOAIS
As partes tratarão os dados pessoais a que tiverem acesso em razão deste contrato exclusivamente para a sua execução, para as comunicações nele previstas e para o cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), adotando medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.

15. COMUNICAÇÕES
As comunicações relativas a este contrato serão feitas por escrito, preferencialmente pelo e-mail e pelo número de WhatsApp informados no cadastro de cada parte, e serão consideradas recebidas quando houver confirmação de entrega ou de leitura, resposta ou outro meio idôneo de comprovação. Cada parte deve manter seus contatos atualizados e comunicar qualquer alteração. Comunicações para as quais a lei exija forma específica observarão essa forma.

16. ASSINATURA ELETRÔNICA
16.1 Este contrato é firmado por assinatura eletrônica na plataforma de assinatura própria da LOCADORA, integrada ao seu sistema de gestão, que registra, para cada signatário: nome, e-mail confirmado, data e hora do aceite (horário de Brasília), registro de consentimento, identificador individual da solicitação, endereço IP de origem registrado pelo servidor e representação gráfica da assinatura, além do código de integridade SHA-256 do documento original, que é preservado sem alterações, e disponibiliza página de verificação.
16.2 As partes reconhecem esse meio como apto a comprovar a autoria e a integridade deste documento, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não é certificado digital ICP-Brasil.
16.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
16.4 Os registros da cláusula 16.1 são tratados exclusivamente como evidência da assinatura e da integridade deste documento, constam do documento assinado entregue às partes e são conservados pelo prazo necessário ao exercício regular de direitos e ao cumprimento de obrigações legais (Lei nº 13.709/2018). A página pública de verificação não exibe nome, CPF, e-mail, endereço IP nem a representação gráfica da assinatura.

17. DISPOSIÇÕES GERAIS
17.1 Este instrumento reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
17.2 Alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.
17.3 A invalidade ou a ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas (art. 184 do Código Civil).
17.4 A tolerância de uma parte quanto ao descumprimento de qualquer obrigação não implica novação, renúncia ou alteração deste contrato.

18. FORO
Fica eleito o foro de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados o direito do LOCATÁRIO consumidor de propor ação no foro de seu domicílio (art. 101, I, da Lei nº 8.078/1990) e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.

____________________________________________
LOCATÁRIO

____________________________________________
LOCADORA$content$,
  '[
  {
    "key": "contratada.razao_social",
    "label": "Razão social da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.cnpj",
    "label": "CNPJ da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.endereco",
    "label": "Endereço da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "contratada.representante",
    "label": "Representante legal da contratada (Dados da empresa)",
    "required": true
  },
  {
    "key": "valor_caucao",
    "label": "Caução (condições acordadas; padrão R$ 0,00; \"Não se aplica\" se não houver)",
    "required": true
  },
  {
    "key": "logistica_retirada_entrega",
    "label": "Entrega, retirada e logística (definidas na contratação)",
    "required": true
  },
  {
    "key": "clausula_diaria_atraso",
    "label": "Diária por atraso na devolução (condições acordadas; sem diária, o contrato informa que não há essa cobrança)",
    "required": true
  },
  {
    "key": "encargos_atraso_locacao",
    "label": "Encargos por atraso da locação (condições acordadas; multa até 2% e juros até 1% ao mês; 0% = sem encargo)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas)",
    "required": true
  },
  {
    "key": "regra_renovacao",
    "label": "Regra de renovação (condições acordadas; padrão: sem renovação automática)",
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

-- ---------------------------------------------------------------------------------------------------------------
-- Seleção automática: versão OFICIAL (ativa + aprovada + texto idêntico ao aprovado), não "a mais recente".
-- O genérico só é sugerido em documento individual de canal SEM modelo próprio. Ambiguidade continua pendente.
-- Mesma assinatura e mesmas regras de permissão/rascunho da função anterior (20261110100000).
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.contract_template_is_official(p_template_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select t.active
       and t.legal_approved_at is not null
       and t.legal_approval_content_sha256 = encode(sha256(convert_to(t.content, 'UTF8')), 'hex')
       and coalesce(t.document_mode, 'text') = 'text'
      from public.contract_templates t where t.id = p_template_id
  ), false);
$$;
revoke all on function public.contract_template_is_official(uuid) from public, anon;
grant execute on function public.contract_template_is_official(uuid) to authenticated;
comment on function public.contract_template_is_official(uuid) is
  'Versão OFICIAL = ativa para produção, com aprovação jurídica registrada, conteúdo idêntico ao aprovado (hash) e modo texto. A versão mais recente não é, por si, a oficial.';

create or replace function public.assign_commercial_contract_default_templates(p_package_id uuid)
returns integer language plpgsql security definer set search_path=''
as $$
declare
  v_pkg record;
  v_service record;
  v_category text;
  v_channel text;
  v_template uuid;
  v_count integer;
  v_added integer := 0;
begin
  if not public.staff_can_module_action('publicidade','contratos_preparar') then
    raise exception 'Sem permissão para preparar contratos.' using errcode='42501';
  end if;
  select id,document_mode,status into v_pkg
    from public.commercial_contract_packages where id=p_package_id for update;
  if v_pkg.id is null or v_pkg.status <> 'draft' then
    raise exception 'Só é possível escolher modelos de rascunhos.' using errcode='23514';
  end if;

  for v_service in
    select s.id, s.service_channel
    from public.commercial_contract_services s
    where s.package_id=p_package_id
    order by s.item_ordinal
  loop
    v_channel := lower(btrim(coalesce(v_service.service_channel,'')));
    if v_pkg.document_mode='combined' then
      if exists(select 1 from public.commercial_contract_template_assignments
                where package_id=p_package_id and service_id is null) then
        return v_added; -- respeitar escolha anterior do operador
      end if;
      v_category:='commercial_combined';
    else
      if exists(select 1 from public.commercial_contract_template_assignments
                where package_id=p_package_id and service_id=v_service.id) then
        continue; -- não sobrescrever ajustes ou modelo escolhido
      end if;
      v_category:='commercial_'||v_channel;
    end if;

    select count(*), min(t.id::text)::uuid into v_count,v_template
      from public.contract_templates t
      where lower(btrim(coalesce(t.category,'')))=v_category
        and public.contract_template_is_official(t.id);

    -- Genérico: só para canal SEM modelo próprio (nem aprovado, nem em revisão). Nunca para impresso, site, LED ou locação.
    if v_count=0 and v_pkg.document_mode='separate'
       and v_channel not in ('newspaper','website','led_panel','equipment_rental')
       and not exists(select 1 from public.contract_templates s where lower(btrim(coalesce(s.category,'')))=v_category) then
      select count(*), min(t.id::text)::uuid into v_count,v_template
        from public.contract_templates t
        where lower(btrim(coalesce(t.category,'')))='commercial_generic'
          and public.contract_template_is_official(t.id);
    end if;
    if v_count=1 then
      insert into public.commercial_contract_template_assignments(
        package_id,service_id,template_id,custom_values,assigned_by
      ) values(
        p_package_id,
        case when v_pkg.document_mode='combined' then null else v_service.id end,
        v_template,'{}'::jsonb,auth.uid()
      ) on conflict do nothing;
      if found then v_added:=v_added+1; end if;
    end if;
    if v_pkg.document_mode='combined' then return v_added; end if;
  end loop;
  return v_added;
end;
$$;
revoke all on function public.assign_commercial_contract_default_templates(uuid) from public,anon;
grant execute on function public.assign_commercial_contract_default_templates(uuid) to authenticated;
comment on function public.assign_commercial_contract_default_templates(uuid) is
 'Sugere o modelo OFICIAL (ativo + aprovado + texto aprovado) por serviço, sem substituir escolha humana; genérico só para canal sem modelo próprio; ambiguidades ficam pendentes.';

-- Vínculo de modelo à contratação (trava existente de 20261109100000): mesma função, exigindo a versão OFICIAL e
-- restringindo o genérico a canais sem modelo próprio. Demais regras idênticas.
create or replace function public.validate_commercial_template_assignment()
returns trigger language plpgsql set search_path=''
as $$
declare
 v_pkg record;
 v_service_channel text;
 v_template record;
 v_latest integer;
 v_category text;
begin
 if TG_OP='DELETE' then
   if not public.staff_can_module_action('publicidade','contratos_preparar') then
     raise exception 'Sem permissão para remover vínculo de modelo.' using errcode='42501';
   end if;
   select status into v_pkg from public.commercial_contract_packages
    where id=old.package_id for update;
   if v_pkg.status is distinct from 'draft' then
     raise exception 'Modelo em revisão não pode ser removido.' using errcode='42501';
   end if;
   return old;
 end if;
 if not public.staff_can_module_action('publicidade','contratos_preparar') then
   raise exception 'Sem permissão para atribuir modelos de contrato.' using errcode='42501';
 end if;
 if TG_OP='UPDATE' and (new.package_id is distinct from old.package_id
    or new.service_id is distinct from old.service_id
    or new.assigned_by is distinct from old.assigned_by) then
   raise exception 'Origem do modelo vinculado é imutável.' using errcode='42501';
 end if;
 select id,document_mode,status into v_pkg from public.commercial_contract_packages
  where id=new.package_id for update;
 if v_pkg.id is null or v_pkg.status <> 'draft' then
   raise exception 'Modelos só podem ser atribuídos a uma contratação em rascunho.'
     using errcode='23514';
 end if;
 if v_pkg.document_mode='combined' and new.service_id is not null then
   raise exception 'Documento único precisa de apenas um modelo geral.' using errcode='23514';
 end if;
 if v_pkg.document_mode='separate' and new.service_id is null then
   raise exception 'Documentos individuais exigem modelo por serviço.' using errcode='23514';
 end if;
 if new.service_id is not null then
   select service_channel into v_service_channel from public.commercial_contract_services
    where id=new.service_id and package_id=new.package_id;
   if not found then
     raise exception 'Serviço não pertence a esta venda.' using errcode='23514';
   end if;
 end if;
 select group_id,version,active,category into v_template
 from public.contract_templates where id=new.template_id;
 -- 02/12/2026: vínculo só com a versão OFICIAL (ativa + aprovação jurídica + texto aprovado), não 'a mais recente'.
 if v_template.group_id is null or not public.contract_template_is_official(new.template_id) then
   raise exception 'Selecione a versão oficial do modelo (ativa e aprovada juridicamente).' using errcode='23514';
 end if;
 v_category:=lower(btrim(coalesce(v_template.category,'')));
 if (v_pkg.document_mode='combined' and v_category<>'commercial_combined')
   or (v_pkg.document_mode='separate'
       and v_category <> 'commercial_'||lower(v_service_channel)
       -- genérico só para canal SEM modelo próprio (nunca impresso, site, LED ou locação)
       and not (v_category='commercial_generic'
                and lower(v_service_channel) not in ('newspaper','website','led_panel','equipment_rental'))) then
   raise exception 'Modelo jurídico incompatível com a modalidade do serviço.'
     using errcode='23514';
 end if;
 if jsonb_typeof(new.custom_values)<>'object' or
   pg_catalog.octet_length(new.custom_values::text)>16000 then
   raise exception 'Variáveis do modelo inválidas ou extensas demais.' using errcode='23514';
 end if;
 return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Documento DEFINITIVO só com modelo oficial e com a versão exata (defesa no banco, além da aplicação).
-- Institucional (contract_documents). Comercial: ver guard_commercial_document_evidence abaixo (aditivos seguem a regra própria).
-- Documentos anexados sem modelo (PDF externo, contrato redigido fora) também não (template_id nulo).
-- Só INSERT: documentos já emitidos nunca são revalidados nem alterados.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.guard_definitive_document_official_template()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_version integer;
begin
  if new.template_id is null then return new; end if;
  select version into v_version from public.contract_templates where id = new.template_id;
  if not found then
    raise exception 'Modelo do documento não encontrado.' using errcode = '23503';
  end if;
  if not public.contract_template_is_official(new.template_id) then
    raise exception 'Documento definitivo exige modelo oficial: versão ativa, com aprovação jurídica registrada e texto idêntico ao aprovado.'
      using errcode = '23514';
  end if;
  if new.template_version is distinct from v_version then
    raise exception 'Versão do modelo informada (%) diverge da versão do modelo (%).', new.template_version, v_version
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_definitive_document_official_template() from public, anon, authenticated;

-- Documentos comerciais: a trava existente (guard_commercial_document_evidence, 20261118100000) passa a exigir a versão
-- OFICIAL em vez da mais recente. Corpo idêntico ao anterior, exceto a conferência da versão.
create or replace function public.guard_commercial_document_evidence()
returns trigger language plpgsql set search_path='' as $guard_document$
declare
 v_pkg record;v_selected uuid;v_version integer;v_current integer;v_active boolean;v_amend record;
begin
 if tg_op<>'INSERT' then
  raise exception 'Documentos comerciais são imutáveis.' using errcode='42501';
 end if;
 if not public.staff_can_module_action('publicidade','contratos_revisar') then
  raise exception 'Emissão exige revisor autorizado.' using errcode='42501';
 end if;
 select status,document_mode into v_pkg from public.commercial_contract_packages
  where id=new.package_id for update;
 if v_pkg.status is distinct from 'legal_approved' then
  raise exception 'Somente contratação juridicamente conferida pode emitir PDF.'
   using errcode='23514';
 end if;
 if new.addendum_id is not null then
  select a.id,a.package_id,a.status,original.service_id,
   original.template_id,original.template_version,a.title
  into v_amend
  from public.commercial_contract_addenda a
  join public.commercial_contract_documents original on original.id=a.original_document_id
  where a.id=new.addendum_id for update of a;
  if not found or v_amend.package_id is distinct from new.package_id
   or v_amend.status<>'legal_approved'
   or new.title is distinct from v_amend.title
   or new.service_id is distinct from v_amend.service_id
   or new.template_id is distinct from v_amend.template_id
   or new.template_version is distinct from v_amend.template_version then
   raise exception 'Aditivo não aprovado ou incompatível com contrato original.'
    using errcode='23514';
  end if;
 else
  if (v_pkg.document_mode='combined' and new.service_id is not null)
    or (v_pkg.document_mode='separate' and new.service_id is null) then
   raise exception 'Documento não corresponde ao agrupamento aprovado.' using errcode='23514';
  end if;
  if new.service_id is not null and not exists(
    select 1 from public.commercial_contract_services
    where id=new.service_id and package_id=new.package_id
  ) then
   raise exception 'Serviço não pertence à contratação.' using errcode='23514';
  end if;
  select a.template_id into v_selected from public.commercial_contract_template_assignments a
   where a.package_id=new.package_id and a.service_id is not distinct from new.service_id;
  if v_selected is distinct from new.template_id then
   raise exception 'O modelo não é o modelo juridicamente selecionado.' using errcode='23514';
  end if;
  -- 02/12/2026: exige a versão OFICIAL (ativa + aprovação jurídica + texto idêntico ao aprovado), não a mais recente:
  -- uma versão nova ainda em revisão não bloqueia nem substitui a oficial vigente.
  select t.version into v_version from public.contract_templates t where t.id=new.template_id;
  if v_version is distinct from new.template_version or not public.contract_template_is_official(new.template_id) then
   raise exception 'O modelo não é a versão oficial (ativa e aprovada juridicamente) ou a versão informada diverge.' using errcode='23514';
  end if;
 end if;
 if new.file_reference is distinct from
   ('commercial-contracts/'||new.package_id::text||'/'||new.id::text||'.pdf') then
  raise exception 'Caminho privado de evidência inválido.' using errcode='23514';
 end if;
 if not exists(select 1 from storage.objects o
  where o.bucket_id='contract-documents' and o.name=new.file_reference) then
  raise exception 'PDF privado ainda não foi armazenado.' using errcode='23514';
 end if;
 new.issued_by:=auth.uid();
 if new.issued_by is null then
  raise exception 'Sessão de emissor obrigatória.' using errcode='42501';
 end if;
 return new;
end;
$guard_document$;

drop trigger if exists contract_documents_official_template on public.contract_documents;
create trigger contract_documents_official_template before insert on public.contract_documents
  for each row execute function public.guard_definitive_document_official_template();

-- ---------------------------------------------------------------------------------------------------------------
-- Política conservadora de encargos (NOVAS condições): multa até 2%, juros até 1% ao mês; renovação automática
-- bloqueada até existir regra de reajuste. NOT VALID: não revalida nem altera linha já gravada.
-- ---------------------------------------------------------------------------------------------------------------
alter table public.commercial_contract_default_terms
  add constraint commercial_default_terms_policy_20261202
  check (late_fee_percent <= 2 and monthly_interest_percent <= 1 and not auto_renewal) not valid;

-- Cancelamento parcial: não remeter a "proposta comercial" (documento externo não incorporado ao contrato).
alter table public.commercial_contract_default_terms
  alter column partial_cancellation_rule set default
  'preservam-se os valores individuais acordados para os serviços mantidos, salvo condição específica expressamente prevista neste contrato';
update public.commercial_contract_default_terms
   set partial_cancellation_rule = 'preservam-se os valores individuais acordados para os serviços mantidos, salvo condição específica expressamente prevista neste contrato'
 where singleton
   and partial_cancellation_rule = 'preservam-se os valores individuais acordados para os serviços mantidos, salvo condição específica prevista na proposta comercial';

create or replace function public.commercial_save_package_terms(p_package uuid, p_terms jsonb, p_confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_pkg record;
  v_n numeric;
  k text;
begin
  if v_actor is null then raise exception 'Autenticacao obrigatoria.' using errcode = '42501'; end if;
  if not (public.is_active_admin_or_owner() or public.staff_can_module_action('publicidade', 'contratos_preparar')) then
    raise exception 'Sem autorizacao para definir as condicoes da contratacao.' using errcode = '42501';
  end if;
  if p_terms is null or jsonb_typeof(p_terms) <> 'object' then
    raise exception 'Condicoes invalidas.' using errcode = '22023';
  end if;
  foreach k in array array['lateFeePercent','monthlyInterestPercent','suspensionGraceDays','cancellationNoticeDays','materialLeadHours'] loop
    if jsonb_typeof(p_terms->k) is distinct from 'number' then
      raise exception 'Condicao % ausente ou invalida.', k using errcode = '22023';
    end if;
  end loop;
  -- Política conservadora (02/12/2026): multa até 2% e juros até 1% ao mês.
  v_n := (p_terms->>'lateFeePercent')::numeric;        if v_n not between 0 and 2 then raise exception 'Multa fora do limite (0 a 2%%).' using errcode = '23514'; end if;
  v_n := (p_terms->>'monthlyInterestPercent')::numeric; if v_n not between 0 and 1 then raise exception 'Juros fora do limite (0 a 1%% ao mes).' using errcode = '23514'; end if;
  v_n := (p_terms->>'suspensionGraceDays')::numeric;    if v_n not between 0 and 30 or v_n <> trunc(v_n) then raise exception 'Tolerancia fora do limite (0 a 30).' using errcode = '23514'; end if;
  v_n := (p_terms->>'cancellationNoticeDays')::numeric; if v_n not between 0 and 365 or v_n <> trunc(v_n) then raise exception 'Aviso previo fora do limite.' using errcode = '23514'; end if;
  v_n := (p_terms->>'materialLeadHours')::numeric;      if v_n not between 0 and 720 or v_n <> trunc(v_n) then raise exception 'Antecedencia do material fora do limite.' using errcode = '23514'; end if;
  foreach k in array array['jurisdiction','unavailabilityCompensation','partialCancellationRule'] loop
    if jsonb_typeof(p_terms->k) is distinct from 'string' or length(btrim(p_terms->>k)) not between 1 and 1000 then
      raise exception 'Condicao % ausente ou invalida.', k using errcode = '22023';
    end if;
  end loop;
  if jsonb_typeof(p_terms->'autoRenewal') is distinct from 'boolean' then
    raise exception 'Renovacao automatica ausente ou invalida.' using errcode = '22023';
  end if;
  if (p_terms->>'autoRenewal')::boolean then
    raise exception 'Renovacao automatica indisponivel: exige regra de reajuste ainda nao definida.' using errcode = '23514';
  end if;

  select * into v_pkg from public.commercial_contract_packages where id = p_package for update;
  if not found then raise exception 'Contratacao nao encontrada.' using errcode = 'P0002'; end if;
  if v_pkg.status <> 'draft' then
    raise exception 'As condicoes so podem ser definidas com a contratacao em rascunho.' using errcode = '23514';
  end if;
  if v_pkg.formalization = 'waived' then
    raise exception 'A formalizacao esta dispensada; restaure-a antes de definir condicoes.' using errcode = '23514';
  end if;
  if exists (select 1 from public.commercial_contract_documents d where d.package_id = v_pkg.id) then
    raise exception 'Ja existe documento emitido; use aditivo.' using errcode = '23514';
  end if;

  insert into public.commercial_contract_package_terms as t (package_id, terms, confirmed_by, confirmed_at, updated_by, updated_at)
  values (p_package, p_terms, case when p_confirm then v_actor end, case when p_confirm then now() end, v_actor, now())
  on conflict (package_id) do update
    set terms = excluded.terms, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'commercial_contract_package', p_package,
          case when p_confirm then 'confirm_terms' else 'save_terms' end,
          jsonb_build_object('lateFeePercent', p_terms->'lateFeePercent', 'monthlyInterestPercent', p_terms->'monthlyInterestPercent',
                             'suspensionGraceDays', p_terms->'suspensionGraceDays', 'cancellationNoticeDays', p_terms->'cancellationNoticeDays',
                             'materialLeadHours', p_terms->'materialLeadHours', 'autoRenewal', p_terms->'autoRenewal'));
end $$;
revoke all on function public.commercial_save_package_terms(uuid, jsonb, boolean) from public, anon;
grant execute on function public.commercial_save_package_terms(uuid, jsonb, boolean) to authenticated;
