import test from "node:test";
import assert from "node:assert/strict";
import { missingTail } from "../complete-galleries.mjs";

const refs = ["a", "b", "c", "d"].map((x) => ({ src: `https://cdn.example/${x}.jpg` }));

test("faltantes no final: ok", () => {
  assert.deepEqual(missingTail(refs, new Set(["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"])), { missing: [2, 3], isTail: true });
});

test("faltante no meio: recusado (ordem não seria preservada)", () => {
  assert.equal(missingTail(refs, new Set(["https://cdn.example/a.jpg", "https://cdn.example/c.jpg"])).isTail, false);
});

test("nada faltando", () => {
  assert.deepEqual(missingTail(refs, new Set(refs.map((r) => r.src))), { missing: [], isTail: true });
});
