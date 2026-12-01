import test from "node:test";
import assert from "node:assert/strict";
import { publishBlockers } from "./publish-linked.mjs";

const source = { raw_metadata: { linkedToExisting: "pdf" }, imported_at: "2026-12-01T16:24:00Z", original_published_at: "2026-11-13T11:44:00Z" };
const article = { origin: "pdf", status: "draft", scheduled_at: null, published_at: null, updated_at: "2026-11-17T22:17:03Z" };

test("matéria do PDF vinculada, em rascunho e não editada depois do vínculo: pode publicar", () => {
  assert.deepEqual(publishBlockers(article, source, 1), []);
});

test("nunca publica qualquer matéria do PDF: exige vínculo confirmado com o site antigo", () => {
  assert.match(publishBlockers(article, null, 1).join(), /sem fonte do legado/);
  assert.match(publishBlockers(article, { ...source, raw_metadata: {} }, 1).join(), /não é um vínculo confirmado/);
  assert.match(publishBlockers({ ...article, origin: "manual" }, source, 1).join(), /só matérias do PDF/);
});

test("decisão posterior da equipe prevalece: agendada, arquivada, com data própria ou editada após o vínculo", () => {
  assert.match(publishBlockers({ ...article, scheduled_at: "2026-12-05T10:00:00Z" }, source, 1).join(), /agendada/);
  assert.match(publishBlockers({ ...article, status: "archived" }, source, 1).join(), /decisão da equipe/);
  assert.match(publishBlockers({ ...article, published_at: "2026-11-20T10:00:00Z" }, source, 1).join(), /data de publicação própria/);
  assert.match(publishBlockers({ ...article, updated_at: "2026-12-01T18:00:00Z" }, source, 1).join(), /editada depois do vínculo/);
});

test("sem capa ou sem data original não publica", () => {
  assert.match(publishBlockers(article, source, 0).join(), /sem capa/);
  assert.match(publishBlockers(article, { ...source, original_published_at: null }, 1).join(), /sem data original/);
});
