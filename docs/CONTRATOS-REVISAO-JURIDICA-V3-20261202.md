# Revisão final dos sete modelos de contrato e segurança do versionamento — 02/12/2026

**Estado: PREPARADO LOCALMENTE.** Nenhum push, deploy, migration em produção, ativação de modelo, emissão real, notificação ou
cobrança. As sete novas versões estão **inativas e pendentes de aprovação jurídica**. Exportação integral:
`Área de Trabalho/MODELOS-CONTRATOS-REVISADOS.txt`.

## 1. Inventário (antes da mudança)

| Modelo | Categoria | Versões | Situação (local; em produção só v1 existe, inativa) | Seleção |
|---|---|---|---|---|
| Assinatura do jornal | `assinaturas` (institucional) | v1, v2 → **v3** | inativas, sem aprovação | manual (Financeiro → Contratos) |
| Impresso | `commercial_newspaper` | v1, v2 → **v3** | idem | automática, canal `newspaper` |
| Site | `commercial_website` | v1, v2 → **v3** | idem | canal `website` |
| Painel LED | `commercial_led_panel` | v1, v2 → **v3** | idem | canal `led_panel` |
| Combinado | `commercial_combined` | v1, v2 → **v3** | idem | documento único |
| Genérico | `commercial_generic` | v1 → **v2** | idem | canais sem modelo próprio |
| Locação | `commercial_equipment_rental` | v1, v2 → **v3** | idem | canal `equipment_rental` |

Caminhos de geração conferidos: prévia/PDF de conferência (marca de minuta), verificação antes da revisão, aprovação da
conferência, emissão definitiva comercial, aditivos (regra própria), geração institucional por modelo, montagem de contratação.

### Falhas encontradas e corrigidas
1. **"Mais recente" tratado como "oficial"** em quatro pontos: escolha automática, vínculo de modelo (trigger), emissão (TS) e
   trava de documentos no banco. Criar uma versão nova desligaria a versão aprovada em uso. Agora todos exigem a versão
   **oficial** (`contract_template_is_official`: ativa + aprovada + hash do texto igual ao aprovado + modo texto).
2. **Genérico como alternativa silenciosa**: em documento individual era aceito para qualquer canal (inclusive impresso, site,
   LED e locação) quando o modelo próprio não estava disponível. Agora só para canais sem modelo próprio.
3. **Geração institucional definitiva sem trava no servidor**: a tela filtrava modelos ativos, mas a ação aceitava qualquer
   identificador (inclusive minuta). Agora confere modelo oficial, recusa modelo comercial e bloqueia marcador sem valor.
4. **Divergência de valores**: a cláusula 2 recalculava total = unitário arredondado × quantidade (ex.: R$ 100,00 / 3 → R$ 99,99)
   enquanto o Anexo mostrava R$ 100,00. Agora usa o total da venda; soma dos serviços ≠ valor da venda bloqueia a emissão.
5. **Informação interna no documento do cliente**: justificativa do valor negociado, "aditivo versionado", código do canal,
   "proposta original", "cobrança de teste", "módulo de locações", rodapé `modelo "…" v2`. Removidos (seguem na auditoria).
6. PDF com corpo 11 pt → **12 pt** (inclusive qualificação das partes); cláusulas limitativas em **negrito**; cabeçalho
   LOCADORA/LOCATÁRIO na locação; assinaturas em blocos separados (antes se fundiam).
7. Trava no banco para `contract_documents` (institucional): documento gerado por modelo só com modelo oficial e versão exata.

Não houve emissão real; o versionamento exato continua gravado em cada documento (`template_id` + `template_version`) e o PDF
emitido tem SHA-256 registrado (o mesmo arquivo segue para assinatura).

## 2. Separação das alterações

- **Técnicas/redação**: retirada dos avisos de minuta do texto definitivo (só na prévia), títulos limpos, numeração, terminologia
  da locação, fonte 12, destaque, Anexo coerente, formatação de CPF/CNPJ/CEP, assinaturas.
- **Exigências legais incorporadas**: arrependimento (CDC art. 49, inclusive PJ consumidora — arts. 2º e 29), interpretação
  favorável (CDC 47; CC 423), identificação publicitária (CDC 36), vício do serviço (CDC 20, assinatura), foro do consumidor
  (CDC 101, I), nulidade parcial (CC 184), caso fortuito (CC 393), locação (CC 565–578; 566, 567, 569, 575), assinatura
  eletrônica (MP 2.200-2/2001, art. 10, §2º; sem promessa de título executivo — CPC 784), LGPD, legislação eleitoral.
