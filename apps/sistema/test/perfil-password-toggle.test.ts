import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Meu perfil → Segurança (02/12/2026): botão de mostrar/ocultar senha fora do `label` (mesma estrutura do login).
 * Validado no navegador (preview local, senhas fictícias) em Chromium, Firefox, WebKit e Edge: 1 clique/toque/Enter/Espaço
 * alterna, valores preservados nos 3 campos, nenhum envio do formulário, rótulo foca o campo, Tab campo → olho → campo.
 */
const source = readFileSync(new URL("../src/features/perfil/ProfileSettings.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const field = source.slice(source.indexOf("function PasswordField("), source.indexOf("function ReadOnlyField("));

test("o label contém só o texto e aponta para o input; o botão não fica dentro do label", () => {
  assert.match(field, /<div className="form-field">\n\s+<label className="field-label" htmlFor=\{id\}>\{label\}<\/label>/);
  assert.doesNotMatch(field, /<label className="form-field"/);
  const labelBlock = field.slice(field.indexOf("<label"), field.indexOf("</label>"));
  assert.doesNotMatch(labelBlock, /<button|<input/);
});

test("botão: não envia o formulário, não rouba o foco do campo e mantém acessibilidade", () => {
  assert.match(field, /type="button"/);
  assert.match(field, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/);
  assert.match(field, /aria-label=\{show \? "Ocultar senha" : "Mostrar senha"\}/);
  assert.match(field, /aria-pressed=\{show\}/);
  assert.match(field, /aria-controls=\{id\}/);
  assert.match(field, /className="login-password-toggle"/, "mesma aparência do login");
});

test("os três campos usam o componente com estado próprio", () => {
  for (const id of ["current-password", "new-password", "confirm-password"]) assert.match(source, new RegExp(`<PasswordField id="${id}"`));
  assert.match(field, /const \[show, setShow\] = useState\(false\);/);
});
