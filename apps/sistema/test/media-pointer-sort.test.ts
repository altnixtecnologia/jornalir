import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isNoopSort, isSortBlockedTarget, sortAutoScrollDelta, sortPlacement, sortStartElement, MEDIA_SORT_INTERACTIVE_SELECTOR,
} from "../src/features/editorial/mediaPointerSort";
import { reorderArticleMedia } from "../src/features/editorial/articleMediaState";

/** Alvo simulado: `closest` responde pelos seletores presentes na lista. */
const target = (matches: string[]) => ({
  closest: (selector: string) => (selector === ".article-media-drag-handle" ? null : matches.some((m) => selector.includes(m)) ? {} : null),
});

test("imagem e áreas livres do card iniciam o arraste", () => {
  assert.equal(isSortBlockedTarget(target([])), false);
  assert.equal(isSortBlockedTarget(null), false);
});

test("botões, campos e demais controles ficam fora da área de arraste", () => {
  for (const tag of ["button", "input", "textarea", "select", "a", "label", "summary", "[role=\"button\"]"]) {
    assert.ok(MEDIA_SORT_INTERACTIVE_SELECTOR.includes(tag), tag);
    assert.equal(isSortBlockedTarget(target([tag])), true, tag);
  }
});

test("a alça ⋮⋮ continua arrastando", () => {
  assert.equal(isSortBlockedTarget({ closest: () => ({}) }), false);
});

test("toque: vale o elemento sob o centro do dedo, não o botão ajustado pelo navegador", () => {
  const button = { closest: (s: string) => (s.includes("button") ? {} : null) };
  const image = { closest: () => null };
  assert.equal(sortStartElement(true, button, image), image);
  assert.equal(isSortBlockedTarget(sortStartElement(true, button, image)), false);
  assert.equal(sortStartElement(false, button, image), button); // mouse: alvo real do evento
  assert.equal(sortStartElement(true, button, null), button);
});

test("posição antes/depois e rolagem automática nas bordas", () => {
  assert.equal(sortPlacement(10, { top: 0, height: 100 }), "before");
  assert.equal(sortPlacement(80, { top: 0, height: 100 }), "after");
  assert.equal(sortAutoScrollDelta(20, 800) < 0, true);
  assert.equal(sortAutoScrollDelta(790, 800) > 0, true);
  assert.equal(sortAutoScrollDelta(400, 800), 0);
});

test("soltar na mesma posição não gera reordenação", () => {
  const ids = ["a", "b", "c"];
  assert.equal(isNoopSort(ids, "b", "b", "after"), true);
  assert.equal(isNoopSort(ids, "b", "c", "before"), true);
  assert.equal(isNoopSort(ids, "b", "a", "after"), true);
  assert.equal(isNoopSort(ids, "a", "c", "before"), false);
  assert.equal(isNoopSort(ids, "c", "a", "before"), false);
});

test("a gravação da ordem e a imagem principal seguem as regras atuais", () => {
  const media = [
    { role: "cover", order: 0, mediaAssetId: "a" },
    { role: "gallery", order: 1, mediaAssetId: "b" },
    { role: "gallery", order: 2, mediaAssetId: "c" },
  ] as never[];
  const moved = reorderArticleMedia(media, "c", "a", "before") as Array<{ role: string; order: number; mediaAssetId: string }>;
  assert.deepEqual(moved.map((m) => m.mediaAssetId), ["c", "a", "b"]);
  assert.equal(moved.filter((m) => m.role === "cover").length, 1);
  assert.equal(moved[0].role, "cover"); // a primeira posição continua sendo a capa
});

test("componente: card inteiro por ponteiro, sem nova biblioteca, controles preservados", () => {
  const picker = readFileSync(new URL("../src/features/editorial/ArticleMediaPicker.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(picker, /onPointerDown=\{\(event\) => startCardSort\(event, item\.mediaAssetId\)\}/);
  assert.match(picker, /isSortBlockedTarget\(sortStartElement\(isTouch, event\.target as Element, document\.elementFromPoint\(event\.clientX, event\.clientY\)\)\)/);
  assert.match(picker, /addEventListener\("contextmenu", onContextMenu, true\)/);
  // 01/12/2026: o clique residual só é descartado dentro da lista de imagens (antes engolia também o Voltar).
  assert.match(picker, /addEventListener\("click", swallow, \{ capture: true \}\)/);
  assert.match(picker, /isResidualSortClick\(click\.target, list\)/);
  assert.match(picker, /addEventListener\("touchmove", block, \{ passive: false \}\)/);
  assert.match(picker, /MEDIA_SORT_TOUCH_HOLD_MS/);
  assert.match(picker, /onReorderRef\.current\(mediaAssetId, finalTarget\.id, finalTarget\.placement\)/);
  assert.doesNotMatch(picker, /onDragStart|setData\(/); // sem o arraste HTML5 antigo (o envio de arquivos por soltar segue intacto)
  assert.match(picker, /draggable=\{false\}/);
  for (const action of ["onSetCover", "setViewerTarget", "startEdit", "replaceImage", "onRemoveCover"]) assert.ok(picker.includes(action), action);
  assert.match(css, /\.article-media-row\.is-sortable\s*\{\s*cursor: grab/);
  assert.match(css, /\.article-media-row\.drop-before::before/);
  assert.match(css, /\.article-media-row\.drop-after::after/);
});
