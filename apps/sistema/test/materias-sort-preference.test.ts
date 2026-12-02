import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_MATERIAS_SORT,
  MATERIAS_SORT_METADATA_KEY,
  materiasSortFromMetadata,
  parseMateriasSortPreference,
  resolveMateriasSort,
  serializeMateriasSortPreference,
} from "../src/lib/editorial/materiasSortPreference";

const COLUMNS = ["edition", "reference", "title", "section", "locality", "status", "date", "notification"] as const;
const isColumn = (value: string): value is (typeof COLUMNS)[number] => (COLUMNS as readonly string[]).includes(value);
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("padrão inicial: data de publicação, mais recente primeiro", () => {
  assert.deepEqual(DEFAULT_MATERIAS_SORT, { by: "date", dir: "desc" });
  assert.deepEqual(materiasSortFromMetadata({}), DEFAULT_MATERIAS_SORT);
  assert.deepEqual(materiasSortFromMetadata(null), DEFAULT_MATERIAS_SORT);
});

test("preferência salva em user_metadata: só os 3 critérios × 2 ordens; o resto vira o padrão", () => {
  for (const by of ["date", "edition", "title"] as const) for (const dir of ["asc", "desc"] as const) {
    const value = serializeMateriasSortPreference({ by, dir });
    assert.deepEqual(parseMateriasSortPreference(value), { by, dir });
    assert.deepEqual(materiasSortFromMetadata({ name: "Fulana", [MATERIAS_SORT_METADATA_KEY]: value }), { by, dir });
  }
  for (const bad of ["status:desc", "date:up", "date", "", 42, null, "date:desc:x", "x".repeat(40)]) {
    assert.equal(parseMateriasSortPreference(bad), null, String(bad));
  }
  assert.deepEqual(materiasSortFromMetadata({ [MATERIAS_SORT_METADATA_KEY]: "status:asc" }), DEFAULT_MATERIAS_SORT);
});

test("sem sortBy/sortDir na URL vale a preferência salva; com eles, a ordenação é temporária", () => {
  const saved = { by: "title", dir: "asc" } as const;
  assert.deepEqual(resolveMateriasSort("", "", saved, isColumn), { sortBy: "title", sortDir: "asc", explicit: false });
  assert.deepEqual(resolveMateriasSort("status", "desc", saved, isColumn), { sortBy: "status", sortDir: "desc", explicit: true });
  assert.deepEqual(resolveMateriasSort("reference", "", saved, isColumn), { sortBy: "reference", sortDir: "desc", explicit: true });
  assert.deepEqual(resolveMateriasSort("", "desc", saved, isColumn), { sortBy: "title", sortDir: "desc", explicit: true });
  assert.deepEqual(resolveMateriasSort("invalida", "asc", saved, isColumn), { sortBy: "title", sortDir: "asc", explicit: true });
});

test("middleware repassa a preferência validada só na listagem de Matérias, reaproveitando o getUser e os cookies", () => {
  const source = read("../src/middleware.ts");
  const block = source.slice(source.indexOf("if (pathname === MATERIAS_LIST_PATHNAME && user)"));
  assert.match(block, /headers\.set\(MATERIAS_SORT_HEADER, serializeMateriasSortPreference\(materiasSortFromMetadata\(user\.user_metadata\)\)\)/);
  assert.match(block, /response\.cookies\.getAll\(\)\.forEach\(\(cookie\) => forwarded\.cookies\.set\(cookie\)\)/);
  assert.equal((source.match(/supabase\.auth\.getUser\(\)/g) ?? []).length, 1, "nenhuma consulta de Auth adicional");
  assert.ok(source.indexOf("if (pathname === MATERIAS_LIST_PATHNAME && user)") > source.indexOf("staff_can_see_module"), "depois de todas as verificações de acesso");
});

test("cabeçalhos levam sortBy/sortDir (temporário); paginação e filtros só os levam se a ordenação já for temporária", () => {
  const list = read("../src/features/editorial/MateriasList.tsx");
  assert.match(list, /const explicitSort = !overrides\.dropSort && \(Boolean\(overrides\.sortBy\) \|\| filters\.sortExplicit\);/);
  assert.match(list, /return buildHref\(1, pageSize, \{ sortBy: column, sortDir: nextDir \}\);/);
  assert.match(list, /\{filters\.sortExplicit \? \(\n\s+<>\n\s+<input type="hidden" name="sortBy"/);
  assert.match(list, /<MateriasSortPreferenceButton saved=\{filters\.savedSort\} afterSaveHref=\{buildHref\(1, pageSize, \{ dropSort: true \}\)\} \/>/);
});

test("salvar grava só a própria chave em user_metadata (mescla), sem tabela nem consulta ao abrir", () => {
  const button = read("../src/features/editorial/MateriasSortPreferenceButton.tsx");
  assert.match(button, /auth\.updateUser\(\{\n\s+data: \{ \[MATERIAS_SORT_METADATA_KEY\]: serializeMateriasSortPreference\(preference\) \},/);
  assert.equal((button.match(/createSupabaseBrowserClient\(\)/g) ?? []).length, 1, "única chamada, no salvar");
  assert.doesNotMatch(button, /\.from\(/);
});
