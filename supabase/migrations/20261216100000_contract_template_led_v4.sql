-- Modelo de contrato de publicidade em painel LED — VERSÃO 4 (16/12/2026).
--
-- Nova versão na MESMA família da v1/v2/v3 (group_id 34400bd0-6642-4d02-b79a-263b134ac239): as versões anteriores e os
-- documentos já emitidos permanecem intactos. O texto abaixo é o arquivo "Modelo_Contrato_Publicidade_Painel_LED_v4.txt"
-- fornecido pelo proprietário, sem alteração de cláusulas e com as 18 variáveis dinâmicas originais.
--
-- NÃO aprovado juridicamente, NÃO ativo e NÃO liberado para teste: entra com active = false (o banco já força a ausência
-- de aprovação). Aprovação, ativação e modo de teste seguem o fluxo oficial (Configurações → Modelos de contrato).
-- Não aplicada em produção sem autorização do proprietário. Reversão: ver supabase/rollback/20261216100000_contract_template_led_v4.rollback.sql.

insert into public.contract_templates (id, group_id, version, title, description, category, modality, content, variables, active)
values (
  '2f2f659c-05bb-4e93-a786-140b271ef720', '34400bd0-6642-4d02-b79a-263b134ac239', 4,
  'Contrato de publicidade em painel LED',
  'Versão 4 (modelo do proprietário, 16/12/2026). Seleção automática para vendas com canal led_panel; renovação automática por prazo indeterminado e aviso prévio de cancelamento de 0 dia vêm das condições acordadas. Pendente de aprovação jurídica; inativa até aprovação e ativação autorizadas.',
  'commercial_led_panel',
  'commercial',
  $content$CONTRATO DE PUBLICIDADE EM PAINEL LED

CONTRATANTE: {{cliente.qualificacao}}
CONTRATADA: {{contratada.razao_social}}, CNPJ {{contratada.cnpj}}, com sede em {{contratada.endereco}}, neste ato representada por {{contratada.representante}}.

As partes acima qualificadas celebram o presente contrato, referente à venda {{venda.referencia}}, com vigência {{venda.vigencia}}, que se regerá pelas cláusulas seguintes.

1. OBJETO
1.1 Exibição de conteúdo publicitário do CONTRATANTE em painel LED da CONTRATADA, nos locais, períodos, durações, frequências e demais condições discriminados na cláusula 2, que integra este contrato.

{{servicos.clausulas}}

3. PREÇO, PAGAMENTO E TRIBUTOS
3.1 Valor total: {{venda.valor}}. O valor individual de cada serviço consta na cláusula 2.
3.2 {{pagamento.condicao}}
3.3 Vencimentos: {{pagamento.vencimentos}}
3.4 Os instrumentos de cobrança de cada vencimento serão emitidos pela CONTRATADA e enviados pelos canais de comunicação previstos na cláusula 12.
3.5 Os valores deste contrato já incluem os tributos incidentes sobre a prestação dos serviços de responsabilidade da CONTRATADA. Retenções exigidas por lei serão feitas conforme a legislação aplicável, e o documento fiscal será emitido pela CONTRATADA.

4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO
4.1 {{encargos_inadimplencia}}
**4.2 Persistindo o atraso por mais de {{tolerancia_inadimplencia_dias}} dias corridos após o vencimento, a CONTRATADA poderá suspender exclusivamente o serviço a que a cobrança vencida se refere, sem afetar os demais serviços.**
4.3 A suspensão será precedida de aviso escrito, com antecedência mínima de 3 (três) dias corridos, informando o débito, a data prevista e a forma de regularização. Sem comprovação da entrega do aviso, a suspensão não será executada.
4.4 A suspensão somente decorre de cobrança vencida e efetivamente devida referente ao próprio serviço. Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão.
**4.5 A suspensão não interrompe o funcionamento do painel nem a veiculação de outros anunciantes. O sistema poderá executá-la automaticamente apenas se o débito permanecer vencido, se o prazo de tolerância ajustado para este contrato tiver transcorrido e se a entrega do aviso estiver comprovada.**
**4.6 Durante a suspensão, não haverá prorrogação automática da vigência. Somente poderão ser cobrados, de forma proporcional, os custos e valores de reserva de espaço comprovadamente mantida em favor do CONTRATANTE, até o limite do valor contratual correspondente e por, no máximo, 30 (trinta) dias de suspensão, vedada a cobrança em duplicidade ou por exibição não realizada.**
**4.7 Persistindo a suspensão por 30 (trinta) dias, a CONTRATADA poderá encerrar o serviço afetado mediante notificação escrita. Não haverá cobrança por períodos posteriores ao encerramento nem pela reserva após esse limite, permanecendo exigíveis apenas os valores anteriores efetivamente devidos.**
4.8 Confirmada a regularização do pagamento e estando o serviço ainda vigente, a CONTRATADA restabelecerá a veiculação tão logo possível, em até 1 (um) dia útil, sem prejuízo dos direitos do CONTRATANTE em caso de falha no restabelecimento.
4.9 A suspensão não extingue as obrigações financeiras já vencidas e efetivamente devidas.

5. MATERIAL PUBLICITÁRIO, DIREITOS E CONTEÚDO
5.1 O CONTRATANTE fornecerá o material publicitário (arte, texto, imagem ou vídeo) com antecedência mínima de {{prazo_material_horas}} horas do início da veiculação, conforme as especificações técnicas informadas por escrito pela CONTRATADA.
**5.2 Entregue o material fora do prazo ou em desacordo com as especificações por motivo imputável ao CONTRATANTE, a CONTRATADA comunicará a ocorrência e buscará reprogramar a veiculação de comum acordo. Se a reprogramação não for possível, somente poderão ser cobrados os valores proporcionais à reserva comprovadamente mantida em favor do CONTRATANTE. Se o atraso ou a falha for imputável à CONTRATADA, haverá compensação na forma da cláusula 7.**
5.3 O CONTRATANTE declara ser titular ou licenciado dos direitos autorais sobre o material e possuir as autorizações de uso de imagem, nome, voz e marcas de terceiros. Responde, nos termos da lei, pelos danos decorrentes do conteúdo fornecido e ressarcirá a CONTRATADA pelos valores comprovadamente suportados em razão de sua responsabilidade pelo conteúdo, assegurados o direito de defesa e a apuração da responsabilidade de cada parte.
5.4 O CONTRATANTE autoriza a CONTRATADA, de forma não exclusiva e limitada ao objeto e ao período deste contrato, a reproduzir e exibir o material e a realizar adequações técnicas necessárias de formato, dimensão, resolução, cor e compressão, sem alterar seu conteúdo.
**5.5 A CONTRATADA poderá recusar ou retirar, mediante comunicação fundamentada, material ilegal, ofensivo, enganoso, abusivo, que viole direitos de terceiros, a legislação eleitoral ou de publicidade exterior, ou que seja incompatível com critérios editoriais previamente informados. O CONTRATANTE poderá substituí-lo no prazo da cláusula 5.1; não havendo substituição, as veiculações não realizadas não serão cobradas.**
5.6 O conteúdo será veiculado de forma identificável como publicidade, conforme o art. 36 da Lei nº 8.078/1990, podendo a CONTRATADA inserir a indicação “Publicidade” ou equivalente.
5.7 É vedada a veiculação de propaganda eleitoral, inclusive antecipada, nos painéis objeto deste contrato (art. 39, § 8º, da Lei nº 9.504/1997 e art. 26 da Resolução TSE nº 23.610/2019). Material dessa natureza será recusado ou retirado na forma da cláusula 5.5.
**5.8 A CONTRATADA não garante resultados comerciais, vendas, alcance, audiência ou conversões decorrentes da publicidade. Essa disposição não dispensa o cumprimento das condições de exibição contratadas.**

6. EXIBIÇÃO, COMPROVAÇÃO, AUTORIZAÇÕES E LICENÇAS
6.1 A duração e a frequência de exibição são definidas na cláusula 2. Inserções contratadas e não realizadas serão apuradas e compensadas de acordo com a cláusula 7, sem franquia automática de perda de exibição.
6.2 A CONTRATADA disponibilizará, mediante solicitação, os registros de exibição efetivamente disponíveis ou relatório com os elementos verificáveis de cumprimento do serviço. A comprovação deverá distinguir programação de inserções efetivamente exibidas, sem presumir exibição apenas pelo agendamento.
6.3 Compete à CONTRATADA manter as autorizações, licenças e cadastros exigidos pela legislação para instalação e funcionamento dos painéis de publicidade exterior.
6.4 Compete ao CONTRATANTE obter as autorizações relativas ao conteúdo do anúncio, como marcas, imagem de pessoas e regras específicas de seu ramo de atividade.

7. INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO
7.1 Havendo interrupção da exibição por causa imputável à CONTRATADA, aplica-se o critério de compensação ajustado: {{criterio_compensacao}}. As inserções não realizadas serão reexibidas em período e condições equivalentes, dentro da vigência, mediante comunicação ao CONTRATANTE. Não sendo possível ou adequado, haverá abatimento ou restituição proporcional ao serviço não prestado.
7.2 A manutenção programada será comunicada com antecedência mínima de 48 (quarenta e oito) horas e realizada preferencialmente fora dos horários de maior circulação. As perdas de exibição serão compensadas conforme a cláusula 7.1, sem excluir manutenções emergenciais necessárias à segurança.
7.3 Ocorrências externas somente serão consideradas caso fortuito ou força maior quando inevitáveis e não imputáveis à parte responsável, nos termos do art. 393 do Código Civil. A CONTRATADA comunicará o ocorrido e buscará reexibir as inserções não realizadas ou promover abatimento proporcional, conforme o caso, preservados os direitos legais do CONTRATANTE.
7.4 Os critérios desta cláusula não excluem os direitos do CONTRATANTE consumidor previstos na Lei nº 8.078/1990, inclusive os do art. 20.

8. VIGÊNCIA, CONTINUIDADE E REAJUSTE
**8.1 A vigência de cada serviço consta na cláusula 2. {{regra_renovacao}} Quando houver aceitação expressa do regime de renovação automática, o serviço continuará por prazo indeterminado após o período inicial, nas condições aceitas, sem necessidade de nova assinatura a cada ciclo e sem renovação de fidelidade. O CONTRATANTE poderá solicitar o encerramento a qualquer tempo, inclusive antes do fim do período inicial, conforme a cláusula 9. A mera ausência de resposta não autoriza a inclusão de novo serviço nem alteração de preço.**
8.2 Os valores contratados permanecem fixos durante o período inicial. Eventual reajuste dependerá de acordo escrito, com critério objetivo, observadas a periodicidade e os limites previstos na legislação. O CONTRATANTE poderá encerrar o serviço sem multa se não aceitar a nova condição.

9. CANCELAMENTO E RESCISÃO
**9.1 A veiculação única ainda não iniciada pode ser cancelada sem custo até 5 (cinco) dias corridos antes da data de início. Após esse prazo, serão devidos apenas custos específicos, autorizados e comprovadamente incorridos a pedido do CONTRATANTE, respeitados os direitos legais de desistência e restituição.**
**9.2 O CONTRATANTE poderá cancelar o serviço recorrente a qualquer tempo, sem multa de fidelidade, mediante solicitação por canal de atendimento da cláusula 12. O prazo de aviso prévio acordado é de {{prazo_cancelamento_dias}} dias corridos. Quando o prazo for zero, o encerramento produzirá efeitos na data solicitada, não anterior ao recebimento do pedido. Quando houver prazo superior a zero, o encerramento produzirá efeitos ao seu término ou em data anterior aceita pelas partes. Não haverá renovação ou cobrança por períodos posteriores ao encerramento. Permanecerão devidos apenas os serviços efetivamente prestados e os valores proporcionais comprovadamente devidos até a data do encerramento; pagamentos antecipados por períodos posteriores serão restituídos proporcionalmente. A CONTRATADA fornecerá confirmação do pedido e da data efetiva do encerramento.**
9.3 O cancelamento ou encerramento de um serviço não cancela os demais.
9.4 Em caso de descumprimento de obrigação contratual, a parte prejudicada poderá rescindir o serviço afetado mediante notificação escrita, sem prejuízo da apuração de perdas e danos na forma da lei.
**9.5 Direito de arrependimento:** quando o CONTRATANTE for consumidor, nos termos da Lei nº 8.078/1990, e a contratação ocorrer fora do estabelecimento comercial, inclusive por meio eletrônico, poderá desistir no prazo legal de 7 (sete) dias, contado da assinatura ou do recebimento do serviço, conforme aplicável, com restituição imediata e monetariamente atualizada dos valores pagos, nos termos do art. 49 da mesma lei.

10. RESPONSABILIDADES
Cada parte responde, nos termos da lei, pelos danos que causar à outra ou a terceiros em razão do descumprimento deste contrato. Nenhuma das partes responde por caso fortuito ou força maior nos limites do art. 393 do Código Civil, observada a cláusula 7.3. Nada neste contrato exclui ou limita direitos assegurados ao CONTRATANTE consumidor pela Lei nº 8.078/1990.

11. PROTEÇÃO DE DADOS PESSOAIS
11.1 As partes tratarão os dados pessoais necessários à execução do contrato, à cobrança, às comunicações, à comprovação das exibições e da assinatura e ao cumprimento de obrigações legais, observada a Lei nº 13.709/2018 (LGPD), com medidas de segurança adequadas. Cada parte responde pelo tratamento que realizar.
11.2 Os dados poderão ser compartilhados com prestadores tecnológicos estritamente necessários à execução do contrato, incluindo serviços de hospedagem, pagamentos, envio de mensagens e assinatura eletrônica, sujeitos a obrigações compatíveis de confidencialidade e segurança.
11.3 Os dados serão conservados durante a vigência e somente pelo prazo necessário ao cumprimento de obrigações legais, à execução das finalidades legítimas e ao exercício regular de direitos, com eliminação ou anonimização quando cabível.
11.4 O titular poderá exercer os direitos previstos no art. 18 da LGPD pelos canais de atendimento da CONTRATADA informados na contratação e na política de privacidade disponibilizada pela CONTRATADA.

12. COMUNICAÇÕES
12.1 As comunicações, inclusive cancelamentos e avisos de suspensão e manutenção, serão realizadas por escrito, pelo e-mail, pelos canais do portal do cliente efetivamente disponíveis ou por WhatsApp de atendimento informado pelas partes. A CONTRATADA disponibilizará canal monitorado para recebimento de solicitações; número destinado exclusivamente ao envio automatizado não será exigido como canal de resposta.
12.2 A entrega, leitura, resposta ou outro meio idôneo de comprovação servirá para demonstrar o recebimento, conforme a finalidade da comunicação. As partes manterão seus contatos atualizados. A confirmação de cancelamento e a comprovação de entrega do aviso de suspensão observarão as cláusulas 9.2 e 4.3. Comunicações sujeitas a forma legal específica observarão essa forma.

13. ASSINATURA ELETRÔNICA
13.1 Este contrato é firmado por assinatura eletrônica na plataforma própria da CONTRATADA, integrada ao seu sistema de gestão. O CONTRATANTE confirma a identidade mediante código de verificação enviado ao e-mail cadastrado; o representante da CONTRATADA confirma sua assinatura mediante reconfirmação de senha. São registrados os elementos de identificação dos signatários, o aceite, a data e hora, o identificador individual da solicitação, o endereço IP de origem capturado pelo servidor e a representação gráfica da assinatura, conforme o fluxo de assinatura. A integridade do documento é protegida por código SHA-256, e a autenticidade poderá ser consultada por meio do código de verificação e do QR Code gerados pela plataforma.
13.2 As partes reconhecem o meio eletrônico acordado como apto à demonstração da autoria e da integridade deste documento, observados os registros produzidos, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001. A assinatura utilizada não corresponde a certificado digital ICP-Brasil.
13.3 A eventual eficácia deste instrumento como título executivo dependerá do atendimento aos requisitos legais aplicáveis, inclusive os do art. 784 do Código de Processo Civil, e não é presumida por este contrato.
13.4 Os registros de identificação, inclusive CPF quando necessário, e as evidências técnicas de assinatura são tratados de forma protegida, para comprovação de autoria e integridade, cumprimento de obrigações legais e exercício regular de direitos. O documento assinado e suas evidências são armazenados em ambiente protegido da CONTRATADA, com acesso controlado. A página pública de verificação não exibe CPF, nome, e-mail, endereço IP ou imagem da assinatura.
13.5 Ao término da assinatura de todas as partes, a CONTRATADA disponibilizará o documento final assinado em formato que permita sua guarda e reprodução, e providenciará seu envio ao e-mail cadastrado do CONTRATANTE. Se a entrega eletrônica falhar, a cópia poderá ser disponibilizada ou reenviada mediante solicitação, sem custo.

14. DISPOSIÇÕES GERAIS
14.1 Este instrumento, inclusive a cláusula 2, reúne todas as condições ajustadas. Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos neste contrato.
14.2 Alterações de condições após a assinatura dependem de aditivo escrito e assinado pelas partes, ressalvado o exercício do direito de cancelamento ou outra faculdade prevista no instrumento ou na legislação.
14.3 A invalidade ou ineficácia de qualquer cláusula não afeta as demais, que permanecem válidas, observado o art. 184 do Código Civil.
14.4 A tolerância de uma parte quanto ao descumprimento de obrigação não implica novação, renúncia ou alteração deste contrato.

15. FORO
Fica eleito o foro da Comarca de {{comarca_foro}} para dirimir controvérsias decorrentes deste contrato, ressalvados os direitos do CONTRATANTE consumidor quanto ao foro de seu domicílio, conforme o art. 101, I, da Lei nº 8.078/1990, e as demais regras legais de competência.

Local e data: conforme o registro da assinatura eletrônica de cada parte.$content$,
  '[
  {
    "key": "cliente.qualificacao",
    "label": "Qualificação do contratante (cadastro do cliente)",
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
  },
  {
    "key": "venda.referencia",
    "label": "Referência da venda",
    "required": true
  },
  {
    "key": "venda.vigencia",
    "label": "Vigência da venda (datas dos serviços)",
    "required": true
  },
  {
    "key": "servicos.clausulas",
    "label": "Cláusula 2: serviços contratados (venda)",
    "required": true
  },
  {
    "key": "venda.valor",
    "label": "Valor total da venda",
    "required": true
  },
  {
    "key": "pagamento.condicao",
    "label": "Condição de pagamento (Financeiro)",
    "required": true
  },
  {
    "key": "pagamento.vencimentos",
    "label": "Vencimentos (títulos emitidos no Financeiro)",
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
    "label": "Regra de renovação (condições acordadas; renovação automática por prazo indeterminado)",
    "required": true
  },
  {
    "key": "prazo_cancelamento_dias",
    "label": "Aviso prévio (dias) para cancelamento de serviço recorrente (condições acordadas; 0 = sem aviso)",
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
