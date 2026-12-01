import test from "node:test";
import assert from "node:assert/strict";
import { reconcileArticleImages } from "./importer.mjs";

/**
 * Banco simulado mínimo: só o que reconcileArticleImages usa. Todas as imagens da origem já existem em media_assets
 * (reaproveitadas pela URL de origem), então o teste não baixa nada nem envia ao R2.
 */
function fakeDb({ links, assetsByUrl }) {
  const inserted = [];
  const updated = [];
  const sb = {
    from(table) {
      const state = { table, filters: {} };
      const api = {
        select() { return api; },
        eq(col, val) { state.filters[col] = val; return api; },
        async maybeSingle() { return { data: assetsByUrl[state.filters.origin_source_url] ? { id: assetsByUrl[state.filters.origin_source_url] } : null, error: null }; },
        async single() { return api.maybeSingle(); },
        insert(row) { inserted.push({ table, row }); return Promise.resolve({ error: null }); },
        update(row) { updated.push({ table, row }); return { eq: async () => ({ error: null }) }; },
        then(resolve) { resolve({ data: table === "article_media" ? links : [], error: null }); },
      };
      return api;
    },
  };
  return { sb, inserted, updated };
}

const opts = { articleSlug: "materia", throttle: async () => {}, log: () => {}, dryRun: false };
const url = (n) => `https://suitacdn.cloud-bricks.net/fotos/${n}/file/desktop/foto${n}.jpg`;

test("addOnly: capa escolhida pela equipe é preservada; fotos da origem entram como galeria depois das existentes", async () => {
  const links = [
    { id: "l1", media_id: "team-cover", role: "cover", sort_order: 0, media_assets: { origin_source_url: null } },
    { id: "l2", media_id: "team-g", role: "gallery", sort_order: 1, media_assets: { origin_source_url: null } },
  ];
  const { sb, inserted, updated } = fakeDb({ links, assetsByUrl: { [url(1)]: "m1", [url(2)]: "m2" } });
  const out = await reconcileArticleImages(sb, "a1", [{ role: "cover", src: url(1), caption: "Legenda 1" }, { role: "gallery", src: url(2), caption: null, credit: "Crédito 2" }], { ...opts, addOnly: true });
  assert.equal(updated.length, 0, "nenhum vínculo existente é alterado");
  assert.deepEqual(inserted.map((i) => [i.row.media_id, i.row.role, i.row.sort_order]), [["m1", "gallery", 2], ["m2", "gallery", 3]]);
  assert.equal(inserted[0].row.caption_override, "Legenda 1");
  assert.equal(inserted[1].row.credit_override, "Crédito 2");
  assert.equal(out.added.length, 2);
});

test("addOnly: galeria parcial — só as faltantes; a já vinculada fica como está (mesma ordem/legenda)", async () => {
  const links = [{ id: "l1", media_id: "m1", role: "cover", sort_order: 0, media_assets: { origin_source_url: url(1) } }];
  const { sb, inserted, updated } = fakeDb({ links, assetsByUrl: { [url(1)]: "m1", [url(2)]: "m2", [url(3)]: "m3" } });
  const out = await reconcileArticleImages(sb, "a1", [{ role: "cover", src: url(1) }, { role: "gallery", src: url(2) }, { role: "gallery", src: url(3) }], { ...opts, addOnly: true });
  assert.equal(updated.length, 0);
  assert.equal(out.alreadyLinked, 1);
  assert.deepEqual(inserted.map((i) => [i.row.media_id, i.row.sort_order]), [["m2", 1], ["m3", 2]]);
});

test("addOnly: matéria sem fotos recebe a capa da origem como capa", async () => {
  const { sb, inserted } = fakeDb({ links: [], assetsByUrl: { [url(1)]: "m1", [url(2)]: "m2" } });
  await reconcileArticleImages(sb, "a1", [{ role: "cover", src: url(1) }, { role: "gallery", src: url(2) }], { ...opts, addOnly: true });
  assert.deepEqual(inserted.map((i) => [i.row.media_id, i.row.role, i.row.sort_order]), [["m1", "cover", 0], ["m2", "gallery", 1]]);
});

test("addOnly: segunda execução não duplica (tudo já vinculado)", async () => {
  const links = [
    { id: "l1", media_id: "m1", role: "cover", sort_order: 0, media_assets: { origin_source_url: url(1) } },
    { id: "l2", media_id: "m2", role: "gallery", sort_order: 1, media_assets: { origin_source_url: url(2) } },
  ];
  const { sb, inserted, updated } = fakeDb({ links, assetsByUrl: { [url(1)]: "m1", [url(2)]: "m2" } });
  const out = await reconcileArticleImages(sb, "a1", [{ role: "cover", src: url(1) }, { role: "gallery", src: url(2) }], { ...opts, addOnly: true });
  assert.equal(inserted.length + updated.length, 0);
  assert.equal(out.alreadyLinked, 2);
});
