import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * Cabeçalho global (01/12/2026): em 1.280 px a navegação passava da largura da tela (160 px de rolagem lateral).
 * Validado em navegador (preview local, nome de usuário longo) de 390 a 1.920 px: nenhuma rolagem lateral, nenhum
 * item quebrado em duas linhas, altura do cabeçalho inalterada e layout idêntico ao anterior a partir de 1.600 px.
 */
const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, "../src/app/globals.css"), "utf8").replace(/\r\n/g, "\n");
const block = (query: string): string => {
  const start = css.indexOf(`@media ${query} {`);
  assert.ok(start >= 0, `bloco ${query} ausente`);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error("bloco sem fechamento");
};

test("1.240–1.599 px: navegação compacta sem quebra de linha e nome do usuário limitado", () => {
  const b = block("(min-width: 881px) and (max-width: 1599px)");
  assert.match(b, /\.app-nav-link \{\n\s+padding: 10px 6px;\n\s+font-size: 12px;\n\s+white-space: nowrap;/);
  assert.match(b, /\.account-menu-name \{\n\s+max-width: 110px;/);
  assert.doesNotMatch(b, /min-width: 0/, "a navegação não pode encolher por baixo dos itens (sobreporia o sino)");
});

test("881–1.239 px: mesmo cabeçalho com botão ☰ já usado até 880 px", () => {
  const b = block("(min-width: 881px) and (max-width: 1239px)");
  assert.match(b, /\.app-nav \{\n\s+display: none;/);
  assert.match(b, /\.menu-button \{\n\s+display: inline-flex;/);
});

test("a partir de 1.600 px o cabeçalho original segue igual", () => {
  assert.match(css, /\.app-nav-link \{\n\s+display: inline-flex;\n\s+align-items: center;\n\s+gap: 6px;\n\s+padding: 10px 14px;\n\s+border-radius: 5px;\n\s+font-size: 13px;/);
  assert.match(css, /\.account-menu-name \{\n\s+font-size: 12px;\n\s+font-weight: 600;\n\s+color: var\(--ink\);\n\s+white-space: nowrap;\n\s+max-width: 160px;/);
});
