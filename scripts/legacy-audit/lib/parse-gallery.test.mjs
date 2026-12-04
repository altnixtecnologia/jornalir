import test from "node:test";
import assert from "node:assert/strict";
import { parseArticlePage } from "./parse.mjs";
import { collectImageRefs } from "./pipeline.mjs";

const CDN = "https://suitacdn.cloud-bricks.net/fotos";

function page(galleryCount) {
  const items = Array.from({ length: galleryCount }, (_, i) => `
    <div class="carousel-item"><img src="${CDN}/g${i + 1}.jpg">
      <p class="p-galery-descricao">Legenda ${i + 1}</p><p class="p-galery-credit">Foto: Autor ${i + 1}</p></div>`).join("");
  return `<html><body>
    <div class="entry-header"><h2 class="post-title">TÍTULO</h2><a class="post-cat">Assessoria</a><ul class="post-meta-info"><li>04/12/2026 08:44</li></ul></div>
    <div class="single-big-img"><img class="img-principal-artigo" src="${CDN}/capa.jpg"></div>
    <ul class="legenda-imagem"><li>Legenda da capa</li></ul>
    <div class="entry-content"><p>Corpo.</p></div>
    <div id="carouselExampleControls">${items}</div>
    <div class="carousel-item"><img src="https://publicidade.example/banner.jpg"></div>
  </body></html>`;
}

test("galeria com mais de 20 fotos é mantida inteira, na ordem, com legenda e crédito", () => {
  const d = parseArticlePage(page(42), "https://www.informativoregional.net/geral/x.1");
  assert.equal(d.galleryImageCount, 42);
  assert.equal(d.galleryImages.length, 42);
  const refs = collectImageRefs(d);
  assert.equal(refs.length, 43); // capa + 42
  assert.equal(refs[0].role, "cover");
  assert.equal(refs[0].caption, "Legenda da capa");
  assert.deepEqual(refs.slice(1).map((r) => r.src), Array.from({ length: 42 }, (_, i) => `${CDN}/g${i + 1}.jpg`));
  assert.equal(refs[42].caption, "Legenda 42");
  assert.equal(refs[42].credit, "Foto: Autor 42");
  assert.ok(!refs.some((r) => r.src.includes("publicidade")), "carrossel de publicidade fora do #carouselExampleControls é ignorado");
});
