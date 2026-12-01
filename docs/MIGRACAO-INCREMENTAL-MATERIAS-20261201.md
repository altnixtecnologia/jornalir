# Migração incremental de matérias do site antigo — 26/10 a 01/12/2026

> Executada em 01/12/2026, a partir do ambiente local (sem Vercel, sem cron, sem Actions), com as ferramentas de
> `scripts/legacy-audit`. Destino: banco oficial do Jornal IR (`iqnzrpdccecgalqboeyf`) e bucket R2 `jornalir-media`.

## Delimitação

Pela decisão do proprietário, a busca cobre só **26/10/2026 a 01/12/2026**: a última importação foi em 29/10, e os três
dias anteriores servem só de margem. Ao receber essa decisão, uma varredura completa do acervo, já iniciada, foi
interrompida e seus dados não foram usados. Não houve evidência de lacuna anterior: as 34 matérias de 26 a 29/10 já
estavam completas.

## Ferramentas (reaproveitadas e acrescentadas)

- `gap-inventory.mjs` (novo, **somente leitura**). Percorre cada categoria da página mais recente para trás, até
  passar do início da janela, e reaproveita o parser, a identidade, a barreira de integridade e o limitador de
  requisições existentes.
  - Consulta o banco em lotes e só para a janela.
  - Compara com as matérias do PDF e manuais (`lib/existing-match.mjs`).
  - Correspondência um-para-um: uma matéria existente recebe uma única publicação do site.
  - Detecta republicações na própria origem (mesmo título e texto ≥ 90% idêntico).
- `gap-apply.mjs` (novo). Aplica só os casos seguros, em lotes, com simulação por padrão.
  - Usa a RPC atômica existente `legacy_import_article`.
  - Registra progresso (permite retomar) e todas as alterações, com IDs.
- `lib/importer.mjs`: modo `addOnly` no `reconcileArticleImages`, que só acrescenta fotos faltantes.
  - Nunca altera capa, ordem, legenda ou crédito já existentes.
  - O nome do arquivo no R2 é único e nunca sobrescreve outro objeto.
  - Sem `addOnly`, o comportamento é idêntico ao anterior.

## Resultados (números obtidos)

| Item | Resultado |
| --- | --- |
| Matérias únicas no site antigo na janela | 296 no primeiro inventário; 297 no final (uma publicada durante a execução) |
| Intervalo efetivamente localizado | 2026-10-26 a 2026-12-01 |
| Já existentes e completas (26 a 29/10) | 34 |
| **Matérias novas importadas** | **214** (publicadas, política histórica do legado), **739 fotos** |
| **Matérias do PDF complementadas** | **30**: origem registrada e fotos acrescentadas (73 fotos); título, texto, estado (rascunho), edição e datas preservados |
| Matérias manuais complementadas | 0 (nenhuma correspondência) |
| Fotos importadas no total | 812 (739 + 73), todas novas no R2; nenhuma baixada duas vezes |
| Fotos duplicadas evitadas | 3 republicações e 3 publicações duplicadas da mesma matéria do PDF não importadas (ver revisão); na retomada, 3 fotos já vinculadas reconhecidas e não reenviadas |
| Falhas de foto | 2 (R2 não confirmou o objeto público a tempo); **ambas recuperadas** na retomada, sem duplicar |
| Correspondências duvidosas | 9 (revisão humana) |
| Duplicidades na origem / republicações | 6 (revisão humana) |
| Possível duplicidade histórica já no banco | 1 par (não alterado) |
| Não elegíveis (quarentena de "classificados") | 4 |
| Matérias no banco antes → depois | 23.643 → 23.857 (+214) |
| Fontes do legado antes → depois | 23.597 → 23.841 (+244 = 214 novas + 30 vinculadas ao PDF) |
| Matérias do PDF com foto antes → depois | 1 → 31 |
| Notificações e destaques | **inalterados** (30 eventos, 31 destaques): `notification_mode='none'` e nenhum destaque criado |

### Datas

