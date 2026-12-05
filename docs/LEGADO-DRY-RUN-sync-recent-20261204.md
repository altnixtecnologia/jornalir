# Dry-run de sincronização do site legado (04/12/2026)

Gerado em: 2026-12-04T12:10:59.919Z · SOMENTE LEITURA — nenhuma matéria/imagem foi gravada, nenhum `--commit` executado.

## Resumo

| Métrica | Valor |
|---|---|
| Última matéria já existente no banco (corte do sync) | "CIS AMESC AVANÇA NA REESTRUTURAÇÃO E PROJETA AMPLIAÇÃO DOS SERVIÇOS DE SAÚDE" — 01/12/2026, 13:41:00 |
| Data de corte usada na varredura | 30/11/2026 |
| Período efetivamente comparado | 30/11/2026 a 04/12/2026 |
| Itens encontrados no site (antes de deduplicar) | 204 |
| Candidatas únicas no intervalo | 55 |
| Já existem no banco novo (só mídia a reconciliar) | 23 |
| **Novas elegíveis para importar** | **32** |
| Duplicata confirmada de matéria manual (fora da importação) | 0 |
| Ambígua vs. matéria manual — revisão humana (fora da importação) | 0 |
| Precisam de revisão manual | 0 |
| Em quarentena editorial | 0 |
| Rejeitadas (falha de busca) | 0 |
| Exceções de data | 0 |
| Falha ao buscar detalhe (sem conclusão) | 0 |
| Existentes idênticas ao site | 21 |
| Existentes com divergência | 2 (site: 2; sistema: 0; ambos: 0) |
| Imagens pendentes nas novas elegíveis | 143 |
| Imagens faltando em matérias existentes | 40 (em 2 matéria(s)) |
| Galerias com mais de 20 imagens (parser guarda 20) | 0 |

## Distribuição por categoria

| Editoria legada → destino | Novas | Existentes | Fora da importação |
|---|---|---|---|
| esportes → esporte | 4 | 4 | 0 |
| geral → geral | 15 | 11 | 0 |
| policia → policia | 1 | 1 | 0 |
| politica → politica | 2 | 0 | 0 |
| saude → saude | 2 | 1 | 0 |
| sociais → sociais | 8 | 6 | 0 |

## Estimativa de consumo da importação efetiva (`--commit --publish-recent`)

| Recurso | Estimativa |
|---|---|
| Downloads de imagem do site legado | 143 |
| Requisições ao Supabase (aprox.) | 528 |
| Objetos gravados no R2 (PUT) | 143 |
| Conferências públicas no R2 (GET) | 143 |
| Volume original das imagens (antes da conversão WebP; teto) | 25.0 MB |

## Divergências das matérias já existentes (nada é sobrescrito)

- **BOM PÚBLICO PRESTIGIA O INÍCIO DA PROGRAMAÇÃO DO NATAL DOS CANYONS EM PRAIA GRANDE** — alterada no site de origem depois da importação; campos diferentes: nenhum (só o hash de origem mudou); imagens faltando: 13; slug `bom-publico-prestigia-o-inicio-da-programacao-do-natal-dos-canyons-em-praia-gran-15490801` (published); https://www.informativoregional.net/sociais/bom-publico-prestigia-o-inicio-da-programacao-do-natal-dos-canyons-em-praia-grande.15490801
- **ADMINISTRAÇÃO MUNICIPAL DE MAMPITUBA ABRE A PROGRAMAÇÃO DO 2º NATAL ILUMINADO** — alterada no site de origem depois da importação; campos diferentes: nenhum (só o hash de origem mudou); imagens faltando: 27; slug `administracao-municipal-de-mampituba-abre-a-programacao-do-2o-natal-iluminado-15490873` (published); https://www.informativoregional.net/sociais/administracao-municipal-de-mampituba-abre-a-programacao-do-2o-natal-iluminado.15490873


## Matérias (ordem cronológica)

