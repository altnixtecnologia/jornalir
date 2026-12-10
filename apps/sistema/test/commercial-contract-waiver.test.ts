import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const read=(file:string)=>readFileSync(new URL(file,import.meta.url),"utf8");
const migration=read("../../../supabase/migrations/20261130100000_commercial_contract_waiver.sql");

test("dispensa reaproveita o pacote existente: sem novo cadastro, venda, serviço ou financeiro",()=>{
 assert.match(migration,/alter table public\.commercial_contract_packages/);
 assert.doesNotMatch(migration,/create table public\.(clients|commercial_sales|receivables|contracts|signature)/i);
 const creates=[...migration.matchAll(/create table public\.([a-z_]+)/g)].map(m=>m[1]);
 assert.deepEqual(creates,["commercial_contract_waiver_events"]);
 assert.doesNotMatch(migration,/\b(delete from|truncate|drop table)\b/i);
 assert.doesNotMatch(migration,/update public\.(receivables|commercial_sales|commercial_contract_services)/i);
});
test("função de dispensa exige permissão, confirmação, justificativa, ausência de documento emitido e aprovação ativa",()=>{
 for(const rule of [
  /staff_can_module_action\('publicidade','contratos_revisar'\)/, /p_confirm is not true/, /between 20 and 1000/,
  /commercial_contract_documents d where d\.package_id/, /commercial_contract_addenda a where a\.package_id/,
  /status = 'legal_approved'/, /waived_by = v_actor|waived_by = v_actor/, /waived_at = now\(\)/, /waiver_reason = v_reason/,
 ]) assert.match(migration,rule,String(rule));
 assert.match(migration,/grant execute on function public\.commercial_waive_contract\(uuid, text, boolean\) to authenticated/);
 assert.match(migration,/revoke all on function public\.commercial_waive_contract\(uuid, text, boolean\) from public, anon/);
});
test("histórico imutável, guarda contra UPDATE direto e visão com security_invoker",()=>{
 assert.match(migration,/before update or delete on public\.commercial_contract_waiver_events/);
 assert.match(migration,/ir\.commercial_waiver_rpc/);
 assert.match(migration,/with \(security_invoker = true\)/);
 assert.match(migration,/default 'formal'|formalization text not null default 'formal'/);
});
test("migration é nova e local: nada a aplicar em produção por este teste e sem renomear anteriores",()=>{
 const names=readdirSync(new URL("../../../supabase/migrations/",import.meta.url)).filter(n=>n.endsWith(".sql")).sort();
 assert.ok(names.includes("20261130100000_commercial_contract_waiver.sql"));
 assert.ok(names[names.length-1]>="20261130100000_commercial_contract_waiver.sql");
 assert.equal(names.filter(n=>n.startsWith("20261130100000")).length,1);
});
test("ações de servidor: permissão de revisão, confirmação, justificativa e RPC (sem UPDATE direto)",()=>{
 const actions=read("../src/app/sistema/publicidade/vendas/[id]/contract-waiver-actions.ts");
 assert.equal((actions.match(/checkModuleAction\("publicidade", "contratos_revisar"\)/g)||[]).length,3);
 assert.match(actions,/rpc\("commercial_mark_legacy_contract"/);
 assert.match(actions,/rpc\("commercial_waive_contract"/);
 assert.match(actions,/rpc\("commercial_restore_contract_formalization"/);
 assert.doesNotMatch(actions,/\.update\(/);
 assert.match(actions,/confirmed !== true/);
 assert.match(actions,/clean\.length < 20 \|\| clean\.length > 1000/);
 assert.match(actions,/recordAuditEventSupabase/);
});
test("painel: exige justificativa e confirmação, preserva contrato emitido/aprovado e identifica serviços",()=>{
 const panel=read("../src/features/comercial/CommercialContractWaiverPanel.tsx");
 assert.match(panel,/Dispensar contrato \(exceção\)/);
 assert.match(panel,/reason\.trim\(\)\.length >= 20/);
 assert.match(panel,/confirmed/);
 assert.match(panel,/Já existe contrato emitido: ele é preservado/);
 assert.match(panel,/Contrato dispensado/);
 assert.match(panel,/Contrato formal emitido/);
 assert.match(panel,/Restaurar contrato formal/);
 const prep=read("../src/features/comercial/CommercialContractPreparationPanel.tsx");
 assert.match(prep,/canReview && !waived/);
 const page=read("../src/app/sistema/publicidade/vendas/[id]/page.tsx");
 assert.match(page,/<CommercialContractWaiverPanel/);
 assert.match(page,/code === "42703"/);
 assert.match(page,/waived=\{waived( \|\| legacy)?\}/);
});
test("consulta do Informativo: formalização é aditiva e tolerante à migration ausente",()=>{
 const route=read("../src/app/api/integrations/altnix/finance-preview/route.ts");
 assert.match(route,/formalization/);
 assert.match(route,/packageResult\.error\?\.code==="42703"/);
 assert.match(route,/\.\.\.\(p\.formalization\?\{formalization:p\.formalization\}:\{\}\)/);
 assert.match(read("../src/lib/integrations/altnixFinanceReadContract.ts"),/formalization\?: "formal" \| "waived"/);
});
test("classificação do título de teste fica preparada, não aplicada e fora das migrations",()=>{
 const names=readdirSync(new URL("../../../supabase/migrations/",import.meta.url));
 assert.equal(names.some(n=>/classific|test_receivable|report_exclu.*5/i.test(n)&&!n.startsWith("20261127150000")),false);
 const sql=read("../../../docs/operacao/classificar-teste-5-reais-20261129.sql");
 assert.match(sql,/adc14e35-8c5c-4fc7-8151-033ec3966582/);
 assert.match(sql,/report_excluded_at/);
 assert.match(sql,/begin;/i);
 assert.doesNotMatch(sql,/\b(delete from|truncate|drop )\b/i);
 assert.doesNotMatch(sql,/update public\.receivable_receipts|update public\.receivables\s+set\s+(status|original_amount)/i);
});

test("ficha do cliente no Jornal IR mostra a dispensa (não 'Em preparação') e tolera a migration ausente",()=>{
 const ficha=read("../src/app/sistema/clientes/[id]/page.tsx");
 assert.match(ficha,/formalization,waived_at/);
 assert.match(ficha,/packagesWide\?\.error\?\.code==="42703"/);
 assert.match(ficha,/pkg\.formalization === "waived"/);
 assert.match(ficha,/Formalização dispensada/);
 assert.match(ficha,/Pendente de revisão jurídica/);
});
test("renovação segue textual por serviço (sem motor automático): a dispensa não cria cron nem automação",()=>{
 assert.doesNotMatch(migration,/cron\.|pg_cron|schedule|trigger_invoke|http_post/i);
 assert.match(read("../src/lib/contracts/contractComposition.ts"),/Sem renovação automática; depende de novo ajuste entre as partes/);
});
test("contrato já existente (antigo): sem novo contrato, sem isenção financeira e preservando as demais opções",()=>{
 const sql=read("../../../supabase/migrations/20261215110000_commercial_legacy_contract.sql");
 assert.match(sql,/formalization in \('formal', 'waived', 'legacy'\)/);
 assert.match(sql,/create or replace function public\.commercial_mark_legacy_contract/);
 assert.doesNotMatch(sql,/\b(receivables|payment_charges|subscriptions|client_credits)\b[^;]*\b(update|insert|delete)\b/i);
 const panel=read("../src/features/comercial/CommercialContractWaiverPanel.tsx");
 assert.match(panel,/Contrato já existente \(antigo\)/);
 assert.match(panel,/Dispensar contrato \(exceção\)/);
 const page=read("../src/app/sistema/publicidade/vendas/[id]/page.tsx");
 assert.match(page,/waived=\{waived \|\| legacy\}/);
 assert.match(page,/!waived && !legacy && /);
});