- As **244** datas gravadas conferem com o texto original do site (`DD/MM/AAAA HH:MM`, em `America/Sao_Paulo`).
- Precisão "data e hora" em todas.
- Perto da meia-noite: "30/11/2026 21:13" foi gravado como `2026-12-01T00:13Z`, que é 30/11 21:13 em Brasília, sem
  deslocar o dia.
- As matérias do PDF continuam sem data de publicação (rascunhos). A data original do site fica registrada só na origem.

## Testes

- **Unitários** (`scripts/legacy-audit`): 26 de 26. Incluem os novos de correspondência com PDF e manual, texto
  idêntico, republicação, coluna recorrente e o modo `addOnly`:
  - capa da equipe preservada;
  - galeria parcial;
  - matéria sem foto;
  - segunda execução sem duplicar.
- **Piloto** de 3 novas e 2 do PDF, conferido no banco (datas, estado, edição, `updated_at` das do PDF inalterado,
  notificações e destaques) e no portal novo (matéria 200, fotos do R2 200).
- **Retomada:** a reexecução processou só os 2 itens pendentes e pulou 242.
- **Segunda execução** do inventário: 0 correspondências pendentes e nenhuma reimportação. Só 1 matéria nova,
  publicada no site durante a execução, que foi importada.
- **Portal:** 10 de 10 fotos de amostra servidas pelo R2. As matérias abrem em `jornalir.vercel.app/noticias/<slug>`.
- **Não ocorreram na janela** (cobertos pelos testes unitários): matéria revisada com fotos já escolhidas pela equipe e
  galeria parcialmente preenchida. As 30 do PDF estavam sem foto.

## Para revisão editorial (nada foi importado ou alterado)

