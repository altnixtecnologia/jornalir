import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GALLERY_THUMBNAIL_BATCH, nextThumbnailCount } from "../src/components/site/ArticleGallery";

/** Módulo 2 — imagens, galerias e publicidades (04/12/2026). */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("galeria: lotes de miniaturas; o botão acrescenta lotes até o total, nunca além", () => {
  assert.equal(GALLERY_THUMBNAIL_BATCH, 12);
  assert.equal(nextThumbnailCount(12, 119), 36);
  assert.equal(nextThumbnailCount(108, 119), 119);
  assert.equal(nextThumbnailCount(119, 119), 119);
  let shown = GALLERY_THUMBNAIL_BATCH;
  let clicks = 0;
  while (shown < 119) { shown = nextThumbnailCount(shown, 119); clicks += 1; }
  assert.equal(shown, 119);
  assert.equal(clicks, 5); // 120 fotos (capa + 119): 12 + 5 cliques
});

test("galeria: nenhuma foto some — a ampliação navega pela lista completa e o botão mostra quantas faltam", () => {
  const src = read("../src/components/site/ArticleGallery.tsx");
  assert.match(src, /const allThumbnails = images\.slice\(thumbnailStart\)/);
  assert.match(src, /Mostrar mais fotos \(\{hiddenThumbnails\}/);
  assert.match(src, /images\[\(openIndex \+ 1\) % images\.length\]/, "ampliação continua usando todas as imagens");
  assert.match(src, /loading="lazy"/);
});

test("capa da matéria tem prioridade de carregamento", () => {
  const src = read("../src/components/site/ArticleMediaViewer.tsx");
  assert.match(src, /src=\{cover\.url\}[\s\S]{0,80}fetchPriority="high"/);
});

test("publicidade: relógio pausa com a aba oculta e retoma recalculando pelo horário", () => {
  const src = read("../src/components/site/GlobalAdRotation.tsx");
  assert.match(src, /document\.addEventListener\("visibilitychange", onVisibility\)/);
  assert.match(src, /document\.removeEventListener\("visibilitychange", onVisibility\)/);
  assert.match(src, /if \(timer !== null \|\| document\.hidden\) return;/);
  assert.match(src, /conveyorSnapshot\(Date\.now\(\), pool\.length\)/, "posição continua derivada do relógio (distribuição igual)");
});
