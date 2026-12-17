import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  OWNER_DEFAULT_TERMS, TERM_VARIABLE_KEYS, contractTermVariables, lateChargesText, renewalRuleText,
  termsFromRow, termsRelevance, validateContractTerms,
} from "../src/lib/contracts/commercialContractTerms";
import { commercialNumberedClauses } from "../src/lib/contracts/commercialTemplateVariables";

const dir = dirname(fileURLToPath(import.meta.url));
// Normaliza CRLF (checkout no Windows com core.autocrlf) para as expressões com quebra de linha LF.
const read = (rel: string): string => readFileSync(resolve(dir, rel), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("../../../supabase/migrations/20261201100000_commercial_contract_terms.sql");
const TEMPLATES = read("../../../supabase/migrations/20261130110000_commercial_contract_templates_v2.sql");
const TOLERANCE_MIGRATION = read("../../../supabase/migrations/20261202110000_finance_notifications_tolerance_partial_reminders.sql");

test("padrões definidos pelo proprietário: multa 0%, juros 0%, tolerância 3 dias (30/11/2026), aviso 0 dia e renovação automática por prazo indeterminado (16/12/2026), material 48 h, foro", () => {
  assert.equal(OWNER_DEFAULT_TERMS.lateFeePercent, 0);
  assert.equal(OWNER_DEFAULT_TERMS.monthlyInterestPercent, 0);
  assert.equal(OWNER_DEFAULT_TERMS.suspensionGraceDays, 3);
  assert.equal(OWNER_DEFAULT_TERMS.cancellationNoticeDays, 0);
  assert.equal(OWNER_DEFAULT_TERMS.materialLeadHours, 48);
  assert.equal(OWNER_DEFAULT_TERMS.jurisdiction, "Santa Rosa do Sul – SC");
  assert.equal(OWNER_DEFAULT_TERMS.autoRenewal, true);
  assert.match(OWNER_DEFAULT_TERMS.unavailabilityCompensation, /proporcional/);
  assert.match(OWNER_DEFAULT_TERMS.unavailabilityCompensation, /direitos do CONTRATANTE/);
  // a migration traz exatamente os mesmos padrões
  assert.match(MIGRATION, /late_fee_percent numeric\(5,2\) not null default 0/);
  assert.match(MIGRATION, /monthly_interest_percent numeric\(5,2\) not null default 0/);
  // A migration histórica pendente (01/12) não é alterada; a nova (20261202110000) muda o padrão para 3 sem tocar em
  // linha já alterada por administrador nem em condições acordadas.
  assert.match(MIGRATION, /suspension_grace_days integer not null default 10/);
  assert.match(TOLERANCE_MIGRATION, /alter column suspension_grace_days set default 3/);
  assert.match(TOLERANCE_MIGRATION, /set suspension_grace_days = 3\n where singleton and suspension_grace_days = 10 and updated_by is null/);
  assert.match(MIGRATION, /cancellation_notice_days integer not null default 30/);
  assert.match(MIGRATION, /material_lead_hours integer not null default 48/);
  assert.match(MIGRATION, /default 'Santa Rosa do Sul – SC'/);
  assert.match(MIGRATION, /auto_renewal boolean not null default false/);
  const fromDb = termsFromRow({
    late_fee_percent: "0.00", monthly_interest_percent: "0.00", suspension_grace_days: 3, cancellation_notice_days: 0, material_lead_hours: 48,
    jurisdiction: "Santa Rosa do Sul – SC", auto_renewal: true,
    unavailability_compensation: OWNER_DEFAULT_TERMS.unavailabilityCompensation, partial_cancellation_rule: OWNER_DEFAULT_TERMS.partialCancellationRule,
  });
  assert.deepEqual(fromDb, OWNER_DEFAULT_TERMS);
  // 16/12/2026: a migration nova liga a renovação e zera o aviso prévio só nos PADRÕES futuros e remove "not auto_renewal"
  const RENEWAL_MIGRATION = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../supabase/migrations/20261216110000_contract_terms_auto_renewal_indefinite.sql"), "utf8");
  assert.match(RENEWAL_MIGRATION, /check \(late_fee_percent <= 2 and monthly_interest_percent <= 1\) not valid/);
  assert.doesNotMatch(RENEWAL_MIGRATION, /update public\.commercial_contract_package_terms|delete from/, "snapshots e contratos existentes intactos");
  assert.match(RENEWAL_MIGRATION, /set auto_renewal = true, cancellation_notice_days = 0\n where singleton;/);
});

test("multa e juros zerados NÃO geram encargo financeiro; valores positivos viram texto configurável", () => {
  const zero = lateChargesText({ lateFeePercent: 0, monthlyInterestPercent: 0 });
  assert.match(zero, /não gera multa nem juros/);
  assert.doesNotMatch(zero, /\d+(,\d+)?\s*%/);
  const both = lateChargesText({ lateFeePercent: 2, monthlyInterestPercent: 1 });
  assert.match(both, /multa de 2% sobre o valor em atraso e juros de 1% ao mês/);
  assert.match(lateChargesText({ lateFeePercent: 0, monthlyInterestPercent: 1.5 }), /juros de 1,5% ao mês/);
  assert.doesNotMatch(lateChargesText({ lateFeePercent: 0, monthlyInterestPercent: 1.5 }), /multa de/);
  assert.match(lateChargesText({ lateFeePercent: 2, monthlyInterestPercent: 0 }), /multa de 2%/);
  assert.doesNotMatch(lateChargesText({ lateFeePercent: 2, monthlyInterestPercent: 0 }), /juros de/);
});

test("renovação: padrão por prazo indeterminado e aviso de 0 dia; desligada mantém o texto anterior; com aviso cita os dias (nada inventado)", () => {
  const indefinite = renewalRuleText(OWNER_DEFAULT_TERMS);
  assert.match(indefinite, /renova-se automaticamente, por prazo indeterminado/);
  assert.match(indefinite, /produzirá efeitos na data solicitada/);
  assert.doesNotMatch(indefinite, /período igual ao inicial|dias corridos/);
  assert.match(renewalRuleText({ autoRenewal: false, cancellationNoticeDays: 0 }), /Não há renovação automática/);
  const on = renewalRuleText({ autoRenewal: true, cancellationNoticeDays: 30 });
  assert.match(on, /renova-se automaticamente/);
  assert.match(on, /30 dias/);
  // o texto padrão da cláusula 2.x do serviço acompanha a configuração
  const entries = [{ service_title: "Painel", service_channel: "led_panel", source_snapshot: { quantity: 1, unitPrice: 100, totalAmount: 100, serviceChannel: "led_panel" }, starts_on: "2026-12-01", ends_on: "2027-01-31", service_location: "Praça", service_scope: "x", execution_conditions: null }];
  const off = commercialNumberedClauses("separate", entries, 0, { ...OWNER_DEFAULT_TERMS, autoRenewal: false }) ?? "";
  assert.match(off, /Renovação: Não há renovação automática/);
  const auto = commercialNumberedClauses("separate", entries, 0, { ...OWNER_DEFAULT_TERMS, autoRenewal: true }) ?? "";
  assert.match(auto, /Renovação: Ao término do período inicial, a vigência de cada serviço renova-se automaticamente/);
  assert.doesNotMatch(auto, /Sem renovação automática/);
});

test("variáveis das condições vêm do snapshot; sem condições nada é presumido; locação traz caução e diária da contratação", () => {
  assert.deepEqual(contractTermVariables(null), {});
  const v = contractTermVariables(OWNER_DEFAULT_TERMS);
  assert.equal(v.tolerancia_inadimplencia_dias, "3");
  assert.equal(v.prazo_cancelamento_dias, "0");
  assert.equal(v.prazo_material_horas, "48");
  assert.equal(v.comarca_foro, "Santa Rosa do Sul – SC");
  assert.ok(!("valor_caucao" in v) && !("valor_diaria_atraso" in v), "locação não tem padrão: é definida na contratação");
  const rental = contractTermVariables({ ...OWNER_DEFAULT_TERMS, rentalDeposit: "R$ 300,00", rentalLateDailyFee: "R$ 40,00", rentalLogistics: "Retirada na sede" });
  assert.equal(rental.valor_caucao, "R$ 300,00");
  assert.equal(rental.valor_diaria_atraso, "R$ 40,00");
  assert.equal(rental.logistica_retirada_entrega, "Retirada na sede");
  for (const key of Object.keys(rental)) assert.ok((TERM_VARIABLE_KEYS as readonly string[]).includes(key), key);
});

test("snapshot independente: alterar os padrões depois não muda as condições já acordadas", () => {
  const agreed = { ...OWNER_DEFAULT_TERMS };
  const frozen = contractTermVariables(agreed);
  const newDefaults = { ...OWNER_DEFAULT_TERMS, lateFeePercent: 5, suspensionGraceDays: 3, jurisdiction: "Outra Comarca – SC" };
  assert.notDeepEqual(contractTermVariables(newDefaults), frozen);
  assert.deepEqual(contractTermVariables(agreed), frozen);
  // emissão, prévia e PDF leem SOMENTE o snapshot da contratação (nunca os padrões atuais)
  for (const file of [
    "../src/lib/contracts/commercialIssuance.ts",
    "../src/app/sistema/publicidade/vendas/[id]/contract-actions.ts",
    "../src/app/sistema/publicidade/vendas/[id]/conferencia-pdf/route.ts",
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /loadDefaultContractTerms|get_commercial_contract_default_terms|commercial_contract_default_terms/, file);
    assert.match(source, /loadCommercialTemplateContext\([^)]*pkg\.id\)/, file);
  }
  const context = read("../src/lib/contracts/commercialTemplateContext.ts");
  assert.match(context, /loadPackageContractTerms\(supabase, packageId\)/);
  // a emissão só ocorre com condições finalizadas
  const issuance = read("../src/lib/contracts/commercialIssuance.ts");
  assert.match(issuance, /!terms \|\| !termsConfirmed/);
  assert.match(read("../src/app/sistema/publicidade/vendas/[id]/contract-actions.ts"), /!terms \|\| !termsConfirmed/);
});

