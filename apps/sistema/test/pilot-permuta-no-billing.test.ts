import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { validateCommercialSaleForBilling } from "../src/lib/financeiro/commercialSaleBillingGuard";

/**
 * Cliente piloto em permuta (SP Material de Construção — cessão do espaço do painel LED em troca de veiculação, sem
 * aluguel em dinheiro; o Jornal arca com a energia). Invariantes: nenhuma cobrança, nenhuma inadimplência e nenhuma
 * suspensão financeira nascem de uma venda sem valor monetário; a contratação continua registrada.
 */
const root = join(__dirname, "..", "..", "..");
const read = (p: string): string => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const sale = (commercialCondition: "trade" | "bailment" | "courtesy" | "other", amount: number) =>
  ({ status: "approved" as const, commercialCondition, amount, installmentsCount: 1 });

test("venda em permuta (com ou sem valor de referência) nunca gera título nem cobrança", () => {
  for (const amount of [0, 1500]) {
    const result = validateCommercialSaleForBilling(sale("trade", amount), "2027-01-10");
    assert.ok(result, "faturamento deve ser recusado para permuta");
    assert.match(result!, /não geram cobrança/);
  }
  assert.match(validateCommercialSaleForBilling(sale("courtesy", 0), "2027-01-10")!, /cortesia não gera/);
});

test("avaliação financeira do serviço LED trata venda não monetária como revisão e nunca suspende", () => {
  const sql = read("supabase/migrations/20261127110057_altnix_service_operational_authorization.sql");
  assert.match(sql, /commercial_condition not in \('cash','installments'\) then\s+return jsonb_build_object\('state','review','reason','non_monetary_or_undefined'\)/);
  // A política automática só pode ser ativada quando a avaliação aponta saldo/atraso; "non_monetary_or_undefined" é recusado.
  assert.match(sql, /evidence->>'reason' not in \('no_overdue_balance','overdue_within_grace','overdue_after_grace'\) then return false/);
  // Sem política (financial_grace_days nulo) a rotina diária e a aplicação financeira não agem sobre o vínculo.
  assert.match(sql, /where b\.enabled and b\.financial_grace_days is not null/);
  assert.match(sql, /service_id=p_service and enabled and financial_grace_days is not null;\s+if not found then return 'disabled'/);
});

test("autorização operacional do serviço não depende de contrato assinado: só de vínculo, exportação liberada e decisão do proprietário", () => {
  const sql = read("supabase/migrations/20261127110057_altnix_service_operational_authorization.sql");
  assert.match(sql, /client_digital_export_permissions e where e\.client_id=p\.client_id and e\.enabled/);
  assert.ok(!/legal_approved|formalization|waived/.test(sql.split("altnix_assess_service_finance")[0]), "autorização não exige aprovação jurídica nem formalização");
});

test("painel de dispensa não promete obrigações financeiras em venda sem cobrança", () => {
  const panel = read("apps/sistema/src/features/comercial/CommercialContractWaiverPanel.tsx");
  assert.match(panel, /nonMonetary\?: boolean/);
  assert.match(panel, /Venda sem cobrança \(permuta, comodato ou cortesia\): nenhum título, cobrança, aviso de vencimento ou suspensão financeira é gerado/);
  const page = read("apps/sistema/src/app/sistema/publicidade/vendas/[id]/page.tsx");
  assert.match(page, /nonMonetary=\{\["trade", "bailment", "courtesy"\]\.includes\(sale\.commercialCondition\)\}/);
});
