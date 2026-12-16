import assert from "node:assert/strict";
import test from "node:test";
import { HELP_BRANCHES, HELP_TOPICS, searchHelp } from "../src/features/ajuda/helpContent";

test("todo tópico pertence a um ramo existente e seus 'next' existem", () => {
  const branches = new Set(HELP_BRANCHES.map((b) => b.id));
  const ids = new Set(HELP_TOPICS.map((t) => t.id));
  assert.equal(ids.size, HELP_TOPICS.length, "ids duplicados");
  for (const topic of HELP_TOPICS) {
    assert.ok(branches.has(topic.branch), topic.id);
    assert.ok(topic.steps.length > 0, topic.id);
    for (const next of topic.next ?? []) assert.ok(ids.has(next), `${topic.id} -> ${next}`);
    for (const step of topic.steps) if (step.href) assert.match(step.href, /^\/sistema\//);
  }
});

test("busca ignora acentos e maiúsculas e ordena por relevância", () => {
  assert.equal(searchHelp("CODIGO email")[0]?.id, "erro-codigo");
  assert.equal(searchHelp("revisao juridica")[0]?.id, "gerar-contrato");
  assert.equal(searchHelp("recibo pix")[0]?.id, "fin-recibo");
  assert.equal(searchHelp("destaque fixar")[0]?.id, "ed-destaques");
  assert.ok(searchHelp("pre cadastro").some((t) => t.id === "pre-cadastro"));
  assert.deepEqual(searchHelp("a"), []);
  assert.deepEqual(searchHelp("zzzxxyy"), []);
});
