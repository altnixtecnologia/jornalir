# Portal: Módulo 2, imagens, galerias e publicidades (04/12/2026)

**Situação:** local, sem commit. Está na branch `feat/portal-cache-inteligente-20261203`, sobre `66145a0a`, porque altera
os mesmos componentes do portal do Módulo 1. A correção do importador está na branch `feat/sync-materias-20261204`, que
é o módulo dele. Não houve push, deploy, migration nem escrita em produção; as medições só fizeram leituras.

## 1. Como as imagens chegam ao leitor (verificado)

| Ponto | Situação | Conclusão |
| --- | --- | --- |
| Origem | `<img>` direto do R2 (`pub-….r2.dev`); o portal não usa `next/image` | Sem processamento na Vercel: **já eficiente** |
| Conversão e tamanho | WebP gerado uma vez, no upload (sistema ou importador); nada é refeito na exibição | **Já eficiente**: nenhuma conversão repetida |
| Ampliação | Pré-carrega só a foto anterior e a próxima | **Já eficiente** |
| Miniaturas | São as próprias fotos em tamanho cheio (não existem arquivos de miniatura) | Desperdício (item 2) |
| `Cache-Control` das imagens | Sistema: `immutable` (nome único). **Importador do legado: nenhum** | Desperdício (item 3) |
| Endereço `r2.dev` | É o endereço de desenvolvimento da Cloudflare: tem limite de taxa e não passa pelo cache da CDN | Risco (item 6) |
| Capa | Sem prioridade de carregamento | Ajustado (`fetchPriority="high"`) |

## 2. Galeria: medição real

Matéria de referência: "FORMATURA DO PROERD…", com 120 fotos (capa + 119). Script:
`apps/site/test/cache/measure-images.mjs`. A medição usou o Edge sem cabeça, celular 390×844 (DPR 3) e desktop 1366×900,
e contou as imagens vindas da rede em cada etapa.

**Antes:** produção atual (`jornalir.vercel.app`).

| Etapa | Celular | Desktop |
| --- | --- | --- |
| Abrir a matéria | 25 imagens, 3,0 MB | 36, 4,0 MB |
| Ler até o fim | **108 imagens, 12,6 MB** | **101, 11,9 MB** |
| Rolar a galeria | 2, 0,1 MB | 0 |
| Ampliar e avançar 3 fotos | 0 | 1, 0,07 MB |
| Segunda visita (consultas ao R2) | **127** | **131** |

**Causa:** com `loading="lazy"`, as 119 miniaturas em tamanho cheio são baixadas assim que a grade se aproxima da tela.
Não é preciso abrir a galeria para isso acontecer.

**Correção:** as miniaturas passam a ser mostradas em lotes de 12. O botão "Mostrar mais fotos (N restantes)"
acrescenta 24 por vez. Nenhuma foto foi escondida, reduzida ou cortada: a ampliação continua percorrendo as 120 e a
qualidade é a mesma.

**Depois:** build local deste branch com as views públicas reais (só leitura).

| Etapa | Celular | Desktop |
| --- | --- | --- |
| Abrir a matéria | 21 imagens, 2,5 MB | 30, 3,2 MB |
| Ler até o fim | **6 imagens, 0,6 MB** | **0** |
| Rolar a galeria | 0 | 0 |
| Ampliar e avançar 3 fotos | 1, 0,1 MB | 2, 0,2 MB |
| Segunda visita (consultas ao R2) | **19** | **24** |

**Ressalva:** o "antes" foi medido em produção (código anterior ao Módulo 1) e o "depois" num build local. A página, as
fotos e o navegador são os mesmos, mas a origem do HTML difere. As imagens vêm do mesmo R2 nos dois casos.

## 3. `Cache-Control` das imagens do legado

- **Constatação real:** as fotos importadas do site antigo, isto é, o acervo histórico e as 309 de 04/12, são servidas
  sem `Cache-Control`. O navegador então faz uma consulta condicional ao R2 a cada visita, o que explica as 127 consultas
  da tabela acima.
- **Correção para as próximas importações** (`scripts/legacy-audit/lib/importer.mjs`, branch do importador):
  - `CacheControl: public, max-age=31536000, immutable`, igual ao upload do sistema;
  - nome de arquivo sempre único por imagem de origem. Antes, só o modo "só acrescentar" fazia isso; a correção de capa
    reutilizava `legacy/<slug>/0.<ext>` e sobrescrevia um objeto ainda referenciado.
- **Acervo existente:** não foi reprocessado. A forma sem reprocessamento é configurar o cabeçalho na borda da Cloudflare
  (item 6).