test("validação: limites, texto obrigatório e locação só exigida quando há locação", () => {
  assert.equal(validateContractTerms(OWNER_DEFAULT_TERMS).ok, true);
  const bad = validateContractTerms({ ...OWNER_DEFAULT_TERMS, lateFeePercent: 101, suspensionGraceDays: 31, materialLeadHours: -1, jurisdiction: "  ", monthlyInterestPercent: "x" });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    for (const key of ["lateFeePercent", "suspensionGraceDays", "materialLeadHours", "jurisdiction", "monthlyInterestPercent"]) assert.ok(bad.errors[key], key);
  }
  assert.equal(validateContractTerms({ ...OWNER_DEFAULT_TERMS, lateFeePercent: "1,25" }).ok, true);
  assert.equal(validateContractTerms({ ...OWNER_DEFAULT_TERMS, lateFeePercent: 1.234 }).ok, false);
  const rental = validateContractTerms(OWNER_DEFAULT_TERMS, { rental: true });
  assert.equal(rental.ok, false);
  if (!rental.ok) assert.deepEqual(Object.keys(rental.errors).sort(), ["rentalDeposit", "rentalLateDailyFee", "rentalLogistics"]);
  assert.equal(validateContractTerms({ ...OWNER_DEFAULT_TERMS, rentalDeposit: "Não se aplica", rentalLateDailyFee: "R$ 40,00", rentalLogistics: "Sede" }, { rental: true }).ok, true);
});

