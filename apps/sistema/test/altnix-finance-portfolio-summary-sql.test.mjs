// Executa a migration REAL contra um PostgreSQL descartável com fixture sintética.
// Uso: PG_TEST_PSQL="<caminho do psql>" PG_TEST_PORT=54329 node --test apps/sistema/test/altnix-finance-portfolio-summary-sql.test.mjs
// Sem PG_TEST_PORT o teste é ignorado (não toca em nenhum banco real).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const port = process.env.PG_TEST_PORT;
const psql = process.env.PG_TEST_PSQL || "psql";
const migration = fileURLToPath(new URL("../../../supabase/migrations/20261129090000_altnix_finance_portfolio_summary.sql", import.meta.url));
const fixture = fileURLToPath(new URL("./sql/altnix-finance-portfolio-summary.fixture.sql", import.meta.url));
// psql 9.5 só executa o último -c; scripts de várias instruções vão por stdin.
const run = (args, input) => { try { return execFileSync(psql, ["-p", port, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-X", ...args], { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] }); } catch (e) { throw new Error(String(e.stderr || e.message).split("\n").filter((l) => /ERROR/.test(l)).join(" ")); } };
const ids = (n) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
const ALLOW = [...ids(200), "00000000-0000-4000-8000-000000000901", "00000000-0000-4000-8000-000000000902"]; // 903 fora da allowlist
const arr = (list) => list && !list.length ? "'{}'::uuid[]" : list ? `array['${list.join("','")}']::uuid[]` : "null::uuid[]";
function call({ role = "service_role", subset = null, status = null, offset = 0, limit = 50, start = "2026-11-01", end = "2026-11-30", allow = ALLOW } = {}) {
  const out = run(["-tA"], `set test.role='${role}';\nselect public.altnix_finance_portfolio_summary(${arr(allow)}, ${arr(subset)}, '${start}', '${end}', ${status ? `'${status}'` : "null"}, ${offset}, ${limit}, '2026-11-29');`);
  return JSON.parse(out.split("\n").filter((l) => l.startsWith("{"))[0]);
}

test("função de resumo em lote (PostgreSQL real, dados sintéticos)", { skip: !port }, async (t) => {
  run(["-q", "-f", fixture]);
  run(["-q", "-f", migration]);

  await t.test("totais cobrem TODA a carteira autorizada, independentemente da página", () => {
    for (const page of [{ offset: 0, limit: 1 }, { offset: 150, limit: 50 }, { status: "settled", limit: 5 }]) {
      const p = call(page).portfolio;
      assert.equal(p.customers, 200);               // exclui inativo, sem exportação e fora da allowlist
      assert.equal(p.outstanding, 8400);
      assert.equal(p.overdue, 4400);
      assert.equal(p.notDue, 4000);
      assert.equal(p.receivedInPeriod, 4400);        // estorno e período respeitados
      assert.deepEqual(p.counts, { overdue: 80, upcoming: 40, settled: 40, none: 40 });
      assert.deepEqual(p.upcomingDueDates.map((d) => [d.dueDate, d.amount, d.titles]), [["2026-12-05", 2000, 40], ["2026-12-10", 2000, 40]]);
    }
  });

  await t.test("título de teste, cancelado e recebimento estornado seguem a semântica do contas a receber", () => {
    const one = call({ subset: [ids(1)[0]] }).items[0];           // cliente 1: a vencer; título de teste de 7777 excluído
    assert.equal(one.status, "upcoming"); assert.equal(one.outstanding, 50); assert.equal(one.contracts, 1); assert.equal(one.services, 2);
    const three = call({ subset: [ids(3)[2]] }).items[0];         // cliente 3: só título cancelado => sem títulos, nunca zero presumido de quitação
    assert.equal(three.status, "none");
    const four = call({ subset: [ids(4)[3]] }).items[0];          // recebimento estornado volta a compor o saldo
    assert.equal(four.status, "overdue"); assert.equal(four.outstanding, 40); assert.equal(four.lastReceiptDate, null);          // recebimento estornado não é pagamento confirmado
  });

  await t.test("paginação estável sem sobreposição, filtro por situação e ordenação por vencido", () => {
    const first = call({ status: "overdue", offset: 0, limit: 50 }), second = call({ status: "overdue", offset: 50, limit: 50 });
    assert.equal(first.total, 80); assert.equal(first.items.length, 50); assert.equal(second.items.length, 30);
    const seen = new Set([...first.items, ...second.items].map((i) => i.canonicalClientId));
    assert.equal(seen.size, 80);
    assert.equal(first.items[0].overdue, 70);
    assert.ok(first.items.every((i, k, a) => k === 0 || a[k - 1].overdue >= i.overdue));
  });

  await t.test("sem enumeração: ids fora do escopo nunca aparecem, nem como subconjunto", () => {
    const r = call({ subset: ["00000000-0000-4000-8000-000000000901", "00000000-0000-4000-8000-000000000902", "00000000-0000-4000-8000-000000000903"] });
    assert.equal(r.items.length, 0); assert.equal(r.total, 0);
    assert.equal(call({ allow: [] }).portfolio.customers, 0);
  });

  await t.test("autorização e limites", () => {
    assert.throws(() => call({ role: "authenticated" }), /permission denied/);
    assert.throws(() => call({ role: "anon" }), /permission denied/);
    assert.throws(() => call({ limit: 51 }), /invalid arguments/);
    assert.throws(() => call({ start: "2025-01-01", end: "2026-11-30" }), /invalid arguments/);
    assert.throws(() => call({ status: "bogus" }), /invalid arguments/);
    assert.throws(() => call({ subset: ids(51) }), /invalid arguments/);
  });

  await t.test("somente leitura: nenhuma tabela é alterada", () => {
    const before = run(["-tA", "-c", "select (select count(*) from receivables)||'/'||(select count(*) from receivable_receipts)||'/'||(select count(*) from clients)"]).trim();
    call(); call({ status: "overdue" });
    assert.equal(run(["-tA", "-c", "select (select count(*) from receivables)||'/'||(select count(*) from receivable_receipts)||'/'||(select count(*) from clients)"]).trim(), before);
  });
});
