import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseParties, validateExternalContractFile, validateExternalContractInput } from "../src/lib/contracts/externalContractInput";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const base = { method: "govbr", signedOn: "2026-11-20", validFrom: "2026-11-20", validUntil: "2027-11-20", parties: "Padaria Sol | contratante\nInformativo Regional | contratada", notes: "", originSystem: "jornalir", originReference: "" };

test("entrada válida cobre as quatro formas de assinatura", () => {
  for (const method of ["own_signer", "govbr", "notary", "external_document"]) {
    const result = validateExternalContractInput({ ...base, method }, "2026-11-29");
    assert.equal(result.ok, true, method);
  }
});

test("recusa método inválido, data futura, vigência invertida, partes malformadas e Platform sem referência", () => {
  const bad = (over: Record<string, string>): string => {
    const result = validateExternalContractInput({ ...base, ...over }, "2026-11-29");
    assert.equal(result.ok, false, JSON.stringify(over));
    return result.ok ? "" : result.error;
  };
  bad({ method: "whatsapp" });
  bad({ signedOn: "2026-12-30" });
  bad({ signedOn: "2026-02-31" });
  bad({ validUntil: "2026-01-01" });
  bad({ parties: "" });
  bad({ parties: "Sem papel" });
  bad({ parties: "A | b | c" });
  bad({ originSystem: "altnix_platform", originReference: "" });
  assert.equal(validateExternalContractInput({ ...base, originSystem: "altnix_platform", originReference: "PLAT-9" }, "2026-11-29").ok, true);
});

test("partes: uma por linha, 'Nome | papel'", () => {
  assert.deepEqual(parseParties("João da Silva | contratante\n\n  Empresa X | contratada "), [{ name: "João da Silva", role: "contratante" }, { name: "Empresa X", role: "contratada" }]);
  assert.equal(parseParties("x | y"), null);
});

test("arquivo precisa ser PDF íntegro e caber em 15 MB", () => {
  assert.equal(validateExternalContractFile(new TextEncoder().encode("%PDF-1.7 ...")), null);
  assert.match(validateExternalContractFile(new TextEncoder().encode("<html>")) ?? "", /PDF válido/);
  assert.match(validateExternalContractFile(new Uint8Array(0)) ?? "", /Selecione/);
  assert.match(validateExternalContractFile(new Uint8Array(15 * 1024 * 1024 + 1)) ?? "", /15 MB/);
});

test("consulta para Informativo/Platform: somente leitura, por sistema, sem PDF nem caminho", () => {
  const route = read("../src/app/api/integrations/altnix/contracts/route.ts");
  assert.match(route, /export async function GET/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.match(route, /external_contracts_for_system/);
  assert.doesNotMatch(route, /document_path|createSignedUrl|storage/);
  assert.match(route, /ALTNIX_PLATFORM_CLIENT_SYNC_SECRET/);
  assert.match(route, /process\.env\.VERCEL_ENV !== "production"/);
  assert.match(route, /manageUrl/);
});

test("registro exige permissão de preparar contratos e usa o RPC (sem insert direto)", () => {
  const action = read("../src/app/sistema/publicidade/vendas/[id]/external-contract-actions.ts");
  assert.match(action, /checkModuleAction\("publicidade", "contratos_preparar"\)/);
  assert.match(action, /rpc\("register_external_contract"/);
  assert.doesNotMatch(action, /from\("external_contract_records"\)\s*\.(insert|update|delete)/);
  assert.match(action, /upsert: false/);
  const route = read("../src/app/sistema/publicidade/vendas/[id]/contrato-externo/[recordId]/route.ts");
  assert.match(route, /checkModuleAction\("publicidade", "contratos_preparar"\)/);
  assert.match(route, /createSignedUrl\([^)]*, 60\)/);
});

test("migration é append-only e não cria cobrança/serviço", () => {
  const sql = read("../../../supabase/migrations/20261201140000_external_contract_registry.sql");
  assert.match(sql, /guard_external_contract_records/);
  assert.match(sql, /on delete restrict/);
  assert.doesNotMatch(sql, /insert into public\.(receivables|commercial_contract_services|commercial_sales)/i);
});