| Data | Site antigo | Matéria existente | Motivo |
| --- | --- | --- | --- |
| 2026-11-13 | [LIVRO LANÇADO NA ALESC TRANSFORMA VIVÊNCIAS  DO AUTISMO EM INSTRUMENTO DE INCLUSÃO](https://www.informativoregional.net/geral/livro-lancado-na-alesc-transforma-vivencias-do-autismo-em-instrumento-de-inclusao.15489324) | PDF: LIVRO LANÇADO NA ALESC TRANSFORMA VIVÊNCIAS DO AUTISMO EM INSTRUMENTO  | confirmed (texto 1/1, título 1) |
| 2026-11-09 | [TORRES BUSCA INCLUSÃO EM PACOTE TURÍSTICO NACIONAL DA CVC](https://www.informativoregional.net/geral/torres-busca-inclusao-em-pacote-turistico-nacional-da-cvc.15488872) | PDF: MUNICÍPIO BUSCA INCLUSÃO EM PACOTE TURÍSTICO NACIONAL DA CVC | doubtful (texto 0.27/0.65, título 0.75) |
| 2026-11-10 | [PREFEITURA DE TORRES RECEBE INSTITUIÇÕES PARA APRESENTAÇÃO DO PROJETO DE PESQUISA CIENTÍFI](https://www.informativoregional.net/geral/prefeitura-de-torres-recebe-instituicoes-para-apresentacao-do-projeto-de-pesquisa-cientifica-sobre-a-viabilidade-ambiental-do-surf-tow-in-na-ilha-dos-lobos.15489018) | PDF: ESTUDO CIENTÍFICO VAI AVALIAR A VIABILIDADE DO SURF TOW-IN NA ILHA DOS | doubtful (texto 0.84/0.48, título 0.29) |
| 2026-11-19 | [TAÇA CIDADE DOS CANYONS DEFINIRÁ OS CAMPEÕES DO FUTSAL](https://www.informativoregional.net/esportes/taca-cidade-dos-canyons-definira-os-campeoes-do-futsal.15489927) | PDF: TAÇA CIDADE DOS CANYONS DE FUTSAL ESTÁ NA RETA FINAL | doubtful (texto 0.56/0.58, título 0.5) |
| 2026-11-19 | [GLORINHA E VILA CONCEIÇÃO LARGAM EM VANTAGEM  NAS SEMIFINAIS DO CAMPEONATO MUNICIPAL DE FU](https://www.informativoregional.net/esportes/glorinha-e-vila-conceicao-largam-em-vantagem-nas-semifinais-do-campeonato-municipal-de-futebol-de-sao-joao-do-sul.15489931) | PDF: SEMIFINAIS DO CAMPEONATO MUNICIPAL DE FUTEBOL INICIAM SÁBADO E DOMINGO | doubtful (texto 0.7/0.55, título 0.22) |
| 2026-11-19 | [DEFINIDOS OS SEMIFINALISTAS DO CAMPEONATO MUNICIPAL DE FUTEBOL – TAÇA JOÃO SELAU PADILHA, ](https://www.informativoregional.net/esportes/definidos-os-semifinalistas-do-campeonato-municipal-de-futebol-taca-joao-selau-padilha-em-mampituba.15489962) | PDF: JOGOS DA REPESCAGEM DA TAÇA JOÃO SELAU PADILHA EM MAMPITUBA ACONTECEM  | doubtful (texto 0.56/0.26, título 0.24) |
| 2026-11-03 | [SÃO JOÃO DO SUL DÁ INÍCIO À TAÇA CIDADE DE VÔLEI](https://www.informativoregional.net/esportes/sao-joao-do-sul-da-inicio-a-taca-cidade-de-volei.15488323) | PDF: TAÇA CIDADE DE VÔLEI TEVE INÍCIO COM PARTICIPAÇÃO DE 09 EQUIPES | doubtful (texto 0.97/0.65, título 0.36) |
| 2026-11-09 | [MOTOCICLISTA MORRE APÓS COLIDIR NA TRASEIRA DE CARRETA EM SÃO JOÃO DO SUL](https://www.informativoregional.net/policia/motociclista-morre-apos-colidir-na-traseira-de-carreta-em-sao-joao-do-sul.15488889) | PDF: JOVEM MOTOCICLISTA MORRE APÓS COLIDIR NA TRASEIRA DE CARRETA EM VILA C | doubtful (texto 0.39/0.33, título 0.5) |
| 2026-11-19 | [SECRETARIA MUNICIPAL DE SAÚDE DE SÃO JOÃO DO SUL CONTINUA COM A CAMPANHA NOVEMBRO AZUL](https://www.informativoregional.net/saude/secretaria-municipal-de-saude-de-sao-joao-do-sul-continua-com-a-campanha-novembro-azul.15489933) | PDF: SECRETARIA DE SAÚDE DE SÃO JOÃO DO SUL PROMOVE A CAMPANHA NOVEMBRO AZU | confirmed (texto 0.93/0.93, título 0.67) |
| 2026-11-04 | [PASSO DE TORRES IMPLANTA TRANSPORTE PÚBLICO MUNICIPAL GRATUITO COM O PROGRAMA PASSO LIVRE](https://www.informativoregional.net/sociais/passo-de-torres-implanta-transporte-publico-municipal-gratuito-com-o-programa-passo-livre.15488473) | PDF: PREFEITURA IMPLANTA TRANSPORTE PÚBLICO MUNICIPAL GRATUITO COM O PROGRA | confirmed (texto 0.97/0.94, título 0.54) |
| 2026-11-08 | [TOMAIZINHO É REELEITO PRESIDENTE DA COLÔNIA DE PESCADORES Z-27 DE SÃO JOÃO DO SUL](https://www.informativoregional.net/sociais/tomaizinho-e-reeleito-presidente-da-colonia-de-pescadores-z-27-de-sao-joao-do-sul.15488792) | PDF: TOMAZ FELICIANO (TOMAIZINHO) É REELEITO PRESIDENTE DA COLÔNIA DE PESCA | doubtful (texto 0.89/0.97, título 0.42) |
| 2026-11-10 | [INAUGUROU EM SÃO JOÃO DO SUL O NOVO SUPERCOOPER  COM INVESTIMENTO SUPERIOR A R$ 22 MILHÕES](https://www.informativoregional.net/sociais/inaugurou-em-sao-joao-do-sul-o-novo-supercooper-com-investimento-superior-a-r-22-milhoes.15488928) | PDF: INAUGURADO O NOVO SUPERCOOPER COM INVESTIMENTO SUPERIOR A R$ 22 MILHÕE | doubtful (texto 0.31/0.64, título 0.55) |
| 2026-11-05 | [SECRETARIA DE EDUCAÇÃO DE SANTA ROSA DO SUL  ENCERRA PROJETO SEMEANDO A LEITURA 2026](https://www.informativoregional.net/geral/secretaria-de-educacao-de-santa-rosa-do-sul-encerra-projeto-semeando-a-leitura-2026.15488566) | — | republicação na origem |
| 2026-11-16 | [SANTA ROSA DO SUL TEM PARECER FAVORÁVEL ÀS CONTAS DE 2025](https://www.informativoregional.net/geral/santa-rosa-do-sul-tem-parecer-favoravel-as-contas-de-2025.15489519) | — | republicação na origem |
| 2026-11-25 | [POLO DA UCS EM TORRES TEM NOVA COORDENADORA](https://www.informativoregional.net/geral/polo-da-ucs-em-torres-tem-nova-coordenadora.15490378) | — | republicação na origem |

**Possível duplicidade histórica (já no banco, não alterada):**
`87b20f6e-4961-4b64-987b-e0ebcc7a1406` (legacy_site, 2026-10-28) "ZÉ MILTON DEBATE EM BRASÍLIA A RENEGOCIAÇÃO DE DÍVIDAS DOS PRODUTORES RURAIS" ×  `d34bad18-c5c6-4ab3-9b10-d104148c7669` (legacy_site, 2026-10-28) "ZÉ MILTON DEBATE EM BRASÍLIA A RENEGOCIAÇÃO DE DÍVIDAS DOS PRODUTORES RURAIS"

**Quarentena ("classificados", política existente):**
- 2026-10-27 — [SANTA CATARINA CHEGA A 3 MILHÕES DE CARTEIRAS DE IDENTIDADE NACIONAL EMITIDAS](https://www.informativoregional.net/classificados/santa-catarina-chega-a-3-milhoes-de-carteiras-de-identidade-nacional-emitidas.15487803)
- 2026-10-30 — [FIM DE SEMANA E FERIADO TERÃO CALOR E TEMPORAIS ISOLADOS EM SANTA CATARINA](https://www.informativoregional.net/classificados/fim-de-semana-e-feriado-terao-calor-e-temporais-isolados-em-santa-catarina.15488136)
- 2026-10-30 — [FERIADO PROLONGADO DE FINADOS DEVE LEVAR MAIS DE 585 MIL MOTORISTAS À BR-101 NO SUL DE SC](https://www.informativoregional.net/classificados/feriado-prolongado-de-finados-deve-levar-mais-de-585-mil-motoristas-a-br-101-no-sul-de-sc.15488143)
- 2026-11-13 — [CALOR DE ATÉ 35 °C E TEMPORAIS ISOLADOS MARCAM O FIM DE SEMANA EM SANTA CATARINA](https://www.informativoregional.net/classificados/calor-de-ate-35-c-e-temporais-isolados-marcam-o-fim-de-semana-em-santa-catarina.15489393)

## Retomar ou repetir

Na cópia principal:

    node --env-file=<.env.local> scripts/legacy-audit/gap-inventory.mjs            # leitura; janela padrão desde 26/10
    node --env-file=<.env.local> scripts/legacy-audit/gap-apply.mjs --only=novas,pdf # simulação
    node --env-file=<.env.local> scripts/legacy-audit/gap-apply.mjs --only=novas,pdf --commit

Os registros (inventários, alterações com IDs, progresso e exceções de imagem) ficam em
`scripts/legacy-audit/output/`, que é ignorado pelo git e fica só na máquina local.
