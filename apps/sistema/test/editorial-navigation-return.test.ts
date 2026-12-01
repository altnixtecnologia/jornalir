import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  ARTICLE_LIST_PATH,
  articleEditHref,
  articleListHref,
  sanitizeArticleListQuery,
} from "../src/lib/editorial/articleListReturn";
import { isResidualSortClick } from "../src/features/editorial/mediaPointerSort";

/**
 * Correção da navegação editorial (01/12/2026): retorno à página/filtros da listagem, saída sem salvar sem clique
 * engolido pelo arraste e confirmação que não se fecha sozinha com duplo clique. Os fluxos completos foram validados
 * em navegador (mouse e toque, 390 px) com dados fictícios do modo de visualização local.
 */
const here = dirname(fileURLToPath(import.meta.url));
const src = (path: string): string => readFileSync(resolve(here, "../src", path), "utf8").replace(/\r\n/g, "\n");

test("retorno: preserva página, tamanho, pesquisa, filtros, ordenação, data e parâmetros futuros da listagem", () => {
  const query = "?q=enchente%20centro&status=published&section=s1&locality=l1&edition=e1&includeArchived=1&sortBy=title&sortDir=asc&dateField=published&dateFrom=2026-11-01&dateTo=2026-11-30&page=4&pageSize=48&novoFiltro=x";
  const href = articleListHref(query);
  const params = new URL("http://x" + href).searchParams;
  assert.equal(new URL("http://x" + href).pathname, ARTICLE_LIST_PATH);
  for (const [key, value] of new URLSearchParams(query)) assert.equal(params.get(key), value, key);
});

test("retorno: aceita a consulta com ou sem '?', ou o próprio caminho da listagem", () => {
  assert.equal(articleListHref("page=4"), ARTICLE_LIST_PATH + "?page=4");
  assert.equal(articleListHref("?page=4"), ARTICLE_LIST_PATH + "?page=4");
  assert.equal(articleListHref(ARTICLE_LIST_PATH + "?page=4"), ARTICLE_LIST_PATH + "?page=4");
  assert.equal(articleListHref(""), ARTICLE_LIST_PATH);
  assert.equal(articleListHref(undefined), ARTICLE_LIST_PATH);
});

test("retorno: nunca redireciona para fora da listagem (host externo, protocolo, outro caminho, fragmento)", () => {
  for (const evil of [
    "https://evil.example/x", "//evil.example", "/\\evil.example", "/sistema/financeiro?x=1", "javascript:alert(1)",
    "/sistema/editorial/materias/../../financeiro", ARTICLE_LIST_PATH + "#topo", "data:text/html,oi",
  ]) {
    const href = articleListHref(evil);
    assert.ok(href === ARTICLE_LIST_PATH || href.startsWith(ARTICLE_LIST_PATH + "?"), evil + " -> " + href);
    assert.equal(new URL(href, "http://painel.local").host, "painel.local", evil);
    assert.equal(new URL(href, "http://painel.local").pathname, ARTICLE_LIST_PATH, evil);
  }
});

test("retorno: descarta nomes estranhos, valores longos/controle e o próprio parâmetro de retorno", () => {
  assert.equal(sanitizeArticleListQuery("page=2&lista=%3Fpage%3D9&x-y=1&bad%0A=1"), "?page=2");
  assert.equal(sanitizeArticleListQuery("q=" + "a".repeat(400)), "");
  assert.equal(sanitizeArticleListQuery("q=ok%0Dmal&page=3"), "?page=3");
});

test("link da listagem para a matéria leva a consulta atual; sem consulta, o link fica como antes", () => {
  assert.equal(articleEditHref("abc-1", ""), ARTICLE_LIST_PATH + "/abc-1");
  const href = articleEditHref("abc-1", "page=4&pageSize=48");
  assert.equal(href, ARTICLE_LIST_PATH + "/abc-1?lista=" + encodeURIComponent("?page=4&pageSize=48"));
  assert.equal(articleListHref(new URL("http://x" + href).searchParams.get("lista")), ARTICLE_LIST_PATH + "?page=4&pageSize=48");
});

