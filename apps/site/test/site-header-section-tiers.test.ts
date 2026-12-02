import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Cabeçalho do portal (02/12/2026): em 1.024, 1.100 e 1.280 px as editorias passavam por baixo da busca/sino/redes.
 * Simulado no portal publicado antes da alteração: com os limites abaixo, folga ≥ 10 px de 1.024 a 1.536 px.
 */
const source = readFileSync(new URL("../src/components/site/SiteHeader.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("limites das editorias na barra: 1 / 2 em 1.100 / 3 em 1.180 / 5 em 1.366 / 8 em 2xl", () => {
  const tiers = [...source.matchAll(/\{ count: (\d+), show: "([^"]+)", overflow: "([^"]+)" \}/g)].map((m) => ({ count: Number(m[1]), show: m[2], overflow: m[3] }));
  assert.deepEqual(tiers.map((t) => t.count), [1, 2, 3, 5, 8]);
  assert.deepEqual(tiers.map((t) => t.show), [
    "inline-flex",
    "hidden min-[1100px]:inline-flex",
    "hidden min-[1180px]:inline-flex",
    "hidden min-[1366px]:inline-flex",
    "hidden 2xl:inline-flex",
  ]);
  // Cada editoria escondida na barra aparece no menu "Mais" exatamente na mesma faixa (sem sumir nem duplicar).
  for (const tier of tiers.slice(1)) {
    const breakpoint = tier.show.split(" ")[1].replace(":inline-flex", "");
    assert.equal(tier.overflow, `block ${breakpoint}:hidden`);
  }
  assert.equal(tiers[0].overflow, "hidden");
  assert.doesNotMatch(source, /hidden xl:inline-flex/, "5 editorias a partir de 1.280 px não cabem");
});

test("menu Mais continua existindo quando há editoria fora da barra", () => {
  assert.match(source, /directSectionLinks\.length > ALWAYS_VISIBLE_SECTIONS \|\|/);
});
