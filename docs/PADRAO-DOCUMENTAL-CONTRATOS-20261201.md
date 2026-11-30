# Padrão documental dos contratos oficiais — 01/12/2026

> Somente local, na branch `consolidacao/jornalir-auditoria-20261130`. Nada foi publicado, nenhuma migration foi
> criada, nenhum modelo foi ativado e nenhum contrato real foi emitido.

## Referência usada

Contratos assinados antigos da Altnix (`TVBOX/Contratos/Todos assinados`, por exemplo o contrato de locação nº 001,
4 páginas). Serviram apenas de referência **visual**. A proposta comercial nº 40, que está na mesma pasta, foi
descartada como referência.

### Reaproveitado (só a forma)
- Página A4 com cabeçalho limpo, título forte no topo e cláusulas numeradas em fonte serifada.
- Rodapé em todas as páginas:
  - à esquerda, "Documento nº X | Cliente: Nome" e "Cód. Verificação";
  - à direita, "Página X de Y".
- Marca d'água grande e discreta da marca no documento assinado.
- Última página com local e data e as assinaturas, cada uma com o carimbo técnico logo abaixo, em texto pequeno e
  centralizado. O carimbo traz: Assinado por, Email, CPF/CNPJ, ID de autenticação, IP, Data e hora,
  Cód. Verificação e Validade jurídica.

### Descartado
- A identidade da Altnix: logotipo, "Muito além de serviço" e "Salmos 118:8".
- Todo elemento de proposta, orçamento ou OS: tabelas de itens, totais, "Condições comerciais", "Validade da
  proposta" e "Enviado por".
- O **texto jurídico** antigo, por exemplo o reajuste pelo IPCA, o bloqueio após 15 dias e o foro de Florianópolis.
  O conteúdo continua vindo dos modelos oficiais revisados.
- A citação da Lei 14.063/2020 no carimbo. O carimbo cita o fundamento que já consta da cláusula de assinatura
  eletrônica dos modelos oficiais: MP 2.200-2/2001, art. 10, § 2º.
- O "ID Google" como identificador principal. A evidência Google, quando existe, continua no comprovante
  separado.

## Estrutura final do contrato
1. **Cabeçalho**, em todas as páginas: logotipo oficial `logo-escrita.png` e um traço fino.
2. **Título**: a primeira linha do modelo, centralizada, em negrito.
3. **Qualificação das partes**: o próprio texto do modelo. A caixa CONTRATADA/CONTRATANTE só aparece quando o
   texto não qualifica as partes, para não repetir as mesmas informações.
4. **Cláusulas e Anexo Operacional**: sem nenhuma alteração de conteúdo.
5. **Bloco "Assinaturas"**, sempre no fim do documento, depois do Anexo:
   - a frase "Local e data…" do próprio modelo;
   - as células CONTRATADA e CONTRATANTE, ou LOCADORA e LOCATÁRIO na locação. Cada célula tem o espaço da
     assinatura, um traço, o papel e o nome da parte, com o carimbo técnico logo abaixo;
   - os traços "_____" em texto do modelo deixam de ser impressos, porque a célula os substitui.
6. **Rubricas**: numa faixa própria acima do rodapé, em todas as páginas menos a das assinaturas.
7. **Rodapé**, em todas as páginas: "Documento nº | Cliente", código de verificação e "Página X de Y".
8. **Documento assinado**: marca d'água com o símbolo `logo-ir.png`, em tom único e discreto, aplicada a todas as
   páginas na primeira assinatura.

**Prévia ou minuta:** usa o mesmo layout, sem código de verificação e sem carimbo. O rodapé informa "Sem código de
verificação: documento ainda não emitido". A tarja "MINUTA" continua onde já existia.

### Mais de um signatário
- **Empresa com vários representantes:** as células ficam em duas por linha na última página.
- **Signatários que não cabem na última página:** o bloco recebe um aviso e é acrescentada a folha de assinaturas
  já existente no sistema. Isso só ocorre com muitos signatários e a página final cheia.
- **Segundo signatário do lado do cliente** (não há caixa reservada para ele): recebe uma "Folha complementar de
  assinatura" no mesmo padrão. O papel aparece como "Signatário adicional" e o CPF/CNPJ não é impresso, porque o
  sistema não sabe se a pessoa é parte, representante ou testemunha.

## Como funciona
- **`src/lib/contracts/contractDocumentStyle.ts`:** geometria, código de verificação, cabeçalho, rodapé, marca
  d'água, células e carimbo técnico.
- **`contractTemplatePdf.ts`:** o gerador. Grava uma **âncora** nas palavras-chave do PDF com a posição do bloco de
  assinaturas, o código e as partes.
- **`companySignaturePdf.ts`:** com âncora, a preparação posiciona as assinaturas no bloco, sem página extra. O
  carimbo aplica a marca d'água e o carimbo técnico. **Sem âncora** (PDF externo ou documento antigo), o fluxo
  anterior segue igual.
- **`signedContractPdf.ts`:** o cliente assina no bloco, com o QR de verificação ao lado do carimbo.
- **Ativos da marca:** ficam embutidos em `contractBrandAssets.generated.ts`, gerados por
  `scripts/generate-contract-brand-assets.cjs` a partir de `public/brand`.
- **Código de verificação:** `XXXX-XXXX-XXXX-XXXX`, derivado do identificador estável do documento:
  - na venda, do UUID determinístico do documento;
  - no institucional, do UUID do arquivo gerado;
  - no aditivo, do UUID do aditivo.

  O código é o mesmo no rodapé e em todos os carimbos.
- **IP:** é lido no servidor no momento da confirmação. Vale para a empresa e para o cliente.
- **ID de autenticação:**
  - empresa: rodada/sequência da assinatura;
  - cliente: identificador do convite.

**Contratos já emitidos ou assinados não mudam.** O padrão vale para emissões novas.

## Testes
- `test/contract-document-style.test.ts` (7 testes) cobre:
  - rodapé, código e paginação;
  - bloco na última página depois do Anexo;
  - prévia sem código;
  - preparação sem folha extra;
  - os carimbos da empresa e do cliente;
  - marca d'água única;
  - a folha complementar;
  - o recurso quando os signatários não cabem;
  - PDF sem âncora;
  - a imutabilidade das versões.
- Suítes de contratos e assinatura: 310 de 310 passaram. `tsc` limpo.
- Exemplo fictício renderizado e conferido página a página (arquivos na Área de Trabalho:
  `EXEMPLO-FICTICIO-contrato-padrao-documental-*.pdf`).

## Pendências e riscos
- **IP no PDF:** o banco guarda só o hash do IP. Agora o IP aparece impresso no PDF assinado, que é armazenado e
  entregue às partes. A cláusula de assinatura eletrônica dos modelos v3 não lista o IP entre os dados registrados.
  **Levar ao advogado**: incluir "endereço IP" na cláusula ou retirar o IP do carimbo.
- **Código de verificação:** identifica o documento e confere páginas com carimbos. A consulta pública continua
  sendo pelo QR de cada assinatura. Consultar diretamente pelo código exigiria uma rota e um índice novos, e não foi
  feito.
- **Papel por convite:** a decisão anterior continua pendente. Numa rodada com vários convites, a caixa CONTRATANTE
  fica com o primeiro que assina.
- **Testes manuais:** a impressão do logotipo no papel deve ser conferida num primeiro documento real.
