import test from "node:test";
import assert from "node:assert/strict";
import { compareExistingWithSource } from "./divergence.mjs";

const detail = { title: "PREFEITURA ENTREGA OBRA", subtitle: "Resumo", bodyHtml: "<p>Texto  da matéria.</p>" };
const db = { title: "PREFEITURA ENTREGA OBRA", subtitle: "Resumo", body: "<p>Texto da matéria.</p>", published_at: "2026-12-04T11:44:00Z", updated_at: "2026-12-04T12:00:05Z" };
const base = { db, detail, storedHash: "h1", siteHash: "h1", importedAt: "2026-12-04T12:00:00Z", sitePublishedAtIso: "2026-12-04T08:44:00-03:00", siteImageCount: 3, linkedImageCount: 3 };

test("idêntica: mesmo conteúdo (espaços normalizados), mesmo hash, mesma data", () => {
  const r = compareExistingWithSource(base);
  assert.equal(r.kind, "identica");
  assert.deepEqual(r.fields, []);
  assert.equal(r.missingImages, 0);
});

test("alterada no site: hash mudou e título diverge", () => {
  const r = compareExistingWithSource({ ...base, siteHash: "h2", detail: { ...detail, title: "PREFEITURA ENTREGA OBRA NOVA" } });
  assert.equal(r.kind, "alterada_no_site");
  assert.deepEqual(r.fields, ["título"]);
});

test("editada no sistema: hash igual, corpo diferente e updated_at bem depois da importação", () => {
  const r = compareExistingWithSource({ ...base, db: { ...db, body: "<p>Texto revisado.</p>", updated_at: "2026-12-05T09:00:00Z" } });
  assert.equal(r.kind, "editada_no_sistema");
  assert.deepEqual(r.fields, ["conteúdo"]);
});

test("alterada nos dois lados", () => {
  const r = compareExistingWithSource({ ...base, siteHash: "h2", db: { ...db, updated_at: "2026-12-05T09:00:00Z" } });
  assert.equal(r.kind, "alterada_nos_dois");
});

test("imagens pendentes = esperadas no site menos vinculadas (nunca negativo)", () => {
  assert.equal(compareExistingWithSource({ ...base, linkedImageCount: 1 }).missingImages, 2);
  assert.equal(compareExistingWithSource({ ...base, linkedImageCount: 5 }).missingImages, 0);
});