test("somente campos pertinentes aos serviços selecionados", () => {
  assert.deepEqual(termsRelevance(["newspaper"], 1), { compensation: false, material: true, rental: false, partialCancellation: false, recurring: true });
  assert.deepEqual(termsRelevance(["equipment_rental"], 1), { compensation: false, material: false, rental: true, partialCancellation: false, recurring: true });
  const mixed = termsRelevance(["led_panel", "website", "newspaper"], 3);
  assert.equal(mixed.compensation, true);
  assert.equal(mixed.partialCancellation, true);
  assert.equal(mixed.rental, false);
  assert.equal(termsRelevance(["package"], 1).partialCancellation, true);
});

test("modelos: usam as condições, 48 horas em vez de dias, sem número comercial fixo e sem encargo com 0%", () => {
  assert.match(TEMPLATES, /prazo_material_horas/);
  assert.doesNotMatch(TEMPLATES, /prazo_material_dias/);
  assert.match(TEMPLATES, /\{\{regra_renovacao\}\}/);
  assert.match(TEMPLATES, /\{\{cancelamento_parcial_pacote\}\}/);
  assert.match(TEMPLATES, /\{\{encargos_inadimplencia\}\}/);
  assert.doesNotMatch(TEMPLATES, /sujeita o CONTRATANTE a \{\{encargos_inadimplencia\}\}/);
  assert.match(TEMPLATES, /não decorre de cobrança cancelada, indevida ou de teste/);
  assert.match(TEMPLATES, /serviços não relacionados ao débito/);
  assert.match(TEMPLATES, /respeitada a legislação aplicável/);
  // permanecem minutas inativas, sem aprovação fictícia
  assert.doesNotMatch(TEMPLATES, /legal_approved_at|record_contract_template_legal_approval\s*\(|set_contract_template_active\s*\(/i);
  assert.equal((TEMPLATES.match(/\n  false\n\)\non conflict \(group_id, version\) do nothing;/g) ?? []).length, 7);
});

test("migration: tabelas com RLS, auditoria, snapshot imutável após a revisão, sem cron, sem tocar contratos, suspensão ou financeiro", () => {
  assert.match(MIGRATION, /alter table public\.commercial_contract_default_terms enable row level security/);
  assert.match(MIGRATION, /alter table public\.commercial_contract_package_terms enable row level security/);
  assert.match(MIGRATION, /policy commercial_default_terms_admin_update[\s\S]*is_active_admin_or_owner\(\)/);
  assert.match(MIGRATION, /revoke all on public\.commercial_contract_package_terms from public, anon, authenticated/);
  assert.match(MIGRATION, /audit_commercial_default_terms/);
  assert.match(MIGRATION, /guard_commercial_package_terms_frozen/);
  assert.match(MIGRATION, /v_pkg\.status <> 'draft'/);
  assert.match(MIGRATION, /formalization = 'waived'/);
  assert.match(MIGRATION, /commercial_contract_documents/);
  assert.match(MIGRATION, /confirmed_at is null\) = \(confirmed_by is null/);
  assert.doesNotMatch(MIGRATION, /cron\.|pg_net|net\.http|schedule\(|notify|altnix_operational|service_binding|receivables|payment_charge|asaas/i);
  assert.doesNotMatch(MIGRATION, /\b(update|delete from)\s+public\.(commercial_contract_packages|commercial_contract_services|commercial_contract_documents|commercial_sales|contract_templates|receivables)/i);
  assert.doesNotMatch(MIGRATION, /drop table|truncate/i);
  // não modifica contratos existentes: só cria tabelas novas
  assert.equal((MIGRATION.match(/create table/g) ?? []).length, 2);
});

test("etapa de revisão: Voltar, Prévia do contrato, Finalizar; dispensa preservada; Finalizar libera o envio à revisão jurídica", () => {
  const review = read("../src/features/comercial/CommercialTermsReview.tsx");
  for (const label of ["Voltar", "Prévia do contrato", "Finalizar"]) assert.match(review, new RegExp(">" + label + "<"));
  for (const topic of ["Contratante", "Contratada", "Valor total", "Vigência", "Pagamento", "Multa por atraso", "Juros mensais", "Tolerância para suspensão", "Aviso prévio", "Entrega do material", "Renovação automática", "Foro", "Compensação por indisponibilidade", "Cancelamento parcial", "Caução", "Diária de atraso", "permuta, comodato ou cortesia"]) {
    assert.ok(review.includes(topic), topic);
  }
  assert.match(review, /r\.rental \?/);
  assert.match(review, /r\.compensation \?/);
  assert.match(review, /r\.partialCancellation \?/);
  assert.match(review, /suspensão e restabelecimento|Suspensão e restabelecimento/i);
  assert.match(review, /Informativo Regional não é suspenso/);
  const panel = read("../src/features/comercial/CommercialContractPreparationPanel.tsx");
  assert.match(panel, /<CommercialTermsReview/);
  assert.match(panel, /termsReview !== null && !termsFinal/);
  assert.match(panel, /isTermVariableKey\(v\.key\)/, "variáveis de condições não são pedidas de novo no modelo");
  const waiver = read("../src/features/comercial/CommercialContractWaiverPanel.tsx");
  assert.match(waiver, /Dispensar contrato/);
  assert.match(waiver, /justificativa/i);
  // a ação grava só via RPC (rascunho), sem gerar contrato, cobrança, envio ou assinatura
  const action = read("../src/app/sistema/publicidade/vendas/[id]/commercial-terms-actions.ts");
  assert.match(action, /commercial_save_package_terms/);
  assert.doesNotMatch(action, /receivables|payment_charge|storage|whatsapp|sendEmail|telegram|commercial_signature|issueCommercial/i);
});

test("tela de configuração: só administrador/proprietário, sem cron, sem alterar a suspensão operacional", () => {
  const page = read("../src/app/sistema/configuracoes/condicoes-contratuais/page.tsx");
  assert.match(page, /is_active_admin_or_owner/);
  const actions = read("../src/app/sistema/configuracoes/condicoes-contratuais/actions.ts");
  assert.match(actions, /requireAdminOrOwner/);
  assert.match(actions, /commercial_contract_default_terms/);
  assert.doesNotMatch(actions, /altnix_configure|financial_grace|service_binding|finance_policy|receivables|cron/i);
  assert.match(read("../src/app/sistema/configuracoes/page.tsx"), /condicoes-contratuais/);
  const settingsPage = read("../src/app/sistema/configuracoes/page.tsx");
  assert.match(settingsPage, /isAdminOrOwner \? <Link[^>]*condicoes-contratuais/);
});

test("suspensão automática: mecanismo existente inalterado (opt-in, por serviço, sem teste/cancelado/não monetário) e sem novos crons", () => {
  const ops = read("../../../supabase/migrations/20261127110057_altnix_service_operational_authorization.sql");
  assert.match(ops, /where b\.enabled and b\.financial_grace_days is not null/);
  assert.match(ops, /s\.service_channel='led_panel'/);
  assert.match(ops, /r\.status is null or r\.status not in \('open','partially_paid','paid'\)/, "título cancelado entra em revisão, nunca suspende");
  assert.match(ops, /x\.commercial_condition not in \('cash','installments'\)/, "permuta, comodato e cortesia não suspendem por inadimplência");
  assert.match(ops, /x\.service_count<>1/, "venda multiproduto não rateia pagamento: não suspende outro serviço");
  assert.match(ops, /decision_origin='manual' and desired<>'ended'/, "suspensão manual nunca é desfeita pelo pagamento");
  const classification = read("../../../supabase/migrations/20261128100000_cron_invoke_only_with_pending_work.sql");
  assert.ok(classification.length > 0);
  // o Informativo Regional (contrato permanente) não é um serviço de venda: não tem vínculo operacional (service_binding)
  assert.doesNotMatch(read("../src/lib/contracts/commercialContractTerms.ts"), /service_binding/);
});

test("decisões finais: cancelamento parcial preserva valores acordados; caução e diária iniciam em R$ 0,00 e são editáveis; suspensão LED só por inadimplência", () => {
  assert.match(OWNER_DEFAULT_TERMS.partialCancellationRule, /preservam-se os valores individuais acordados/);
  // Revisão jurídica (02/12/2026): não remeter a proposta externa não incorporada ao instrumento.
  assert.match(OWNER_DEFAULT_TERMS.partialCancellationRule, /salvo condição específica expressamente prevista neste contrato/);
  assert.doesNotMatch(OWNER_DEFAULT_TERMS.partialCancellationRule, /proposta/);
  assert.match(MIGRATION, /preservam-se os valores individuais acordados/);
  const review = read("../src/features/comercial/CommercialTermsReview.tsx");
  assert.match(review, /rentalDeposit: t\.rentalDeposit \?\? "R\$ 0,00"/);
  assert.match(review, /rentalLateDailyFee: t\.rentalLateDailyFee \?\? "R\$ 0,00"/);
  assert.match(review, /field\("rentalDeposit"/);
  // mecanismo existente reaproveitado: política padrão, modo por serviço e notificações; nada novo criado
  const alloc = read("../../../supabase/migrations/20261127200000_purchase_billing_allocation_restructuring.sql");
  assert.match(alloc, /altnix_configure_finance_default/);
  assert.match(alloc, /altnix_configure_service_finance_mode/);
  const notif = read("../../../supabase/migrations/20261127170000_customer_notification_dispatch.sql");
  assert.match(notif, /service_suspended/);
  assert.match(notif, /service_restored/);
  assert.doesNotMatch(MIGRATION, /altnix_operational|cron\.|financial_grace_days/);
});
