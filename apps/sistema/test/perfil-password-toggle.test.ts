import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Mostrar/ocultar senha (02/12/2026) — componente único `PasswordInput` em login, definir/redefinir senha e Meu perfil.
 *
 * Causa real dos "vários cliques" (login e perfil): `.login-password-toggle` era centralizado com
 * `transform: translateY(-50%)`, e a regra global `button:not(:disabled):active { transform: translateY(1px) }`, mais
 * específica, trocava esse transform no instante do clique — o botão descia 19 px, saía de baixo do cursor e o clique
 * se perdia (só a parte de baixo respondia). Validado no navegador com senhas fictícias (Chromium, Firefox, WebKit, Edge;
 * mouse em 5 pontos do botão, toque em 3, Enter e Espaço): 1 ação alterna, valores preservados, nenhum envio.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const component = read("../src/components/PasswordInput.tsx");
const css = read("../src/app/globals.css");

test("CSS: o botão é centralizado sem transform (a regra global de :active não o tira de baixo do cursor)", () => {
  const rule = css.slice(css.indexOf(".login-password-toggle {"), css.indexOf("}", css.indexOf(".login-password-toggle {")));
  assert.doesNotMatch(rule, /transform/);
  assert.match(rule, /top: 0;\n\s+bottom: 0;\n\s+margin: auto 0;/);
  assert.match(rule, /width: 36px;\n\s+height: 36px;/, "área clicável inteira de 36×36 (mesmo layout)");
  assert.match(css, /button:not\(:disabled\):active,[\s\S]*?transform: translateY\(1px\)/, "a regra global segue valendo para os demais botões");
});

test("componente: botão fora de label, não envia o formulário, não rouba o foco, acessível", () => {
  const jsx = component.slice(component.indexOf("export function PasswordInput("));
  assert.doesNotMatch(jsx.slice(jsx.indexOf("return (")), /<label/);
  assert.match(component, /type="button"/);
  assert.match(component, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/);
  assert.match(component, /aria-label=\{show \? "Ocultar senha" : "Mostrar senha"\}/);
  assert.match(component, /aria-pressed=\{show\}/);
  assert.match(component, /aria-controls=\{id\}/);
  assert.match(component, /type=\{show \? "text" : "password"\}/);
  assert.match(component, /autoComplete=\{autoComplete\}/);
});

test("todas as telas de senha usam o componente único (sem implementações paralelas)", () => {
  const login = read("../src/app/login/page.tsx");
  assert.match(login, /<PasswordInput\s+id="login-password"\s+autoComplete="current-password"/);
  assert.doesNotMatch(login, /showPassword|login-password-toggle/);
  const definir = read("../src/app/definir-senha/DefinirSenhaForm.tsx");
  for (const id of ["new-password", "confirm-password"]) assert.match(definir, new RegExp(`<PasswordInput id="${id}" autoComplete="new-password"`));
  assert.doesNotMatch(definir, /type="password"/);
  const perfil = read("../src/features/perfil/ProfileSettings.tsx");
  for (const id of ["current-password", "new-password", "confirm-password"]) assert.match(perfil, new RegExp(`<PasswordField id="${id}"`));
  assert.match(perfil, /<label className="field-label" htmlFor=\{id\}>\{label\}<\/label>\n\s+<PasswordInput /);
  assert.doesNotMatch(perfil, /login-password-toggle|function EyeIcon/);
});
