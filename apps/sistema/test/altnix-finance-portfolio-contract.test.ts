import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFinancePortfolioRequest, parseFinanceAllowlist } from "../src/lib/integrations/altnixFinancePortfolioContract";
const route = readFileSync(new URL("../src/app/api/integrations/altnix/finance-portfolio/route.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../../supabase/migrations/20261129090000_altnix_finance_portfolio_summary.sql", import.meta.url), "utf8");
const a = "9280c306-b169-4a7c-bb75-462a9ae0df71", b = "11111111-1111-4111-8111-111111111111";
const ok = { periodStart: "2026-11-01", periodEnd: "2026-11-30", status: "overdue", subset: [a], offset: 0, limit: 20 };

test("corpo aceito é estrito: período, status, subconjunto e limites", () => {
  assert.deepEqual(parseFinancePortfolioRequest(ok), { ...ok });
  assert.equal(parseFinancePortfolioRequest({ periodStart: "2026-11-01", periodEnd: "2026-11-30" })?.limit, 20);
  for (const bad of [
    null, [], { ...ok, extra: 1 }, { ...ok, tenantId: a }, { ...ok, periodEnd: "2026-10-31" }, { ...ok, periodStart: "2026-02-30" },
    { ...ok, periodStart: "2025-01-01" }, { ...ok, status: "paid" }, { ...ok, limit: 51 }, { ...ok, limit: 0 }, { ...ok, offset: -1 },
    { ...ok, offset: 1.5 }, { ...ok, subset: [] }, { ...ok, subset: ["x"] }, { ...ok, subset: [a, a] },
    { ...ok, subset: Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`) },
  ]) assert.equal(parseFinancePortfolioRequest(bad), null, JSON.stringify(bad).slice(0, 80));
});

test("allowlist do servidor ignora lixo e duplicatas", () => {
  assert.deepEqual(parseFinanceAllowlist(`${a.toUpperCase()}, ${b};x ${a}`), [a, b]);
  assert.deepEqual(parseFinanceAllowlist(undefined), []);
});

test("rota: mesmas travas do finance-preview, sem escrita, escopo vindo do servidor", () => {
  assert.match(route, /VERCEL_ENV !== "production"/);
  assert.match(route, /JORNALIR_FINANCE_BRIDGE_READ_ENABLED/);
  assert.match(route, /financeBridgeAuthorized\(/);
  assert.match(route, /JORNALIR_FINANCE_BRIDGE_ALLOWED_CLIENT_IDS/);
  assert.match(route, /input\.subset\.some\(\(id\) => !allowlist\.includes\(id\)\)/);
  assert.match(route, /altnix_finance_portfolio_summary/);
  assert.doesNotMatch(route, /\.(insert|update|delete|upsert)\(/);
  assert.doesNotMatch(route, /JORNALIR_FINANCE_BRIDGE_SECRET\s*[,)]\s*[^)]*console/);
  assert.match(route, /p_client_ids: allowlist/);
});

test("migration: somente leitura, service_role, exclui testes e estornos", () => {
  assert.match(migration, /auth\.role\(\) is distinct from 'service_role'/);
  assert.match(migration, /report_excluded_at is null/);
  assert.match(migration, /reversed_at is null/);
  assert.match(migration, /revoke all on function public\.altnix_finance_portfolio_summary[^;]*from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.altnix_finance_portfolio_summary[^;]*to service_role/);
  assert.doesNotMatch(migration, /\b(insert into|update public|delete from|alter table|drop table)\b/i);
});
