import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const panel = readFileSync(new URL("../src/features/editorial/InstagramSharePanel.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

// `.form-field input { width: 100% }` esticava os botoes de radio; o bloco usa o mesmo padrao visual do Facebook.
test("Quando publicar (Instagram) nao usa form-field e reaproveita o padrao social-choice", () => {
  const start = panel.indexOf("<legend className=\"field-label\">Quando publicar</legend>");
  assert.ok(start > 0);
  const fieldsetOpen = panel.slice(panel.lastIndexOf("<fieldset", start), start);
  assert.match(fieldsetOpen, /className="social-share-when"/);
  assert.doesNotMatch(fieldsetOpen, /form-field/);
  const block = panel.slice(start, start + 1800);
  assert.equal((block.match(/className=\{`social-choice/g) ?? []).length, 2);
  assert.match(block, /compact-datetime social-share-datetime/);
});
