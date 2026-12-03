import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * Listagem de matérias (01/12/2026): botão Remover inteiro e colunas Notificação/Destaque sem sobreposição.
 * Validado em navegador (preview local) em 1920/1440/1366/1280 px sem nenhum botão cortado; abaixo de 1280 px a
 * tabela rola dentro do próprio contêiner (comportamento existente) e no celular seguem os cartões.
 */
const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, "../src/app/globals.css"), "utf8").replace(/\r\n/g, "\n");
const widthOf = (n: number): number => Number(new RegExp(`materias-table thead th:nth-child\\(${n}\\)\\{width:(\\d+)%\\}`).exec(css)?.[1] ?? NaN);

test("tabela de matérias: largura mínima reduzida (1180px) e colunas somando 100%", () => {
  assert.match(css, /\.materias-mobile-page \.materias-list-root \.materias-table\{\n\s+table-layout:fixed;\n[^}]*min-width:1180px;/);
  assert.doesNotMatch(css, /min-width:1340px/);
  // 03/12/2026: 11 colunas — "Quantidade de fotos" (3ª, estreita) entre Matéria e Edição.
  const widths = Array.from({ length: 11 }, (_, i) => widthOf(i + 1));
  assert.ok(widths.every(Number.isFinite), JSON.stringify(widths));
  assert.equal(widths.reduce((a, b) => a + b, 0), 100);
  assert.ok(widthOf(3) <= 4, "coluna de fotos estreita");
  assert.ok(widthOf(11) >= 8, "coluna Ações com espaço para o botão Remover inteiro");
  assert.ok(widthOf(9) >= 8 && widthOf(10) >= 8, "Notificação e Destaque mais largas");
});

test("rótulos de Notificação/Destaque quebram linha só dentro da tabela; botão Remover continua sem quebra", () => {
  assert.match(css, /\.materias-table \.notification-pill,\n\.materias-table \.placement-pill \{\n\s+display: inline-block;\n\s+white-space: normal;/);
  assert.match(css, /\.notification-pill \{\n\s+font-size: 11px;\n\s+font-weight: 600;\n\s+white-space: nowrap;/, "fora da tabela, inalterado");
  assert.match(css, /\.materias-table td:last-child \{\n\s+white-space: nowrap;/);
  assert.match(css, /\.materia-remove-button \{[^}]*white-space: nowrap;/);
});

test("cabeçalhos da listagem quebram na barra quando a coluna estreita (sem quebrar no meio da palavra)", () => {
  assert.match(css, /\.materias-table thead th \.materia-sort-link\{\n\s+white-space:normal;\n\}/);
  assert.doesNotMatch(css, /thead th \.materia-sort-link\{\n\s+white-space:normal;\n\s+overflow-wrap:anywhere;/);
});
