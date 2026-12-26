import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("Salvar só habilita com alteração: perfil (nome) e edição de usuário (nome/e-mail)", () => {
  const profile = read("../src/features/perfil/ProfileSettings.tsx");
  assert.match(profile, /disabled=\{namePending \|\| name\.trim\(\) === \(profile\?\.name \?\? ""\)\.trim\(\)\}/);
  const users = read("../src/features/usuarios/UsersManager.tsx");
  assert.match(users, /const editingUnchanged = editingTarget/);
  assert.match(users, /!editingEmail\.trim\(\) \|\| editingUnchanged\}/);
});
