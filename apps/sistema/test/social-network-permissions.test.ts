import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STAFF_MODULE_ACTIONS } from "../src/lib/permissions/staffPermissionsCatalog";

/** Permissões individuais das redes sociais e leitura do painel pelos operadores (04/12/2026). */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = "../../../supabase/migrations/20261208100000_social_network_publish_permissions.sql";

test("catálogo: portal, Facebook e Instagram são permissões separadas; as de rede não são padrão", () => {
  const editorial = STAFF_MODULE_ACTIONS.filter((a) => a.module === "editorial");
  const byKey = new Map(editorial.map((a) => [a.key, a]));
  assert.equal(byKey.get("materias_publicar")?.label, "Publicar e agendar matérias no portal");
  assert.equal(byKey.get("facebook_publicar")?.label, "Publicar no Facebook");
  assert.equal(byKey.get("instagram_publicar")?.label, "Publicar no Instagram");
  for (const key of ["facebook_publicar", "instagram_publicar"]) {
    assert.ok(!("isDefault" in byKey.get(key)! && (byKey.get(key) as { isDefault?: boolean }).isDefault), key + " nunca é concedida automaticamente");
  }
});

test("servidor: cada rede exige a própria permissão (Server Actions e dados do painel)", () => {
  const fb = read("../src/app/sistema/editorial/materias/socialActions.ts");
  const ig = read("../src/app/sistema/editorial/materias/instagramActions.ts");
  assert.equal((fb.match(/checkModuleAction\("editorial", "facebook_publicar"\)/g) ?? []).length, 3);
  // 05/12/2026: + cancelInstagramShare (agendamento). advanceSocialShare escolhe a permissão pela rede.
  assert.equal((ig.match(/checkModuleAction\("editorial", "instagram_publicar"\)/g) ?? []).length, 3);
  assert.doesNotMatch(fb + ig, /materias_publicar/);
  const panel = read("../src/lib/social/socialPanelData.server.ts");
  assert.match(panel, /p_action: "facebook_publicar"/);
  assert.match(panel, /p_action: "instagram_publicar"/);
  const ui = read("../src/features/editorial/SocialSharePanel.tsx");
  assert.match(ui, /canShare=\{instagram\.canShare\}/, "Instagram usa a permissão própria, não a do Facebook");
});

test("migration: corrige a leitura do painel, preserva só o acesso efetivo e troca a permissão das RPCs", () => {
  const sql = read(MIGRATION);
  // Causa: leitura pela tabela antiga. Correção: regra vigente do módulo.
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /has_staff_module_access/);
  assert.equal((sql.match(/using \(\(select public\.staff_can_see_module\('editorial'\)\)\)/g) ?? []).length, 2);
  // Preenchimento: somente quem já tem materias_publicar permitido; idempotente.
  assert.match(sql, /where a\.module_key = 'editorial' and a\.action_key = 'materias_publicar' and a\.allowed\non conflict \(profile_id, module_key, action_key\) do nothing;/);
  // RPCs: 3 do Facebook, 2 do Instagram; nenhuma ainda com materias_publicar.
  assert.equal((sql.match(/staff_can_module_action\('editorial', 'facebook_publicar'\)/g) ?? []).length, 3);
  assert.equal((sql.match(/staff_can_module_action\('editorial', 'instagram_publicar'\)/g) ?? []).length, 2);
  assert.doesNotMatch(sql, /staff_can_module_action\('editorial', 'materias_publicar'\)/);
});