## 4. Publicidades

| Ponto | Situação |
| --- | --- |
| Consultas ao banco | Uma leitura da view pública por renderização, com tag `ads` e expiração de 300 s (Módulo 1); nenhuma consulta por rotação |
| Rotação | Já é **100% no navegador** e calculada pelo relógio (`sponsorConveyor.ts`): todos os leitores veem a mesma esteira e recarregar não reinicia a fila |
| Downloads repetidos | Artes em `site-ads/<uuid>/…` com `immutable`: cada arte é baixada uma vez e reaproveitada nas voltas da esteira |
| Estatísticas | O portal não envia registros de exibição (não existe essa coleta); nada a preservar no cliente |
| Aba oculta | **Desperdício:** o relógio de 250 ms continuava rodando e trocava artes (baixando as ainda não vistas) sem ninguém ver |

**Correção:** `GlobalAdRotation.tsx` para o relógio quando a aba fica oculta e o retoma ao voltar, recalculando a posição
pelo horário. A distribuição entre patrocinadores para quem está vendo não muda: os testes da esteira
(`sponsor-conveyor`) seguem 20/20.

**Componentes antigos:** `PaidAdsColumn`, `MobileAdPairRotation` e `AdsSlotsManager` só aparecem em páginas `.legacy`
e não foram tocados.

## 5. Testes executados (somente os afetados)

- `apps/site/test/public-images-ads-module2.test.ts` (novo) com `public-cache-module1.test.ts`: 17/17.
- `sponsor-conveyor` e `sponsor-fit-mode`: 20/20.
- `tsc --noEmit` do portal: sem erros.
- `next build` local: OK.
- Importador (`scripts/legacy-audit`): 43/43.

## 6. Riscos e pendências

1. **`r2.dev` em produção:** a Cloudflare recomenda esse endereço só para desenvolvimento, por causa do limite de taxa
   e da falta de cache de CDN. Solução sem custo: um domínio próprio ligado ao bucket (por exemplo,
   `midia.<domínio>`) com regra de cache na Cloudflare. Isso também resolve o `Cache-Control` do acervo histórico sem
   reprocessar nada. Exige decisão do proprietário, DNS na Cloudflare e, depois, a troca de `R2_PUBLIC_BASE_URL` e das
   URLs gravadas (planejamento próprio).
2. **Arquivos de miniatura:** gerar uma versão pequena no navegador, no momento do upload, só para mídias novas. Reduziria
   também o custo de abrir a matéria. Exige uma coluna nova (migration), por isso não foi feito agora.
3. **Abrir a matéria** ainda baixa cerca de 2,5 MB no celular: capa, 12 miniaturas em tamanho cheio, artes e "Leia
   também". O item 2 é o próximo passo natural.

## 7. Mapa dos próximos módulos (verificado no código; nada alterado)

| Ponto | Situação | Oportunidade |
| --- | --- | --- |
| Upload de imagem no sistema | O navegador recorta e gera JPEG 0,9 (`PreUploadImageCrop`); o servidor (Vercel, `sharp`) converte de novo para WebP, sem limite de resolução | Converter e limitar o tamanho no navegador (Canvas/OffscreenCanvas, com o servidor validando e convertendo quando o navegador não gera WebP, caso do Safari). Elimina uma compressão dupla e CPU da Vercel. **Maior oportunidade medível do sistema** |
| Colagens do Instagram | Geradas no servidor (`instagramRender.server.ts`, `sharp`) em etapas duráveis | Avaliar a montagem no navegador do editor; não mexer enquanto o módulo do Instagram estiver aberto |
| PDFs (Jornal Online) | Leitura no navegador com PDF.js (`FlipbookReader`, `MobilePdfReader`); capas com `immutable` | Já eficiente |
| CloudConvert | Não é usado no Jornal IR. No Altnix Informativo converte vídeo sob demanda, 1 job por pedido | Nada a fazer |
| Publicação programada | `pg_cron` com SQL puro, sem Vercel | Já eficiente |
| WhatsApp automático (A) | API oficial existente | Preservado; não tocado |
| WhatsApp de atendimento (B) | Decisão em `docs/ACORDOS-E-FONTE-DA-VERDADE.md`: abre `web.whatsapp.com`, sem automação. Já existe o painel de casos (`apps/sistema/src/app/sistema/whatsapp`, `WhatsappCaseBoard`). A migration `20261120340000_whatsapp_attendance_module.sql` **não está aplicada**. WaSeller consta só como avaliação | Só identificado; nenhuma implementação nem infraestrutura nesta etapa |
