# Padrão documental dos contratos oficiais

> Versão definitiva para revisão (03/12/2026). Substitui o padrão de 01/12/2026 (commit `605dd606`). Somente local,
> na branch `consolidacao/jornalir-auditoria-20261130`. Nada publicado, nenhum modelo ativado, nenhum contrato real
> emitido.
>
> A pasta para revisão do proprietário está na Área de Trabalho, em `CONTRATOS-IR-REVISAO-FINAL`.

## Reaproveitado dos contratos antigos (só a forma)

- Formato A4, cabeçalho limpo, título forte e cláusulas numeradas em fonte serifada.
- Rodapé documental em todas as páginas.
- Marca d'água no documento assinado.
- Assinaturas na última página, com o carimbo técnico individual de cada signatário.

Descartados:

- a identidade da Altnix;
- elementos de proposta, orçamento ou OS;
- o texto jurídico antigo;
- a citação da Lei 14.063/2020;
- o "ID Google" como identificador principal.

## Estrutura

1. **Cabeçalho**, em todas as páginas: logotipo oficial (`logo-escrita.png`) em tamanho reduzido e um traço fino.
2. **Título** centralizado em negrito. Corpo em Times, 12 pt, preto.
3. **Qualificação das partes** pelo próprio texto do modelo. A caixa das partes só aparece se o texto não as qualificar.
4. **Cláusulas.** A cláusula 2 traz a modalidade em português, nunca o código interno.
5. **Anexo Operacional** somente na contratação combinada: a cláusula 2 fica resumida e o Anexo traz as condições completas, uma única vez. Os modelos de serviço único não têm anexo.
6. **Bloco "Assinaturas"** no fim (depois do Anexo, quando houver):
   - local e data, com a frase do próprio modelo;
   - CONTRATADA à esquerda e CONTRATANTE à direita (LOCADORA/LOCATÁRIO na locação), cada uma com assinatura, traço, papel e nome da parte;
   - carimbo técnico logo abaixo;
   - QR de verificação ao lado da assinatura do cliente.
7. **Rubricas** acima do rodapé, em todas as páginas menos a das assinaturas, inclusive no Anexo. Cada rubrica mostra as iniciais e o papel do signatário. Não é cópia da assinatura desenhada: indica as páginas abrangidas pelo aceite eletrônico.
8. **Rodapé**, em todas as páginas:
   - à esquerda, o tipo e o número do documento, o contratante (da contratação) e o código de verificação;
   - à direita, "Página X de Y".
   - O número: no institucional, o número do **contrato**; no comercial, "Venda nº", para não confundir com número de contrato.

### Paginação

- Título de cláusula nunca fica isolado no fim da página: segue com pelo menos duas linhas.
- Nenhum parágrafo deixa uma linha sozinha na página seguinte.
- A fonte nunca é reduzida para caber.
- As assinaturas aproveitam a última página de conteúdo. Se o bloco ficaria sozinho numa página nova, o último parágrafo o acompanha.
- A página das assinaturas pode usar a faixa das rubricas, porque não recebe rubricas.

### Estados do documento

| Estado | O que tem |
| --- | --- |
| Minuta / prévia | Faixa discreta "MINUTA…", tarja clara, **sem** código de verificação e **sem** carimbos. |
| Emitido para assinatura | Número, código de verificação e espaços dos participantes. Nenhuma evidência. |
| Assinado (parcial) | Assinaturas, rubricas e carimbos já registrados. **Sem** marca d'água e **sem** registro de conclusão. |
| Assinado (concluído) | Todas as vagas previstas assinadas. Marca d'água cinza clara em todas as páginas e registro de conclusão sob as assinaturas. |

## Signatários

- **Padrão:** dois blocos. Pessoa jurídica fica identificada no próprio carimbo: "Representa: <empresa> — CNPJ" e a condição de quem assina. Representante legal não vira terceira assinatura.
- **Sem testemunhas (decisão do proprietário, 01/12/2026).** Contratos assinados eletronicamente pelo sistema têm só
  CONTRATADA e CONTRATANTE. O representante legal assina em nome da parte, e o cliente pessoa jurídica não gera
  assinatura adicional.
  - A opção de testemunha saiu dos fluxos novos: a preparação comercial recusa "testemunha" com mensagem clara e o
    convite institucional não tem mais a escolha de função.
  - Mais de um representante da mesma parte só em representação conjunta (comercial).
  - A adequação jurídica do fluxo sem testemunhas depende de aprovação profissional.
- **Função pela vaga, nunca pela ordem de assinatura** (correção definitiva). As vagas são definidas antes de qualquer aceite:
  - comercial: participantes da preparação de signatários (`signer_role` + ordem dentro da mesma função);
  - institucional: todo convite é do CONTRATANTE; a posição segue a ordem de cadastro na rodada.
  - A vaga é gravada no PDF preparado. Uma vaga já assinada nunca é reutilizada.
  - A migration `20261203100000` (função nos convites institucionais) foi **descartada** antes de qualquer aplicação:
    servia só para testemunhas, e nenhum código depende dela.
- **Compatibilidade:** listas e documentos históricos com testemunha continuam legíveis e assináveis na vaga que já
  tinham. O participante não previsto continua recebendo a "Folha complementar de assinatura", sem o CPF/CNPJ de
  nenhuma parte. Esse recurso não recebe mais melhorias.