test("arraste: só o clique residual DENTRO da lista de imagens é descartado (Voltar e confirmações passam)", () => {
  const inside = { id: "estrela" };
  const list = { contains: (node: unknown) => node === inside };
  assert.equal(isResidualSortClick(inside, list), true);
  assert.equal(isResidualSortClick({ id: "voltar" }, list), false);
  assert.equal(isResidualSortClick(inside, null), false);
  const picker = src("features/editorial/ArticleMediaPicker.tsx");
  assert.match(picker, /isResidualSortClick\(click\.target, list\)/);
  assert.doesNotMatch(picker, /addEventListener\("click", swallow, \{ capture: true, once: true \}\)/, "descarte global antigo removido");
  assert.match(picker, /setTimeout\(\(\) => window\.removeEventListener\("click", swallow, true\), 400\)/, "mantém a janela de 400 ms");
});

test("confirmação: clique no fundo logo após abrir (2º clique de um duplo clique) não cancela; depois cancela", () => {
  const dialog = src("components/admin/ConfirmDialog.tsx");
  assert.match(dialog, /BACKDROP_CLICK_GUARD_MS = 350/);
  assert.match(dialog, /event\.target === ref\.current && performance\.now\(\) - openedAtRef\.current > BACKDROP_CLICK_GUARD_MS/);
  assert.match(dialog, /event\.preventDefault\(\);\n\s+onCancel\(\);/, "Escape continua cancelando");
});

test("editor: uma confirmação por vez, saída sem salvar sem ação de salvamento, proteção reativada se não navegar", () => {
  const form = src("features/editorial/ArticleForm.tsx");
  assert.doesNotMatch(form, /LIST_HREF/, "destino fixo removido");
  const back = form.slice(form.indexOf("async function handleBack()"), form.indexOf("handleBackRef.current = handleBack;"));
  assert.match(back, /if \(exitInProgressRef\.current\) return;/);
  assert.match(back, /isDirtyRef\.current &&/);
  assert.match(back, /cancelLabel: "Continuar editando"/);
  assert.match(back, /discardingRef\.current = true;/);
  assert.match(back, /window\.setTimeout\(\(\) => \{\n\s+exitTimerRef\.current = null;\n\s+discardingRef\.current = false;\n\s+exitInProgressRef\.current = false;/);
  assert.doesNotMatch(back, /updateArticle|createArticle|handleAction|reorderArticleMedia\(/, "descartar não salva nada");
  assert.match(form, /router\.push\(listHref\);\n\s+router\.refresh\(\);/, "volta à listagem de origem e revalida pelo mecanismo existente");
  assert.match(form, /if \(!isDirtyRef\.current \|\| justSavedRef\.current \|\| discardingRef\.current\) return;/);
});

test("páginas: a matéria recebe a listagem de origem validada; remonta após salvar; listagem leva o contexto", () => {
  const edit = src("app/sistema/editorial/materias/[id]/page.tsx");
  assert.match(edit, /key=\{article\.updatedAt\}/);
  assert.match(edit, /listReturnHref=\{typeof searchParams\?\.lista === "string" \? articleListHref\(searchParams\.lista\) : undefined\}/);
  const nova = src("app/sistema/editorial/materias/nova/page.tsx");
  assert.match(nova, /listReturnHref=\{typeof searchParams\?\.lista === "string" \? articleListHref\(searchParams\.lista\) : undefined\}/);
  const list = src("features/editorial/MateriasList.tsx");
  assert.equal((list.match(/href=\{articleEditHref\(article\.id, listQuery\)\}/g) ?? []).length, 2, "tabela e cartões");
  assert.match(list, /data-materia-id=\{article\.id\}/);
  assert.doesNotMatch(list, /href=\{`\/sistema\/editorial\/materias\/\$\{article\.id\}`\}/);
});

test("listagem: página inexistente vai para a página válida mais próxima (não mais para a 1)", () => {
  const repo = src("providers/supabase/articleRepository.supabase.ts");
  assert.match(repo, /page = Math\.max\(1, Math\.min\(requestedPage - 1, totalPages\)\);/);
  assert.match(repo, /if \(\(retry\.data \?\? \[\]\)\.length === 0 && page > 1\) \{\n\s+page = 1;/);
});
