import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SESSION_DRAFT_MAX_CHARS,
  SESSION_DRAFT_TTL_MS,
  clearSessionDraft,
  draftKey,
  purgeForeignDrafts,
  readSessionDraft,
  saveSessionDraft,
  type DraftStore,
} from "../src/lib/session/sessionDrafts";

/** 06/12/2026: rascunho de recuperação do editor de matérias no encerramento da sessão (inatividade/"Sair"). */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NOW = Date.parse("2026-12-06T12:00:00Z");

function memoryStore(): DraftStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
    get length() { return data.size; },
  };
}

test("rascunho: por usuário e matéria; outro usuário nunca recebe e o dele é apagado", () => {
  const store = memoryStore();
  assert.equal(saveSessionDraft(store, "ana", "materia:1", { title: "Texto da Ana" }, "2026-12-06T11:00:00Z", NOW), true);
  assert.equal(readSessionDraft(store, "bia", "materia:1", NOW + 1000), null, "outro usuário não lê");
  assert.equal(store.data.has(draftKey("ana", "materia:1")), false, "e o rascunho de outro usuário some da aba");
  saveSessionDraft(store, "ana", "materia:1", { title: "x" }, null, NOW);
  assert.equal(readSessionDraft(store, "ana", "materia:2", NOW), null, "outra matéria não");
  assert.deepEqual(readSessionDraft<{ title: string }>(store, "ana", "materia:1", NOW + 1000)?.data, { title: "x" });
  clearSessionDraft(store, "ana", "materia:1");
  assert.equal(readSessionDraft(store, "ana", "materia:1", NOW), null);
});

test("rascunho: validade de 12 h, limite de tamanho, armazenamento indisponível e conteúdo corrompido", () => {
  const store = memoryStore();
  saveSessionDraft(store, "ana", "nova", { body: "a" }, null, NOW);
  assert.ok(readSessionDraft(store, "ana", "nova", NOW + SESSION_DRAFT_TTL_MS - 1));
  assert.equal(readSessionDraft(store, "ana", "nova", NOW + SESSION_DRAFT_TTL_MS + 1), null);
  assert.equal(saveSessionDraft(store, "ana", "nova", { body: "x".repeat(SESSION_DRAFT_MAX_CHARS) }, null, NOW), false);
  assert.equal(saveSessionDraft(null, "ana", "nova", {}, null, NOW), false);
  const failing: DraftStore = { ...memoryStore(), setItem: () => { throw new Error("cota"); } };
  assert.equal(saveSessionDraft(failing, "ana", "nova", {}, null, NOW), false);
  store.data.set(draftKey("ana", "z"), "{quebrado");
  assert.equal(readSessionDraft(store, "ana", "z", NOW), null);
});

test("editor de matérias: guarda só campos editoriais no encerramento, solta a proteção de saída e limpa ao salvar", () => {
  const form = read("../src/features/editorial/ArticleForm.tsx");
  const type = form.slice(form.indexOf("interface ArticleDraftData"), form.indexOf("interface ArticleFormProps"));
  assert.doesNotMatch(type, /client|price|valor|cpf|cnpj|email|phone|token|password/i, "nada financeiro ou pessoal");
  const handler = form.slice(form.indexOf("function onSessionEnding"), form.indexOf("window.addEventListener(SESSION_ENDING_EVENT"));
  assert.match(handler, /isDirtyRef\.current && !justSavedRef\.current/);
  assert.match(handler, /saveSessionDraft\(browserSessionStore\(\)/);
  assert.match(handler, /discardingRef\.current = true;/, "sem isso o aviso 'sair do site?' prenderia o encerramento");
  assert.match(form, /if \(userId\) clearSessionDraft\(browserSessionStore\(\), userId, draftScope\);\n\s+\}/);
  assert.match(form, /Recuperar<\/button>/);
  assert.match(form, /Descartar<\/button>/);
  assert.match(form, /A matéria foi salva depois disso: confira antes de salvar de novo\./);
  assert.doesNotMatch(form, /recoverDraft\(\);?\s*\n\s*\}, \[/, "recuperação só por ação do usuário");
});

test("encerramento avisa a aba (síncrono) antes do signOut; permissões pendentes não viram rascunho", () => {
  const end = read("../src/lib/session/sessionTermination.ts");
  const body = end.slice(end.indexOf("export async function endBrowserSession"), end.indexOf("export function followSessionEnd"));
  assert.ok(body.indexOf("announceEnding(reason)") > -1 && body.indexOf("announceEnding(reason)") < body.indexOf("signOut("));
  assert.match(end.slice(end.indexOf("export function followSessionEnd")), /announceEnding\(reason\);/);
  const users = read("../src/features/usuarios/UsersManager.tsx");
  assert.match(users, /if \(!permissionsDirty \|\| sessionEndingReason\(\)\) return;/);
  assert.doesNotMatch(users, /saveSessionDraft/);
});

test("isolamento por conta na mesma aba: entrada apaga rascunho alheio; editor confere o dono antes de mostrar e de aplicar", () => {
  const store = memoryStore();
  saveSessionDraft(store, "ana", "materia:1", { title: "da Ana" }, null, NOW);
  saveSessionDraft(store, "bia", "materia:9", { title: "da Bia" }, null, NOW);
  purgeForeignDrafts(store, "bia", NOW + 1000);
  assert.equal(store.data.has(draftKey("ana", "materia:1")), false, "entrada da Bia apaga o da Ana");
  assert.equal(store.data.has(draftKey("bia", "materia:9")), true, "o da própria Bia fica");
  const login = read("../src/app/login/page.tsx");
  const submit = login.slice(login.indexOf("signInWithPassword"), login.indexOf("window.location.assign(afterLogin)"));
  assert.match(submit, /if \(data\.user\) purgeForeignDrafts\(browserSessionStore\(\), data\.user\.id, Date\.now\(\)\);/);
  const form = read("../src/features/editorial/ArticleForm.tsx");
  assert.match(form, /if \(!userId\) \{ setPendingDraft\(null\); return; \}/);
  assert.match(form, /pendingDraft\.u !== userId \|\| pendingDraft\.scope !== draftScope\) return;/);
  assert.match(form, /\{pendingDraft && pendingDraft\.u === userId && pendingDraft\.scope === draftScope \? \(/);
});