### 1. AMESC REÚNE PREFEITOS E REFORÇA APOIO PARA DESENVOLVIMENTO REGIONAL

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 07:42` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/amesc-reune-prefeitos-e-reforca-apoio-para-desenvolvimento-regional.15490777
- **Situação no banco novo:** já existe (articles.id=90d47cb2-3900-4caf-842a-9eba68010b91)
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15913218/file/desktop/WhatsApp%20Image%202026-11-29%20at%2016.55.49%20%281%29.jpeg?1796035413)
- **Inconsistências:** nenhuma

---

### 2. ORDEM NOS ESPAÇOS PÚBLICOS: PREFEITURA DE TORRES REALIZA OPERAÇÃO DE RECOLHIMENTO DE PATINETES IRREGULARES

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 08:53` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/ordem-nos-espacos-publicos-prefeitura-de-torres-realiza-operacao-de-recolhimento-de-patinetes-irregulares.15490785
- **Situação no banco novo:** já existe (articles.id=dd77ed08-6637-464c-9f2e-301c9b143071)
- **Imagens identificadas:** 6 (capa: https://suitacdn.cloud-bricks.net/fotos/15913233/file/desktop/patinetes02.jpg?1796039760)
- **Inconsistências:** nenhuma

---

### 3. TORRES ABRE A TEMPORADA DE VERÃO 2026/2027 COM FESTA NA ORLA DO MAMPITUBA

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 11:49` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/torres-abre-a-temporada-de-verao-2026-2027-com-festa-na-orla-do-mampituba.15490813
- **Situação no banco novo:** já existe (articles.id=df4d7528-b1da-4677-a129-00042dd5a540)
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15913352/file/desktop/928056421_1674130468082404_290720144685933071_n.jpg?1796050183)
- **Inconsistências:** nenhuma

---

### 4. CARREATA DE NATAL HAVAN ENCANTA MORADORES DE TORRES (RS)

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 14:16` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/carreata-de-natal-havan-encanta-moradores-de-torres-rs-.15490816
- **Situação no banco novo:** já existe (articles.id=8254ea70-9dd6-4e32-8d46-f6fbb649e01e)
- **Imagens identificadas:** 2 (capa: https://suitacdn.cloud-bricks.net/fotos/15913355/file/desktop/WhatsApp%20Image%202026-11-30%20at%2014.11.11.jpeg?1796059082)
- **Inconsistências:** nenhuma

---

### 5. GRUPO PRIMAVERA ESPECIAL ENCERRA ATIVIDADES DE 2026 EM MORRINHOS DO SUL

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 15:49` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/grupo-primavera-especial-encerra-atividades-de-2026-em-morrinhos-do-sul.15490841
- **Situação no banco novo:** já existe (articles.id=bb36cb2e-5f32-412a-b453-5ab18cd9cff7)
- **Imagens identificadas:** 8 (capa: https://suitacdn.cloud-bricks.net/fotos/15913422/file/desktop/931884880_1453447253627215_7181352352791604433_n.jfif?1796064701)
- **Inconsistências:** nenhuma

---

### 6. UCS TORRES OFERTA CURSOS DE GRADUAÇÃO EM ADMINISTRAÇÃO E GESTÃO FINANCEIRA

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 16:18` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/ucs-torres-oferta-cursos-de-graduacao-em-administracao-e-gestao-financeira.15490848
- **Situação no banco novo:** já existe (articles.id=95fe0ead-0f93-40ca-926d-598b4dbc13ca)
- **Imagens identificadas:** 2 (capa: https://suitacdn.cloud-bricks.net/fotos/15913435/file/desktop/L%C3%A9o%20Selau-11.jpg.jpeg?1796066375)
- **Inconsistências:** nenhuma

---

### 7. DEZEMBRO COMEÇA COM CALOR ACIMA DOS 30 °C E TEMPORAIS EM SANTA CATARINA

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 16:48` — data normalizada: 30/11/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/dezembro-comeca-com-calor-acima-dos-30-c-e-temporais-em-santa-catarina.15490854
- **Situação no banco novo:** já existe (articles.id=e06f8634-d5d8-41b3-a89c-ed93ec914853)
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913448/file/desktop/previs%C3%A3o%20dos%20tempos.jpg?1796068237)
- **Inconsistências:** nenhuma

---

### 8. FINAIS DA TAÇA CIDADE DOS CANYONS DE BOCHA E SINUCA REÚNEM COMPETIDORES EM PRAIA GRANDE

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 11:16` — data normalizada: 30/11/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/finais-da-taca-cidade-dos-canyons-de-bocha-e-sinuca-reunem-competidores-em-praia-grande.15490809
- **Situação no banco novo:** já existe (articles.id=41e5de60-c179-49bd-a497-081448c93ab2)
- **Imagens identificadas:** 11 (capa: https://suitacdn.cloud-bricks.net/fotos/15913341/file/desktop/WhatsApp%20Image%202026-11-30%20at%2011.09.44.jpeg?1796048267)
- **Inconsistências:** nenhuma

---

### 9. ESPORTE DE PRAIA GRANDE REALIZA FINAIS DA TAÇA CIDADE DE TÊNIS DE MESA

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 11:23` — data normalizada: 30/11/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/esporte-de-praia-grande-realiza-finais-da-taca-cidade-de-tenis-de-mesa.15490810
- **Situação no banco novo:** já existe (articles.id=a0ab0112-b16c-4bee-b4d8-740caa9df20b)
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15913345/file/desktop/WhatsApp%20Image%202026-11-30%20at%2011.14.04%20%281%29.jpeg?1796048712)
- **Inconsistências:** nenhuma

---

### 10. TORRES ENTREGA NOVOS EQUIPAMENTOS E FARDAMENTO PARA A GUARDA MUNICIPAL

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 15:26` — data normalizada: 30/11/2026
- **Editoria legada / destino:** policia → policia
- **URL de origem:** https://www.informativoregional.net/policia/torres-entrega-novos-equipamentos-e-fardamento-para-a-guarda-municipal.15490833
- **Situação no banco novo:** já existe (articles.id=dcf8a9d6-3107-4882-bedc-b61d3496fb0b)
- **Imagens identificadas:** 4 (capa: https://suitacdn.cloud-bricks.net/fotos/15913393/file/desktop/932943212_1674319064730211_5670192250465183712_n.jpg?1796063238)
- **Inconsistências:** nenhuma

---

### 11. BOM PÚBLICO PRESTIGIA O INÍCIO DA PROGRAMAÇÃO DO NATAL DOS CANYONS EM PRAIA GRANDE

- **Status:** já existe — alterada no site de origem depois da importação
- **Data original (listagem, com hora real):** `30/11/2026 10:11` — data normalizada: 30/11/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/bom-publico-prestigia-o-inicio-da-programacao-do-natal-dos-canyons-em-praia-grande.15490801
- **Situação no banco novo:** já existe (articles.id=d0fb4d56-b26e-4a31-8ac0-093892553d16)
- **Imagens identificadas:** 33 (capa: https://suitacdn.cloud-bricks.net/fotos/15913283/file/desktop/IMG_0117.JPG?1796044356)
- **Inconsistências:** nenhuma

---

### 12. TORRES REALIZA LANÇAMENTO DA CAMPANHA DE NATAL NO COMÉRCIO NO DIA 6 DE DEZEMBRO

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `30/11/2026 15:32` — data normalizada: 30/11/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/torres-realiza-lancamento-da-campanha-de-natal-no-comercio-no-dia-6-de-dezembro.15490837
- **Situação no banco novo:** já existe (articles.id=848db629-d277-44a0-81bb-39e29746aec5)
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913397/file/desktop/931577953_1670985851730199_869403881302175473_n.jpg?1796063592)
- **Inconsistências:** nenhuma

---

### 13. ADMINISTRAÇÃO MUNICIPAL DE MAMPITUBA ABRE A PROGRAMAÇÃO DO 2º NATAL ILUMINADO

- **Status:** já existe — alterada no site de origem depois da importação
- **Data original (listagem, com hora real):** `30/11/2026 21:13` — data normalizada: 30/11/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/administracao-municipal-de-mampituba-abre-a-programacao-do-2o-natal-iluminado.15490873
- **Situação no banco novo:** já existe (articles.id=d2d543d1-f84d-4ace-a5a3-c6aaa1a5e428)
- **Imagens identificadas:** 47 (capa: https://suitacdn.cloud-bricks.net/fotos/15913596/file/desktop/WhatsApp%20Image%202026-11-30%20at%2019.59.46.jpeg?1796085014)
- **Inconsistências:** nenhuma

---

### 14. CIS AMESC AVANÇA NA REESTRUTURAÇÃO E PROJETA AMPLIAÇÃO DOS SERVIÇOS DE SAÚDE

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 13:41` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/cis-amesc-avanca-na-reestruturacao-e-projeta-ampliacao-dos-servicos-de-saude.15490948
- **Situação no banco novo:** já existe (articles.id=87fad862-1c8f-4331-bb0e-eb7b79943b49)
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15913763/file/desktop/WhatsApp%20Image%202026-12-01%20at%2012.47.57.jpeg?1796143290)
- **Inconsistências:** nenhuma

---

### 15. PASSO DE TORRES REALIZA O NATAL ILUMINADO NESTE FIM DE SEMANA 4, 5 E 6 DE DEZEMBRO

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 08:06` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/passo-de-torres-realiza-o-natal-iluminado-neste-fim-de-semana-4-5-e-6-de-dezembro.15490911
- **Situação no banco novo:** já existe (articles.id=ad07fb1a-f42b-409d-b2f8-51342a68f8f6)
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15913683/file/desktop/WhatsApp%20Image%202026-11-30%20at%2018.24.07.jpeg?1796123265)
- **Inconsistências:** nenhuma

---

### 16. PASSO DE TORRES REÚNE ARTISTAS E COMUNIDADE NO CONEXÃO CULTURA E APRESENTA FESTIVAL LITERÁRIO DE 2027

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 08:09` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/passo-de-torres-reune-artistas-e-comunidade-no-conexao-cultura-e-apresenta-festival-literario-de-2027.15490912
- **Situação no banco novo:** já existe (articles.id=0502b8a1-802d-4370-8e6c-ed7a9dd50639)
- **Imagens identificadas:** 4 (capa: https://suitacdn.cloud-bricks.net/fotos/15913685/file/desktop/WhatsApp%20Image%202026-12-01%20at%2007.00.10%20%282%29.jpeg?1796123424)
- **Inconsistências:** nenhuma

---

### 17. RECONHECIMENTO E GRATIDÃO: PREFEITURA DE TORRES HOMENAGEIA A SERVIDORA ANA ELISA DE FREITAS BENTES VIDAL EM SUA APOSENTADORIA

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 10:59` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/reconhecimento-e-gratidao-prefeitura-de-torres-homenageia-a-servidora-ana-elisa-de-freitas-bentes-vidal-em-sua-aposentadoria.15490944
- **Situação no banco novo:** já existe (articles.id=2fb6f1a3-4505-491c-83bb-bc36f374e42a)
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913747/file/desktop/capa-ana-elisa.jpg?1796133593)
- **Inconsistências:** nenhuma

---

### 18. FUTEBOL FEMININO DE SANTA ROSA DO SUL DISPUTA ETAPA ESTADUAL DO CAMPEONATO CATARINENSE ESCOLAR

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 09:27` — data normalizada: 01/12/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/futebol-feminino-de-santa-rosa-do-sul-disputa-etapa-estadual-do-campeonato-catarinense-escolar.15490931
- **Situação no banco novo:** já existe (articles.id=5dd2e406-7a53-438e-8da6-05d956c17557)
- **Imagens identificadas:** 2 (capa: https://suitacdn.cloud-bricks.net/fotos/15913711/file/desktop/936503598_18129531344511436_2552330697146795437_n.jpg?1796128102)
- **Inconsistências:** nenhuma

---

### 19. MORRINHOS DO SUL TERÁ DECISÃO DO MUNICIPAL DE FUTEBOL NO PRÓXIMO SÁBADO (05)

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 08:24` — data normalizada: 01/12/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/morrinhos-do-sul-tera-decisao-do-municipal-de-futebol-no-proximo-sabado-05-.15490917
- **Situação no banco novo:** já existe (articles.id=cae16198-1188-4c10-beee-7818fe6b6c2f)
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15913696/file/desktop/WhatsApp%20Image%202026-11-30%20at%2023.29.45.jpeg?1796124287)
- **Inconsistências:** nenhuma

---

### 20. MORRINHOS DO SUL PROMOVE AÇÃO DE PREVENÇÃO À SAÚDE DO HOMEM

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 08:14` — data normalizada: 01/12/2026
- **Editoria legada / destino:** saude → saude
- **URL de origem:** https://www.informativoregional.net/saude/morrinhos-do-sul-promove-acao-de-prevencao-a-saude-do-homem.15490913
- **Situação no banco novo:** já existe (articles.id=4974cfec-7da9-4903-ab43-8fb70b6ea50f)
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913688/file/desktop/WhatsApp%20Image%202026-11-30%20at%2017.49.41%20%281%29.jpeg?1796123779)
- **Inconsistências:** nenhuma

---

### 21. PRAIA GRANDE CONQUISTA NOVA RETROESCAVADEIRA PARA REFORÇAR OS SERVIÇOS NO MUNICÍPIO

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 08:19` — data normalizada: 01/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/praia-grande-conquista-nova-retroescavadeira-para-reforcar-os-servicos-no-municipio.15490915
- **Situação no banco novo:** já existe (articles.id=6d062b08-70d8-470e-a231-b5961b203942)
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913689/file/desktop/WhatsApp%20Image%202026-11-30%20at%2017.48.25.jpeg?1796153519)
- **Inconsistências:** nenhuma

---

### 22. AUDIÊNCIA PÚBLICA VAI DISCUTIR A CRISE DA SAÚDE E O DESCASO DO ESTADO COM O HOSPITAL DE TORRES

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 09:49` — data normalizada: 01/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/audiencia-publica-vai-discutir-a-crise-da-saude-e-o-descaso-do-estado-com-o-hospital-de-torres.15490936
- **Situação no banco novo:** já existe (articles.id=ccc48f8c-33d4-4792-ae59-1a83b760bceb)
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913725/file/desktop/WhatsApp%20Image%202026-11-30%20at%2020.47.43%20%281%29.jpeg?1796129432)
- **Inconsistências:** nenhuma

---

### 23. COLEGIADO REGIONAL DE EDUCAÇÃO ALINHA PAUTAS E FORTALECE AÇÕES CONJUNTAS

- **Status:** já existe — idêntica ao site
- **Data original (listagem, com hora real):** `01/12/2026 11:31` — data normalizada: 01/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/colegiado-regional-de-educacao-alinha-pautas-e-fortalece-acoes-conjuntas.15490946
- **Situação no banco novo:** já existe (articles.id=9a0a102a-e83d-4ab4-831f-329119a4ab1e)
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15913752/file/desktop/WhatsApp%20Image%202026-12-01%20at%2011.25.50%20%281%29.jpeg?1796135771)
- **Inconsistências:** nenhuma

---

### 24. TORRES: 3º BATUKA REÚNE 50 BATERISTAS E GANHA DESTAQUE ESTADUAL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 14:38` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/torres-3o-batuka-reune-50-bateristas-e-ganha-destaque-estadual.15490954
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 8 (capa: https://suitacdn.cloud-bricks.net/fotos/15913777/file/desktop/927644284_1675432051285579_2704671124138474095_n.jpg?1796146767)
- **Inconsistências:** nenhuma

---

### 25. TORRES PARTICIPA DA ENTREGA DO SELO EMPRESA DESTAQUE 2026

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 15:55` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/torres-participa-da-entrega-do-selo-empresa-destaque-2026.15490967
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 4 (capa: https://suitacdn.cloud-bricks.net/fotos/15913794/file/desktop/932879232_1675481251280659_5748440154776624963_n%20%281%29.jpg?1796151417)
- **Inconsistências:** nenhuma

---

### 26. ESCOLAS DE MORRINHOS DO SUL PROMOVEM APRESENTAÇÕES DE TAEKWONDO, CAPOEIRA E DANÇAS TRADICIONALISTAS

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 17:09` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/escolas-de-morrinhos-do-sul-promovem-apresentacoes-de-taekwondo-capoeira-e-dancas-tradicionalistas.15490998
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 42 (capa: https://suitacdn.cloud-bricks.net/fotos/15913889/file/desktop/934052826_1503045445033147_6302259145455429153_n.jfif?1796156020)
- **Inconsistências:** nenhuma

---

### 27. PAPAI NOEL DOS CORREIOS TEM 1700 CARTINHAS À ESPERA DE ADOÇÃO EM SC

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 17:35` — data normalizada: 01/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/papai-noel-dos-correios-tem-1700-cartinhas-a-espera-de-adocao-em-sc.15491002
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913896/file/desktop/natal-correios.jpg?1796157515)
- **Inconsistências:** nenhuma

---

### 28. CAMPEONATO DE BOCHA DE SANTA ROSA DO SUL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 17:00` — data normalizada: 01/12/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/campeonato-de-bocha-de-santa-rosa-do-sul.15490996
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 9 (capa: https://suitacdn.cloud-bricks.net/fotos/15913838/file/desktop/940453723_18129585065511436_1468803328935747481_n.jpg?1796155360)
- **Inconsistências:** nenhuma

---

### 29. DEZEMBRO VERMELHO: SAÚDE SC REFORÇA PREVENÇÃO, DIAGNÓSTICO PRECOCE E TRATAMENTO DO HIV E DE OUTRAS ISTS

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 17:51` — data normalizada: 01/12/2026
- **Editoria legada / destino:** saude → saude
- **URL de origem:** https://www.informativoregional.net/saude/dezembro-vermelho-saude-sc-reforca-prevencao-diagnostico-precoce-e-tratamento-do-hiv-e-de-outras-ists.15491003
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913897/file/desktop/dez%20%20vermelho.jpg?1796158376)
- **Inconsistências:** nenhuma

---

### 30. O PROGRAMA PRO PATINHAS ESTÁ DE VOLTA COM MAIS UMA EDIÇÃO DO MUTIRÃO DE CASTRAÇÃO DE CÃES E GATOS EM MORRINHOS DO SUL.

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 14:18` — data normalizada: 01/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/o-programa-pro-patinhas-esta-de-volta-com-mais-uma-edicao-do-mutirao-de-castracao-de-caes-e-gatos-em-morrinhos-do-sul-.15490950
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15913765/file/desktop/WhatsApp%20Image%202026-12-01%20at%2014.15.37.jpeg?1796145538)
- **Inconsistências:** nenhuma

---

### 31. ESCOLAS DA REDE ESTADUAL GANHAM PRÊMIOS E DESTAQUE NA REGIÃO

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `01/12/2026 16:18` — data normalizada: 01/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/escolas-da-rede-estadual-ganham-premios-e-destaque-na-regiao.15490977
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15913805/file/desktop/WhatsApp%20Image%202026-12-01%20at%2015.58.58.jpeg?1796152940)
- **Inconsistências:** nenhuma

---

### 32. TORRES: MUTIRÃO GRATUITO DE CASTRAÇÃO ATENDE 60 GATOS NO PRIMEIRO DIA

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 09:26` — data normalizada: 02/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/torres-mutirao-gratuito-de-castracao-atende-60-gatos-no-primeiro-dia.15491040
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15914054/file/desktop/capa-mutirao-site.jpg?1796214436)
- **Inconsistências:** nenhuma

---

### 33. TORRES REFORÇA EQUIPES DE FISCALIZAÇÃO PARA A TEMPORADA DE VERÃO 2026/2027

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 09:31` — data normalizada: 02/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/torres-reforca-equipes-de-fiscalizacao-para-a-temporada-de-verao-2026-2027.15491044
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15914062/file/desktop/CAPA-FISCALIZACAO-SITE.jpg?1796214734)
- **Inconsistências:** nenhuma

---

### 34. NATAL DOS CANYONS ABRE PROGRAMAÇÃO EM PRAIA GRANDE E TERÁ NOVAS ATRAÇÕES AO LONGO DE DEZEMBRO

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 13:42` — data normalizada: 02/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/natal-dos-canyons-abre-programacao-em-praia-grande-e-tera-novas-atracoes-ao-longo-de-dezembro.15491066
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15914095/file/desktop/WhatsApp%20Image%202026-12-02%20at%2012.41.23.jpeg?1796229798)
- **Inconsistências:** nenhuma

---

### 35. REDE MUNICIPAL DE ENSINO DE MAMPITUBA REALIZA MOSTRA MUNICIPAL DE TRABALHOS ESCOLARES

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 15:02` — data normalizada: 02/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/rede-municipal-de-ensino-de-mampituba-realiza-mostra-municipal-de-trabalhos-escolares.15491084
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 4 (capa: https://suitacdn.cloud-bricks.net/fotos/15914119/file/desktop/WhatsApp%20Image%202026-12-02%20at%2014.55.49.jpeg?1796234570)
- **Inconsistências:** nenhuma

---

### 36. PRAIA GRANDE ENCERRA FORMAÇÃO CONTINUADA VOLTADA AOS PROFISSIONAIS DA EDUCAÇÃO ESPECIAL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 15:48` — data normalizada: 02/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/praia-grande-encerra-formacao-continuada-voltada-aos-profissionais-da-educacao-especial.15491096
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 10 (capa: https://suitacdn.cloud-bricks.net/fotos/15914148/file/desktop/934978986_1486548556754551_3716298774052235577_n.jfif?1796237430)
- **Inconsistências:** nenhuma

---

### 37. INDÚSTRIAS DE ARROZ DE SC DISCUTEM DESAFIOS ECONÔMICOS E IMPACTOS DA REFORMA TRIBUTÁRIA PARA 2027

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 17:38` — data normalizada: 02/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/industrias-de-arroz-de-sc-discutem-desafios-economicos-e-impactos-da-reforma-tributaria-para-2027.15491131
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914262/file/desktop/sindi%20arroz.jpg?1796243999)
- **Inconsistências:** nenhuma

---

### 38. PROERD FORMA 251 ALUNOS EM PASSO DE TORRES

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 14:59` — data normalizada: 02/12/2026
- **Editoria legada / destino:** policia → policia
- **URL de origem:** https://www.informativoregional.net/policia/proerd-forma-251-alunos-em-passo-de-torres.15491081
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15914114/file/desktop/download%20%282%29.jfif?1796234439)
- **Inconsistências:** nenhuma

---

### 39. NOVEMBRO AZUL: SECRETARIA MUNICIPAL DE SAÚDE DE SÃO JOÃO DO SUL REALIZA CAMPANHA COM DIVERSOS SERVIÇOS VOLTADOS À SAÚDE DO HOMEM

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 14:49` — data normalizada: 02/12/2026
- **Editoria legada / destino:** saude → saude
- **URL de origem:** https://www.informativoregional.net/saude/novembro-azul-secretaria-municipal-de-saude-de-sao-joao-do-sul-realiza-campanha-com-diversos-servicos-voltados-a-saude-do-homem.15491075
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 6 (capa: https://suitacdn.cloud-bricks.net/fotos/15914104/file/desktop/WhatsApp%20Image%202026-12-02%20at%2014.48.56%20%281%29.jpeg?1796233888)
- **Inconsistências:** nenhuma

---

### 40. NATAL ILUMINADO ACONTECE NOS DIAS 4, 5 E 6 DE DEZEMBRO EM PASSO DE TORRES

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `02/12/2026 08:32` — data normalizada: 02/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/natal-iluminado-acontece-nos-dias-4-5-e-6-de-dezembro-em-passo-de-torres.15491028
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 6 (capa: https://suitacdn.cloud-bricks.net/fotos/15914042/file/desktop/928790825_18139334423507155_6952186144959372067_n%20%281%29.jpg?1796211239)
- **Inconsistências:** nenhuma

---

### 41. NATAL PREMIADO 2026 VAI SORTEAR MOTO ELÉTRICA, VALES-COMPRAS E FIM DE SEMANA NAS TERMAS DA GUARDA, EM TORRES

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 17:24` — data normalizada: 03/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/natal-premiado-2026-vai-sortear-moto-eletrica-vales-compras-e-fim-de-semana-nas-termas-da-guarda-em-torres.15491261
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914589/file/desktop/WhatsApp-Image-2026-12-03-at-15.49.43.jpeg?1796329527)
- **Inconsistências:** nenhuma

---

### 42. DIRETORIA DE FISCALIZAÇÃO DE TORRES RECEBE DOAÇÃO DE 10 RÁDIOS COMUNICADORES

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 17:26` — data normalizada: 03/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/diretoria-de-fiscalizacao-de-torres-recebe-doacao-de-10-radios-comunicadores.15491262
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15914592/file/desktop/capa-radio-1.jpg?1796329617)
- **Inconsistências:** nenhuma

---

### 43. INTEGRATUR AMESC UNE OS 15 MUNICÍPIOS EM TORNO DO FORTALECIMENTO DO TURISMO

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 17:33` — data normalizada: 03/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/integratur-amesc-une-os-15-municipios-em-torno-do-fortalecimento-do-turismo.15491263
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 5 (capa: https://suitacdn.cloud-bricks.net/fotos/15914596/file/desktop/d5b5a014-5513-43a3-abe9-251f43b3ab3d.jfif?1796330033)
- **Inconsistências:** nenhuma

---

### 44. CEPRAG E CELESC FIRMAM PARCERIA TÉCNICA PARA FORTALECER O DESENVOLVIMENTO REGIONAL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 17:17` — data normalizada: 03/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/ceprag-e-celesc-firmam-parceria-tecnica-para-fortalecer-o-desenvolvimento-regional.15491260
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 8 (capa: https://suitacdn.cloud-bricks.net/fotos/15914582/file/desktop/941172609_18121490312102221_9085302181382031977_n.jpg?1796329212)
- **Inconsistências:** nenhuma

---

### 45. SÃO JOÃO DO SUL: GRANDE FINAL DA TAÇA CIDADE DE VÔLEI ACONTECE NESTE SÁBADO (05)

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:09` — data normalizada: 03/12/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/sao-joao-do-sul-grande-final-da-taca-cidade-de-volei-acontece-neste-sabado-05-.15491232
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914546/file/desktop/Final%20%281%29.png?1796325043)
- **Inconsistências:** nenhuma

---

### 46. DECISÃO DO CAMPEONATO MUNICIPAL DE FUTEBOL DE MORRINHOS DO SUL ACONTECE NESTE SÁBADO (05)

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:20` — data normalizada: 03/12/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/decisao-do-campeonato-municipal-de-futebol-de-morrinhos-do-sul-acontece-neste-sabado-05-.15491242
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914562/file/desktop/Decis%C3%A3o%20%28Copy%29.png?1796325690)
- **Inconsistências:** nenhuma

---

### 47. ESTRELA DO SUL E SÃO MANUEL DISPUTAM A FINAL DA TAÇA JOÃO SELAU PADILHA NO TITULAR, EM MAMPITUBA

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:23` — data normalizada: 03/12/2026
- **Editoria legada / destino:** esportes → esporte
- **URL de origem:** https://www.informativoregional.net/esportes/estrela-do-sul-e-sao-manuel-disputam-a-final-da-taca-joao-selau-padilha-no-titular-em-mampituba.15491245
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914565/file/desktop/Futebol%200%20%28Copy%29.png?1796325863)
- **Inconsistências:** nenhuma

---

### 48. VEREADORES DE PASSO DE TORRES COBRAM OBRAS E MELHORIAS PARA O VERÃO

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:02` — data normalizada: 03/12/2026
- **Editoria legada / destino:** politica → politica
- **URL de origem:** https://www.informativoregional.net/politica/vereadores-de-passo-de-torres-cobram-obras-e-melhorias-para-o-verao.15491224
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914540/file/desktop/download%20%283%29.jfif?1796324743)
- **Inconsistências:** nenhuma

---

### 49. KÁTHIA BOEIRA DAMIANI PRESIDE  A SESSÃO ORDINÁRIA DA CÂMARA DE VEREADORES DE PRAIA GRANDE

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 15:36` — data normalizada: 03/12/2026
- **Editoria legada / destino:** politica → politica
- **URL de origem:** https://www.informativoregional.net/politica/kathia-boeira-damiani-preside-a-sessao-ordinaria-da-camara-de-vereadores-de-praia-grande.15491217
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914536/file/desktop/Camara%20PK.JPG?1796324335)
- **Inconsistências:** nenhuma

---

### 50. PEDAGOGA CLEONICE APARECIDA ABEGG ASSUME A DIREÇÃO DA EEB PROFESSORA MARIA SOLANGE LOPES DE BORBA EM SÃO JOÃO DO SUL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:07` — data normalizada: 03/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/pedagoga-cleonice-aparecida-abegg-assume-a-direcao-da-eeb-professora-maria-solange-lopes-de-borba-em-sao-joao-do-sul.15491228
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914543/file/desktop/cleonice.jpeg?1796324941)
- **Inconsistências:** nenhuma

---

### 51. PREFEITURA DE SÃO JOÃO DO SUL ABRE INSCRIÇÕES PARA AS SOBERANAS  DA XIV FESTA DO COLONO

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:11` — data normalizada: 03/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/prefeitura-de-sao-joao-do-sul-abre-inscricoes-para-as-soberanas-da-xiv-festa-do-colono.15491233
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914548/file/desktop/Ra%C3%ADnha.jpeg?1796325112)
- **Inconsistências:** nenhuma

---

### 52. GRUPO ALEGRIA DA TERCEIRA IDADE PROMOVE ENCONTRO REGIONAL EM SÃO JOÃO DO SUL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:12` — data normalizada: 03/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/grupo-alegria-da-terceira-idade-promove-encontro-regional-em-sao-joao-do-sul.15491236
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914551/file/desktop/Baile.jpg?1796325208)
- **Inconsistências:** nenhuma