## Carimbo eletrônico

Fonte de 8 pt, com quebra de linha, sempre dentro do bloco do próprio signatário.

Campos impressos:

- Assinado por, com o CPF **da pessoa que assina** na mesma linha ("Nome — CPF ..."). O CPF só sai quando foi
  identificado e validado (dígitos verificadores), vindo de uma destas fontes:
  - o representante cadastrado da empresa;
  - o representante cadastrado do cliente, quando o nome de quem assina é o dele;
  - a própria parte pessoa física que assina por si.
- Condição: "Representante legal da parte CONTRATANTE", "CONTRATANTE (a própria parte)" ou o cargo do representante da
  CONTRATADA.
- Empresa representada: nome e **CNPJ** da parte, inclusive CNPJ alfanumérico. "Parte representada" é usado quando a
  parte é pessoa física e quem assina é outra pessoa. Documento inválido nunca é impresso.
- E-mail;
- ID de autenticação: rodada/ordem da assinatura, para a empresa; convite, para o cliente;
- IP;
- Data e hora (Brasília);
- Código de verificação;
- "Assinatura eletrônica (MP 2.200-2/2001, art. 10, § 2º); não é certificado ICP-Brasil".

Nada ausente é inventado.

### IP

- **Origem confiável** (`lib/signatures/requestIp.ts`):
  - na Vercel, `x-vercel-forwarded-for` ou `x-real-ip`;
  - em outro proxy, o cabeçalho configurado em `SIGNATURE_TRUSTED_IP_HEADER`;
  - fora disso, nenhum IP é usado;
  - o valor é validado como IPv4/IPv6.
- **Impressão no carimbo:** desligada até a aprovação jurídica e de privacidade (`SIGNATURE_STAMP_IP_ENABLED=true` liga). A proposta de cláusula está no comparativo.

## Textos (v3 simplificada, pendente de aprovação)

Comparativo completo, com motivo e impacto: `CONTRATOS-IR-REVISAO-FINAL/COMPARATIVO-ALTERACOES-TEXTUAIS.txt`.

- Anexo retirado dos modelos de serviço único, e todas as referências a ele revistas.
- Repetições retiradas.
- "seu Anexo" inexistente corrigido.
- Cláusula de assinatura eletrônica com IP e privacidade: **alteração jurídica proposta**.
- **Encerramento (01/12/2026)**, também pendente de aprovação:
  - assinatura do jornal com os dados da CONTRATADA declarados, o que corrige os marcadores literais;
  - 4.2 da assinatura do jornal sem tolerância em dias (não herda os 3 dias do LED), com suspensão só por decisão
    expressa;
  - locação 3.5: encargos sem a referência indevida à suspensão;
  - locação 10.2: sem diária acordada, informa que não há essa cobrança (nunca "R$ 0,00 por dia");
  - combinada 4.6: suspensão e restabelecimento automáticos só nos serviços de painel LED;
  - cláusula 2 e Anexo: linha própria "Condições adicionais negociadas", para que nada se perca sem o Anexo.
- v1/v2 e documentos emitidos permanecem intactos. O sistema decide cláusula 2 e anexo pelo texto do modelo, então versões anteriores geram exatamente o mesmo documento de antes.

## Páginas (mesmas condições, antes → depois)

| Modelo | Antes | Depois |
| --- | --- | --- |
| Assinatura | 3 | 4 (\*) |
| Impresso | 5 | 5 |
| Site | 6 | 5 |
| LED | 6 | 5 |
| Combinada | 7 | 6 |
| Genérico | 6 | 5 |
| Locação | 5 | 5 |

(\*) O "3" anterior saiu de um exemplo que mostrava os dados da CONTRATADA como marcadores literais, mais curtos. Com
os dados reais (correção de 01/12/2026), o bloco "foro + assinaturas" não cabe na 3ª página por poucos pontos e segue
para a 4ª, pela regra de não deixar as assinaturas sozinhas. O cenário excepcional com testemunha foi retirado.

## Verificação de autenticidade (avaliada, não implementada)

O QR (código HMAC por assinatura) e o código do documento estão preservados.

Para consultar digitando o código na página `/verificar-contrato` existente, seria preciso:

1. gravar o código de cada documento emitido numa coluna com índice único (migration);
2. limitar consultas por IP;
3. mostrar só a situação: emitido, assinado parcial ou concluído, hashes do original e do final e quantidade de assinaturas, sem nomes.

Não foi feito nesta rodada.

## Testes

- `test/contract-document-style.test.ts` (12 testes) cobre:
  - rodapé e corpo ≥ 12 pt;
  - paginação;
  - bloco no fim;
  - minuta;
  - fluxo completo com conclusão só no fim;
  - função pela vaga com a testemunha assinando primeiro;
  - participante não previsto;
  - continuação;
  - PDF sem âncora;
  - IP confiável;
  - Anexo;
  - nomes das modalidades.
- Suítes de contratos e assinatura: 338/338. Core: 282/282. `tsc` limpo.
- Migration nova aplicada num Postgres descartável:
  - idempotente;
  - convites existentes ficam como `contratante`;
  - função inválida é recusada.
- Conferência visual página por página dos exemplos fictícios renderizados.
