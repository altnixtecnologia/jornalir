import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listArticlesAdminPageSupabase } from "../src/providers/supabase/articleRepository.supabase";
import { DEFAULT_MATERIAS_SORT, parseMateriasSortPreference, resolveMateriasSort } from "../src/lib/editorial/materiasSortPreference";

/**
 * Coluna "Quantidade de fotos" na listagem de matérias (03/12/2026): contagem = capa + galeria (sem repetir a capa),
 * ordenação global no banco (view articles_admin_photo_sort) antes da paginação, contagens da página pela MESMA
 * consulta que já buscava a capa (agrupada para a página inteira; nenhuma imagem carregada, nenhuma consulta por matéria).
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const TOTAL = 130;
// Fotos por matéria: variadas e com empates (o desempate é a data editorial).
const photosOf = (i: number) => (i * 7) % 13;
const rows = Array.from({ length: TOTAL }, (_, i) => ({
  id: `art-${String(i).padStart(3, "0")}`, internal_reference: `R${i}`, slug: `m-${i}`, title: `Matéria ${i}`, title_style: null,
  subtitle: null, subtitle_style: null, section_id: "s", locality_id: "l", status: "published", notification_mode: "none",
  origin: "manual", author_name: null, newspaper_edition_id: null, newspaper_page: null, urgent: false, scheduled_at: null,
  published_at: null, archived_at: null, created_by: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  editorial_sort_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), photo_count: photosOf(i),
}));
const media = rows.flatMap((row, i) => Array.from({ length: photosOf(i) }, (_, k) => ({
  id: `${row.id}-m${k}`, article_id: row.id, media_id: `${row.id}-asset${k}`, role: k === 0 ? "cover" : "gallery", sort_order: k,
  caption_override: null, credit_override: null,
})).concat(i % 10 === 0 ? [{ id: `${row.id}-x`, article_id: row.id, media_id: `${row.id}-inline`, role: "inline", sort_order: 99, caption_override: null, credit_override: null }] : []));

interface Call { table: string; orders: Array<[string, boolean]>; ins: Record<string, unknown[]>; range?: [number, number] }

function fakeClient() {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, orders: [], ins: {} };
    const q: any = {
      select: () => q, eq: () => q, neq: () => q, or: () => q, gte: () => q, lt: () => q,
      order: (col: string, opts?: { ascending?: boolean }) => { call.orders.push([col, opts?.ascending ?? true]); return q; },
      in: (col: string, values: unknown[]) => { call.ins[col] = values; return q; },
      range: (a: number, b: number) => { call.range = [a, b]; return q; },
      then: (resolve: (v: unknown) => void) => {
        calls.push(call);
        if (table === "articles" || table === "articles_admin_photo_sort") {
          const source = table === "articles" ? rows.map(({ photo_count: _p, ...rest }) => rest) : rows;
          const sorted = [...source].sort((x: any, y: any) => {
            for (const [col, asc] of call.orders) {
              if (x[col] === y[col]) continue;
              return (x[col] < y[col] ? -1 : 1) * (asc ? 1 : -1);
            }
            return 0;
          });
          const [a, b] = call.range ?? [0, sorted.length - 1];
          resolve({ data: sorted.slice(a, b + 1), error: null, count: TOTAL });
          return;
        }
        if (table === "article_media") {
          const ids = new Set(call.ins.article_id as string[]);
          const roles = call.ins.role as string[] | undefined;
          resolve({ data: media.filter((m) => ids.has(m.article_id) && (!roles || roles.includes(m.role))), error: null });
          return;
        }
        resolve({ data: [], error: null });
      },
    };
    return q;
  };
  return { client: { from } as any, calls };
}

test("contagem da página: capa + galeria (sem outros papéis), numa única consulta agrupada; capa continua igual", async () => {
  const { client, calls } = fakeClient();
  const result = await listArticlesAdminPageSupabase(client, { page: 1, pageSize: 48 });
  assert.equal(calls.filter((c) => c.table === "articles").length, 1, "listagem normal continua direto em articles");
  const mediaCalls = calls.filter((c) => c.table === "article_media");
  assert.equal(mediaCalls.length, 1, "uma consulta para a página inteira (nenhuma por matéria)");
  assert.deepEqual(mediaCalls[0].ins.role, ["cover", "gallery"]);
  assert.equal(result.articles.length, 48);
  for (const article of result.articles) {
    const i = Number(article.id.slice(4));
    assert.equal(result.photoCounts[article.id], photosOf(i), article.id);
    assert.equal(article.media.length, photosOf(i) > 0 ? 1 : 0, "só a capa vai para a matéria, como antes");
  }
});

test("ordenar por fotos: banco ordena a listagem INTEIRA antes de paginar (view), com desempate estável", async () => {
  const expected = [...rows].sort((a, b) => b.photo_count - a.photo_count || (a.editorial_sort_at < b.editorial_sort_at ? 1 : -1) || (a.id < b.id ? 1 : -1)).map((r) => r.id);
  const seen: string[] = [];
  for (const page of [1, 2, 3]) {
    const { client, calls } = fakeClient();
    const result = await listArticlesAdminPageSupabase(client, { page, pageSize: 48, sortBy: "photos", sortDir: "desc" });
    const main = calls.find((c) => c.table === "articles_admin_photo_sort");
    assert.ok(main, "consulta a view de ordenação por fotos");
    assert.deepEqual(main!.orders, [["photo_count", false], ["editorial_sort_at", false], ["id", false]]);
    assert.deepEqual(main!.range, [(page - 1) * 48, page * 48 - 1]);
    seen.push(...result.articles.map((a) => a.id));
    // contagens exibidas coerentes com a ordem
    const counts = result.articles.map((a) => result.photoCounts[a.id]);
    assert.deepEqual(counts, [...counts].sort((a, b) => b - a), "página em ordem decrescente de fotos");
  }
  assert.deepEqual(seen, expected, "as três páginas juntas = ordem global (não só da página atual)");
  const { client } = fakeClient();
  const asc = await listArticlesAdminPageSupabase(client, { page: 1, pageSize: 24, sortBy: "photos", sortDir: "asc" });
  assert.equal(asc.photoCounts[asc.articles[0].id], 0, "crescente começa pelas matérias sem fotos");
});

test("preferência salva preservada: ordenar pela coluna é temporário (URL) e 'photos' não vira preferência", () => {
  const saved = { by: "edition" as const, dir: "asc" as const };
  const isColumn = (v: string): v is "photos" | "date" => v === "photos" || v === "date";
  assert.deepEqual(resolveMateriasSort("photos", "desc", saved, isColumn), { sortBy: "photos", sortDir: "desc", explicit: true });
  assert.deepEqual(resolveMateriasSort("", "", saved, isColumn), { sortBy: "edition", sortDir: "asc", explicit: false });
  assert.equal(parseMateriasSortPreference("photos:desc"), null, "preferência salva continua só data/edição/título");
  assert.deepEqual(DEFAULT_MATERIAS_SORT, { by: "date", dir: "desc" });
});

test("interface: coluna estreita entre Matéria e Edição, ícone com dica 'Quantidade de fotos', número centralizado", () => {
  const list = read("../src/features/editorial/MateriasList.tsx");
  const cols = list.slice(list.indexOf("const SORTABLE_COLUMNS"), list.indexOf("];", list.indexOf("const SORTABLE_COLUMNS")));
  assert.ok(cols.indexOf('"title"') < cols.indexOf('"photos"') && cols.indexOf('"photos"') < cols.indexOf('"edition"'));
  assert.match(list, /column\.key === "photos" \? "Quantidade de fotos"/);
  assert.match(list, /<PhotosIcon \/><span className="sr-only">\{column\.label\}<\/span>/);
  assert.match(list, /<td className="materia-photos-cell" title="Quantidade de fotos">\{photoCounts\?\.\[article\.id\] \?\? "—"\}<\/td>/);
  const css = read("../src/app/globals.css");
  assert.match(css, /\.materias-table td\.materia-photos-cell \{ text-align: center;/);
  const page = read("../src/app/sistema/editorial/materias/page.tsx");
  assert.match(page, /"notification",\n\s+"photos",\n\];/);
  assert.match(page, /photoCounts=\{articlePage\.photoCounts\}/);
});