---

### 53. JANTAR DANÇANTE PARA CASAIS É SUCESSO EM VILA SANTA CATARINA, EM SÃO JOÃO DO SUL

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 16:13` — data normalizada: 03/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/jantar-dancante-para-casais-e-sucesso-em-vila-santa-catarina-em-sao-joao-do-sul.15491237
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 6 (capa: https://suitacdn.cloud-bricks.net/fotos/15914560/file/desktop/jantar%20catarina%206%20%28Copy%29.jpg?1796325530)
- **Inconsistências:** nenhuma

---

### 54. RESORT DOS CANYONS OFERECE DIVERSÃO E ESTRUTURA PARA TODA A FAMÍLIA

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `03/12/2026 15:59` — data normalizada: 03/12/2026
- **Editoria legada / destino:** sociais → sociais
- **URL de origem:** https://www.informativoregional.net/sociais/resort-dos-canyons-oferece-diversao-e-estrutura-para-toda-a-familia.15491222
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 1 (capa: https://suitacdn.cloud-bricks.net/fotos/15914537/file/desktop/resort.png?1796324424)
- **Inconsistências:** nenhuma

---

### 55. PREFEITURA DE TORRES ENTREGA NOVA CAMINHONETE 4X4 PARA A COORDENADORIA DE TRÂNSITO

- **Status:** elegível para importar
- **Data original (listagem, com hora real):** `04/12/2026 08:44` — data normalizada: 04/12/2026
- **Editoria legada / destino:** geral → geral
- **URL de origem:** https://www.informativoregional.net/geral/prefeitura-de-torres-entrega-nova-caminhonete-4x4-para-a-coordenadoria-de-transito.15491286
- **Situação no banco novo:** não encontrada — candidata a nova matéria
- **Imagens identificadas:** 3 (capa: https://suitacdn.cloud-bricks.net/fotos/15914663/file/desktop/caminhonete02.jpg?1796384739)
- **Inconsistências:** nenhuma