- **Condições comerciais negociáveis** (já existentes, editáveis na revisão): encargos, tolerância, aviso, material, foro,
  compensação, cancelamento parcial, caução, diária, logística.
- **Política do sistema** (pedido do proprietário): multa ≤ 2%, juros ≤ 1% a.m. (interface, servidor, banco; sem retroatividade);
  renovação automática bloqueada até haver regra de reajuste.
- **Decisões do proprietário** e **validação do advogado**: seção E da exportação (prorrogação na suspensão da assinatura, prazo
  de devolução da caução, reajuste, cobranças de veiculação não realizada, notificações; foro competente, art. 784 do CPC, art. 54
  do CDC, regras eleitorais, correção monetária — redação sugerida, não implementada).

Fontes oficiais (Planalto, consultadas em 02/12/2026): CDC arts. 2º, 20, 29, 36, 47, 49 e CC arts. 566, 567, 569, 575 e MP
2.200-2 art. 10 §2º conferidos no texto; CDC 54 e 101, CC 184/389/393/406/423 e Lei 9.504 art. 39 §8º só por resumo; CPC art. 784
§4º não localizado na leitura — **conferência literal pelo advogado**. Ajuste feito após a conferência: a cláusula de defeito na
locação passou a seguir o art. 567 (opção do locatário: redução proporcional ou resolução).

## 3. Arquivos

- Migration aditiva `supabase/migrations/20261202100000_contract_templates_v3_legal_review.sql` (**9ª pendente**, depois da
  `20261201150000`): 7 inserts (forçados inativos pelo banco), `contract_template_is_official`, seleção automática, vínculo,
  trava de documentos comerciais e institucionais, política de encargos (`NOT VALID`) e texto padrão de cancelamento parcial.
- `lib/contracts/officialTemplateGate.ts` (novo), `commercialIssuance.ts`, `financeiro/contratos/template-generation-actions.ts`,
  `contractComposition.ts`, `commercialContractPreview.ts`, `commercialTemplateVariables.ts`, `commercialQualification.ts`,
  `contractTemplatePdf.ts`, `commercialContractTerms(.ts|Store.ts)`, telas de condições; `packages/core/.../contract-template-merge.ts`
  (`cliente.qualificacao`, aditivo: só modelos que usam a chave).

## 4. Testes (somente afetados)

- `tests/security/contract-templates-v3-assertions.sql` (rollback): estado inicial, nada escolhido sem modelo oficial, genérico
  não substitui impresso/LED, v3 oficial escolhida, **v4 rascunho não substitui a oficial**, vínculo com modelo não oficial e
  genérico em LED recusados, revisão bloqueada com local/objeto pendente, **emissão recusada com modelo não aprovado e com versão
  divergente**, política de encargos no banco, documento institucional só com modelo oficial/versão exata. **OK.**
- Reexecutados: `commercial-contract-terms-assertions.sql` e `commercial-contract-waiver-assertions.sql` (fixture atualizada
  para hash real) **OK**. `commercial-contract-templates-v2-assertions.sql` retrata o estado anterior à v3 (anotado).
  `commercial-auto-contract-assertions.sql` depende de fixture de banco descartável antiga (não disponível localmente).
- TypeScript: `commercial-contract-templates-v3.test.ts` (17) + 15 arquivos afetados: **169/169**; `packages/core` **282/282**;
  `tsc` limpo. Testes antigos que afirmavam "versão mais recente" e a justificativa no contrato foram atualizados para a nova regra.
- Documentos de teste dos 7 modelos gerados em PDF e inspecionados visualmente (3 a 7 páginas; prévia com marca de minuta;
  definitivo sem marca; corpo ≥ 12 pt conferido por extração de texto).

## 5. Riscos remanescentes

1. Banco local de teste estava com o histórico de migrations desatualizado (algumas aplicadas antes por psql); `supabase db reset`
   não foi autorizado. A migration nova aplica do zero numa transação, mas a validação final deve ser feita em banco limpo.
2. A migration histórica `20261117193000_article_original_source_url.sql` contém `do $ begin` (sintaxe inválida em psql puro);
   não alterada (histórica). Conferir como foi aplicada em produção antes do próximo `db reset`.
3. Entre a conferência jurídica da contratação e a emissão, mudanças nos Dados da empresa alteram o texto emitido (a trava de
   versão do modelo não cobre dados cadastrais).
4. Publicação depende da ordem: migrations `…150000` e depois `20261202100000`, antes do deploy do código.
