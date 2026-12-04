# Conversão das fotos no navegador (módulo 3 da otimização) — 04/12/2026

Branch `feat/imagens-navegador-20261204` (base `a69bfe93`). **Somente local**: sem commit, deploy ou alteração no R2.
O acervo já publicado **não** é reprocessado: só os arquivos escolhidos a partir desta versão passam pelo novo preparo.

## 1. Problema

O processamento era feito duas vezes. O navegador gerava JPEG 0,9 (recorte) ou PNG (editor) e mandava o original quando
o usuário escolhia "Usar original". O servidor (Vercel + sharp) convertia tudo de novo para WebP, na resolução cheia
(fotos de celular com 4000×3000 ou mais), gastando CPU e tempo da função a cada foto.

Ao medir, apareceu também um defeito antigo. Na conversão do servidor a orientação EXIF se perdia: uma foto de celular
tirada "em pé" e enviada como original ficava deitada.

## 2. Solução

`apps/sistema/src/lib/editorial/browserImagePrepare.ts`:

- `prepareImageForUpload(file)` funciona assim:
  - decodifica com `createImageBitmap(..., { imageOrientation: "from-image" })`, o que aplica o EXIF;
  - limita o lado maior a **2560 px** sem ampliar, preservando a proporção;
  - gera **WebP com qualidade 0,80**, equivalente à qualidade 78 do servidor;
  - usa `OffscreenCanvas` quando o navegador oferece.
- Transparência: o WebP do canvas mantém o canal alfa.
- Memória: uma foto por vez, porque o envio já é sequencial. O bitmap é fechado e o canvas zerado logo após o uso.
  Acima de 60 MP o navegador não processa a foto.
- Plano B, **nunca lança erro**: nos casos abaixo vai o original e o servidor faz o que fazia antes.
  - GIF, que pode ser animado;
  - tipo desconhecido;
  - navegador sem WebP no canvas (Safari antigo devolve PNG);
  - falha de decodificação;
  - foto sem redução e com ganho menor que 5%.
- `canvasToUploadFile` é a saída única dos recortes:
  - WebP com qualidade 0,86, porque é uma só compressão;
  - sem suporte a WebP, PNG para origens com possível transparência e JPEG 0,9 nas demais.

Pontos ligados:

- [ArticleMediaPicker.tsx](../apps/sistema/src/features/editorial/ArticleMediaPicker.tsx): envio, substituição e recorte
  salvo.
- [PreUploadImageCrop.tsx](../apps/sistema/src/features/editorial/PreUploadImageCrop.tsx) e
  [DesktopArticleImageCrop.tsx](../apps/sistema/src/features/editorial/DesktopArticleImageCrop.tsx): o limite passou de
  3500 para 2560 e a saída de JPEG para WebP.
- [ArticleImageEditorModal.tsx](../apps/sistema/src/features/editorial/ArticleImageEditorModal.tsx): o PNG continua como
  intermediário sem perdas e o envio sai em WebP limitado.

Servidor ([mediaStorage.r2.ts](../apps/sistema/src/providers/r2/mediaStorage.r2.ts)):

- validações mantidas: limite de 8 MB, lista de tipos e assinatura binária (`detectActualFormat`);
- WebP recebido continua **sem recompressão**;
- no plano B, `autoOrient()` corrige o defeito da orientação, e a conferência de dimensões usa as medidas já orientadas.

Fora deste módulo, porque usam outros fluxos: publicidade lateral (já convertia no navegador), aniversariantes, edições
em PDF e assinatura.

## 3. Medições

Medição **real**, no Chrome local (headless, código empacotado com esbuild), com uma **imagem sintética** de 4000×3000
JPEG, EXIF orientação 6, 2,44 MB:

| Caminho | Bytes enviados/gravados | Dimensões | Orientação | Tempo |
|---|---|---|---|---|
| Antes: original enviado e servidor `sharp` WebP q78 | 2,44 MB enviados, 840 KB gravados | 4000×3000 | **perdida (deitada)** | 981 ms de CPU no servidor |
| Agora: navegador WebP 0,80 | **421 KB** enviados e gravados | 1920×2560 | correta | 610 ms no navegador, 0 de conversão no servidor |

PNG 1200×800 com metade transparente: de 22 KB para 2,5 KB em WebP, com alfa preservado (pixel transparente 0 e opaco
255).

Lote de **12 fotos** enviadas em sequência, como o editor faz, também medido no Chrome:

- 28,0 MB → **4,8 MB**;
- 8,7 s no total, cerca de 0,7 s por foto num PC (no celular será mais lento: estimativa);
- heap JS estável em 10 MB ao fim, sem acúmulo de memória.

Qualidade: o WebP 0,80 corresponde à qualidade 78 usada pelo servidor. Nos **recortes** há uma compressão a menos:
antes era JPEG 0,9 seguido de WebP 78 no servidor; agora é um único WebP 0,86.

**Estimativa, não medida:** em fotos reais de celular (3 a 6 MB) a redução de upload e de armazenamento deve ficar na
mesma ordem, de 5 a 10 vezes menos bytes enviados. Ainda falta medir com fotos reais no celular do Silas/Elizeu (Android)
e num iPhone. Esse teste manual está pendente e exige autorização para envio real, porque grava no R2.

## 3.1 Matérias capturadas dos PDFs

As imagens **não** são extraídas do PDF: `countPageImages` só conta. As fotos das matérias capturadas entram pelo mesmo
editor e, portanto, já passam por esta conversão. Não há compressão sucessiva nem reprocessamento, e o PDF original
fica intacto. Detalhes em `docs/JORNAL-ONLINE-PDF-OTIMIZACAO-20261204.md`, na branch `feat/jornal-online-pdf-20261204`.

## 3.2 Compatibilidade com o futuro domínio de mídias (sem alterar nada hoje)

- `lib/editorial/r2PublicBases.ts`:
  - `R2_PUBLIC_BASE_URL` continua sendo o endereço gravado;
  - `R2_PUBLIC_BASE_URL_ALIASES` é opcional, com valores separados por vírgula, e lista outros endereços do mesmo bucket.
    Quando `midias.informativoregional.net` entrar, o `r2.dev` vai para essa lista e os links históricos continuam
    aceitos.
- `media-proxy` passou a comparar a **origem exata**. Corrige um defeito antigo: `startsWith` aceitava
  `https://pub-….r2.dev.outro-dominio.com/...`, e a rota não exige login (o middleware cobre só `/sistema`, `/agenda`,
  `/tv` e `/login`), ou seja, funcionava como proxy aberto para domínios parecidos.
- Recomendação, **não implementada**: exigir sessão da equipe nessa rota. É mudança de permissão e precisa de decisão.

## 4. Testes

- `apps/sistema/test/browser-image-prepare.test.ts` cobre:
  - limite e proporção;
  - tipos mantidos;
  - critério de ganho;
  - plano B sem APIs do navegador;
  - orientação e liberação de memória;
  - ligação nos 4 componentes;
  - validações e `autoOrient` do servidor.
- `apps/sistema/test/r2-public-bases.test.ts`: endereços, apelidos e hosts parecidos recusados.
- Resultado: 29/29, incluindo `media-pointer-sort` e `signature-image`.
- `tsc`: **0 erros** com as dependências do sistema (Next 15.5.29).

## 5. Publicação (exige autorização)

Sem migration. Basta o deploy do sistema. Rollback: reverter o commit, já que o servidor aceita os dois formatos.
