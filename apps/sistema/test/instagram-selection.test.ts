import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyInstagramSelection, defaultInstagramSelection, INSTAGRAM_MAX_PHOTOS, orderInstagramPhotos, planInstagramSlides, type InstagramPhoto,
} from "../src/lib/social/instagramSlides";

/** Seleção de fotografias do modal do Instagram (03/12/2026): regras puras, validação e estrutura da tela/servidor. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const photos = (n: number): InstagramPhoto[] => orderInstagramPhotos(Array.from({ length: n }, (_, i) => ({
  mediaId: "m" + (i + 1), role: i === 0 ? "cover" : "gallery", sortOrder: i, url: `https://cdn.test/${i + 1}.webp`,
})));

test("capa marcada pela ordenação; limite de 40; seleção inicial = as 40 primeiras", () => {
  const all = photos(55);
  assert.equal(all[0].cover, true);
  assert.equal(all.filter((p) => p.cover).length, 1);
  assert.equal(INSTAGRAM_MAX_PHOTOS, 40);
  assert.deepEqual(defaultInstagramSelection(all), all.slice(0, 40).map((p) => p.mediaId));
  assert.deepEqual(defaultInstagramSelection(photos(12)).length, 12, "abaixo do limite: todas");
});

test("quadros pela seleção: ≤ 20 individuais; 21–39 mínimo de duplas com capa individual; 40 = 20 duplas com capa em cima", () => {
  const shape = (n: number) => { const p = planInstagramSlides(photos(n)); return [p.singles, p.doubles, p.slides.length]; };
  assert.deepEqual(shape(20), [20, 0, 20]);
  assert.deepEqual(shape(21), [19, 1, 20]);
  assert.deepEqual(shape(39), [1, 19, 20]);
  assert.deepEqual(planInstagramSlides(photos(39)).slides[0].photos.map((p) => p.mediaId), ["m1"], "capa individual até 39");
  const p40 = planInstagramSlides(photos(40));
  assert.deepEqual([p40.singles, p40.doubles, p40.slides.length, p40.excess.length], [0, 20, 20, 0]);
  assert.deepEqual(p40.slides[0].photos.map((p) => p.mediaId), ["m1", "m2"], "capa na parte superior da primeira colagem");
});

test("validação da seleção: capa obrigatória, máximo 40, sem repetição, só fotos da matéria, ordem da matéria", () => {
  const all = photos(45);
  const err = (sel: unknown) => { const r = applyInstagramSelection(all, sel); return "error" in r ? r.error : "ok"; };
  assert.match(err(["m2", "m3"]), /capa do portal/);
  assert.match(err(all.slice(0, 41).map((p) => p.mediaId)), /no máximo 40/);
  assert.match(err(["m1", "m2", "m2"]), /repetidos/);
  assert.match(err(["m1", "de-outra-materia"]), /não pertence mais/);
  assert.match(err([]), /ao menos uma/);
  assert.match(err("m1"), /inválida/);
  const r = applyInstagramSelection(all, ["m45", "m3", "m1"]);
  assert.ok("photos" in r);
  if ("photos" in r) assert.deepEqual(r.photos.map((p) => p.mediaId), ["m1", "m3", "m45"], "ordem da matéria, não do clique");
  // Matéria sem capa (só galeria): nenhuma foto é obrigatória.
  const noCover = orderInstagramPhotos([{ mediaId: "g1", role: "gallery", url: "https://cdn.test/g1.jpg" }, { mediaId: "g2", role: "gallery", url: "https://cdn.test/g2.jpg" }]);
  assert.ok("photos" in applyInstagramSelection(noCover, ["g2"]));
});

test("servidor valida e grava a seleção no pedido; worker usa a seleção gravada; tela trava a capa e o limite", () => {
  const action = read("../src/app/sistema/editorial/materias/instagramActions.ts");
  assert.match(action, /const selectedMediaIds = input\.selectedMediaIds \?\? defaultInstagramSelection\(photos\);/);
  assert.match(action, /const selection = applyInstagramSelection\(photos, selectedMediaIds\);\n\s+if \("error" in selection\) return \{ ok: false, error: selection\.error \};/);
  assert.match(action, /selectedMediaIds: selection\.photos\.map\(\(photo\) => photo\.mediaId\)/);
  assert.doesNotMatch(action, /excessConfirmed/);
  const worker = read("../src/lib/social/instagramWorker.ts");
  assert.match(worker, /applyInstagramSelection\(article\.photos, row\.preview\.selectedMediaIds\)/);
  const panel = read("../src/features/editorial/InstagramSharePanel.tsx");
  assert.match(panel, /disabled=\{locked \|\| unavailable \|\| blocked \|\| pending\}/, "capa travada e limite de 40");
  assert.match(panel, /if \(photo\.cover\) return;/);
  assert.match(panel, /const plan = useMemo\(\(\) => planInstagramSlides\(chosen\), \[chosen\]\);/, "prévia e quadros seguem a seleção");
  assert.match(panel, /selectedMediaIds: chosen\.map\(\(photo\) => photo\.mediaId\)/);
  // Seleção gravada no preview do pedido: a nova tentativa (retry) não toca em preview.
  const mig = read("../../../supabase/migrations/20261205100000_instagram_durable_steps_photo_count.sql");
  const retry = mig.slice(mig.indexOf("create or replace function public.retry_instagram_publication"), mig.indexOf("-- 6) Acionador"));
  assert.doesNotMatch(retry, /preview/);
});
