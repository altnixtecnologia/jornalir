import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { resolveTemplateVariables } from "@ir/core";
import type { Client } from "@ir/types";
import { CONTRACTOR_FIELDS, missingCommercialLegalParties } from "../src/lib/contracts/commercialPartyRequirements";
import { qualifyCommercialClient } from "../src/lib/contracts/commercialQualification";
import { buildCommercialContractPreview, type CommercialServiceForPreview } from "../src/lib/contracts/commercialContractPreview";
import { renderCommercialLegalDraft } from "../src/lib/contracts/commercialLegalDraft";
import { buildContractorProfile } from "../src/lib/contracts/contractorProfile";
import { commercialDocumentSections, commercialNumberedClauses, commercialPredefinedVariables, isRentalOnly } from "../src/lib/contracts/commercialTemplateVariables";
import { BODY_SIZE, buildContractTemplatePdf, lineStyle } from "../src/lib/contracts/contractTemplatePdf";
import {
  OWNER_DEFAULT_TERMS, TERMS_POLICY, validateContractTerms, type ContractTerms,
} from "../src/lib/contracts/commercialContractTerms";
import {
  checkOfficialTemplate, contentSha256, servicesMatchSaleAmount, templateCategoryAllowed,
} from "../src/lib/contracts/officialTemplateGate";

const dir = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(resolve(dir, rel), "utf8").replace(/\r\n/g, "\n");
const V3 = read("../../../supabase/migrations/20261202100000_contract_templates_v3_legal_review.sql");
const V2 = read("../../../supabase/migrations/20261130110000_commercial_contract_templates_v2.sql");

type Variable = { key: string; label: string; required: boolean };
interface Parsed { id: string; groupId: string; version: number; title: string; category: string; content: string; variables: Variable[] }
function parse(sql: string): Parsed[] {
  const re = /values \(\n\s*'([0-9a-f-]{36})', '([0-9a-f-]{36})', (\d+),\n\s*'((?:[^']|'')*)',\n\s*'(?:[^']|'')*',\n\s*'([a-z_]+)',\n\s*'(?:commercial|institutional)',\n\s*\$content\$([\s\S]*?)\$content\$,\n\s*'(\[[\s\S]*?\])'::jsonb,\n\s*false\n\)/g;
  const out: Parsed[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    out.push({ id: m[1], groupId: m[2], version: Number(m[3]), title: m[4].replace(/''/g, "'"), category: m[5], content: m[6], variables: JSON.parse(m[7].replace(/''/g, "'")) });
  }
  return out;
}
const v3 = parse(V3);
const v2 = parse(V2);
const byCat = (c: string): Parsed => v3.find((t) => t.category === c)!;
const ALL = ["assinaturas", "commercial_combined", "commercial_equipment_rental", "commercial_generic", "commercial_led_panel", "commercial_newspaper", "commercial_website"];
const PUBLICITY = ["commercial_newspaper", "commercial_website", "commercial_led_panel", "commercial_combined", "commercial_generic"];

// ------------------------------------------------------------------ estrutura e versionamento
test("sete novas versões (v3 dos seis + v2 do genérico) na MESMA família das anteriores; nada aprovado ou ativado", () => {
  assert.deepEqual(v3.map((t) => t.category).sort(), ALL);
  for (const t of v3) {
    const previous = v2.find((p) => p.category === t.category)!;
    assert.equal(t.groupId, previous.groupId, "mesma família: " + t.category);
    assert.equal(t.version, previous.version + 1, "próxima versão: " + t.category);
    assert.notEqual(t.id, previous.id);
  }
  assert.equal((V3.match(/\n {2}false\n\)\non conflict \(group_id, version\) do nothing;/g) ?? []).length, 7);
  assert.doesNotMatch(V3, /record_contract_template_legal_approval\s*\(|set_contract_template_active\s*\(|set_contract_template_test_mode\s*\(/i);
  assert.doesNotMatch(V3, /\bdelete from public\.contract_templates|\bdrop table|\btruncate\b/i);
  // migrations históricas intactas: a v2 continua com o texto anterior (inclusive o aviso de minuta)
  for (const t of v2) assert.match(t.content, /MINUTA PARA REVISÃO JURÍDICA/);
});

test("texto definitivo: sem avisos de minuta, sem informação interna, títulos limpos", () => {
  for (const t of v3) {
    assert.doesNotMatch(t.content + t.title, /MINUTA|NÃO ASSINAR|NÃO É CONTRATO VÁLIDO/i, t.category);
    assert.doesNotMatch(t.content, /cobrança(s)? de teste|de teste|versionad|módulo|proposta comercial|Justificativa/i, t.category);
    assert.doesNotMatch(t.content, /\{\{data\.hoje\}\}/, t.category + ": data deve ser a da assinatura eletrônica");
    assert.match(t.content, /conforme o registro da assinatura eletrônica/);
  }
});

test("variáveis: toda declarada é usada; todo marcador é declarado ou automático", () => {
  const AUTO = new Set([
    "cliente.nome", "cliente.cpf_cnpj", "cliente.endereco", "cliente.representante", "cliente.contato", "cliente.qualificacao",
    "cliente.representante_cpf", "cliente.documento", "contrato.numero", "contrato.referencia", "contrato.objeto", "contrato.valor",
    "contrato.vigencia_inicio", "contrato.vigencia_fim", "venda.referencia", "venda.valor", "venda.vigencia", "venda.descricao",
    "servicos.clausulas", "servicos.resumo", "pagamento.condicao", "pagamento.vencimentos",
    "contratada.razao_social", "contratada.cnpj", "contratada.endereco", "contratada.representante",
  ]);
  for (const t of v3) {
    const used = new Set([...t.content.matchAll(/\{\{([a-z_.]+)\}\}/g)].map((m) => m[1]));
    for (const v of t.variables) assert.ok(used.has(v.key), `${t.category}: ${v.key} declarada e não usada`);
    const declared = new Set(t.variables.map((v) => v.key));
    for (const key of used) assert.ok(declared.has(key) || AUTO.has(key), `${t.category}: ${key} sem origem`);
    if (t.category !== "assinaturas") {
      assert.deepEqual(missingCommercialLegalParties(t.content, [...declared]), [], t.category);
      assert.ok(used.has("cliente.qualificacao") && used.has("servicos.clausulas"), t.category);
    }
  }
  // site: nenhuma métrica "acordada" inventada
  assert.ok(!byCat("commercial_website").variables.some((v) => v.key === "metricas_acordadas"));
});

test("nenhum número comercial fixo: multa, juros, prazos e valores só por variável (citações legais à parte)", () => {
  for (const t of v3) {
    const stripped = t.content
      .replace(/\{\{[^}]+\}\}/g, "")
      .replace(/(Lei|Medida Provisória) nº [\d.\-/]+/g, "")
      .replace(/arts?\. [\d,º ºe-]+(, (§|inciso) [^,.;]+)?/g, "")
      .replace(/7 \(sete\) dias/g, "")
      .replace(/^\s*\d+(\.\d+)*\.? /gm, "");
    assert.doesNotMatch(stripped, /\d+\s*%|\bR\$\s*\d|\d+\s*(dias|horas)|multa de|juros de/i, t.category);
  }
});

// ------------------------------------------------------------------ cláusulas exigidas pela revisão
test("cláusulas gerais em todos os modelos: arrependimento CDC, comunicações, tributos, nulidade, tolerância, LGPD, assinatura eletrônica, foro do consumidor", () => {
  for (const t of v3) {
    const c = t.content;
    assert.match(c, /arrependimento[\s\S]*arts\. 2º e 29 da Lei nº 8\.078\/1990[\s\S]*pode incluir pessoa jurídica[\s\S]*7 \(sete\) dias[\s\S]*art\. 49/, t.category);
    assert.match(c, /e-mail e pelo número de WhatsApp informados no cadastro[\s\S]*confirmação de entrega ou de leitura/, t.category);
    assert.match(c, /tributos de que for contribuinte ou responsável/, t.category);
    assert.match(c, /invalidade ou a ineficácia de qualquer cláusula não afeta as demais/, t.category);
    assert.match(c, /não implica novação, renúncia ou alteração/, t.category);
    assert.match(c, /Lei nº 13\.709\/2018 \(LGPD\)/, t.category);
    assert.match(c, /plataforma de assinatura própria[\s\S]*SHA-256[\s\S]*página de verificação[\s\S]*não é certificado digital ICP-Brasil[\s\S]*art\. 784 do Código de Processo Civil, e não é presumida/, t.category);
    assert.match(c, /ressalvados o direito do (CONTRATANTE|LOCATÁRIO) consumidor de propor ação no foro de seu domicílio \(art\. 101, I/, t.category);
    assert.match(c, /Nada neste contrato exclui ou limita direitos assegurados/, t.category);
    assert.match(c, /Propostas, orçamentos e entendimentos anteriores não o integram, salvo se expressamente transcritos/, t.category);
    assert.doesNotMatch(c, /danos diretos comprovadamente/, t.category + ": limitação indiscriminada de responsabilidade");
  }
  // 03/12/2026: o Anexo Operacional existe só na contratação combinada; nos demais, nenhuma referência a ele.
  assert.match(byCat("commercial_combined").content, /Havendo divergência entre o corpo deste contrato e o Anexo Operacional, prevalece este contrato, salvo quando o Anexo for mais favorável/);
  assert.match(byCat("commercial_combined").content, /detalhados no Anexo Operacional/);
  for (const t of v3.filter((x) => x.category !== "commercial_combined")) {
    assert.doesNotMatch(t.content, /Anexo/, t.category + ": referência a anexo inexistente");
    assert.match(t.content, /Este instrumento reúne todas as condições ajustadas/, t.category);
  }
});

test("publicidade (impresso, site, LED, combinado, genérico): recusa fundamentada, autorização limitada, direitos, identificação, eleitoral, sem garantia de resultado", () => {
  for (const cat of PUBLICITY) {
    const c = byCat(cat).content;
    assert.match(c, /recusar ou retirar, mediante comunicação fundamentada/, cat);
    assert.match(c, /de forma não exclusiva e limitada ao objeto e ao período deste contrato/, cat);
    assert.match(c, /titular ou licenciado dos direitos autorais[\s\S]*uso de imagem/, cat);
    assert.match(c, /sem cobrança por serviço não executado/, cat);
    assert.match(c, /identificável como publicidade \(art\. 36/, cat);
    assert.match(c, /Lei nº 9\.504\/1997/, cat);
    assert.match(c, /não garante resultados comerciais, vendas, alcance, audiência ou conversões/, cat);
    assert.match(c, /\{\{prazo_material_horas\}\} horas/, cat);
  }
  for (const cat of ["commercial_newspaper", "commercial_website", "commercial_led_panel", "commercial_combined", "commercial_generic"]) {
    // 30/11/2026: cancelamento de veiculação avulsa sem prazo nem penalidade unilateral (pendente de definição comercial/jurídica).
    assert.match(byCat(cat).content, /cancelamento de veiculação única ainda não realizada observará o que as partes ajustarem por escrito/, cat);
    assert.doesNotMatch(byCat(cat).content, /cancelada pelo CONTRATANTE, por escrito, até o prazo/, cat);
  }
  assert.match(byCat("commercial_newspaper").content, /ERRO DE PUBLICAÇÃO[\s\S]*republicação sem custo[\s\S]*abatimento proporcional/);
  const site = byCat("commercial_website").content;
  assert.match(site, /Google Analytics 4/);
  assert.match(site, /não mede impressões, cliques ou conversões específicas do anúncio/);
  const led = byCat("commercial_led_panel").content;
  assert.match(led, /autorizações, licenças e cadastros exigidos pela legislação[\s\S]*publicidade exterior/);
  assert.match(led, /não interrompe o funcionamento do painel nem a veiculação de outros anunciantes/);
  assert.match(led, /executada automaticamente pelo sistema de gestão no dia seguinte ao término da tolerância, somente se o débito do próprio serviço permanecer vencido/);
  assert.match(byCat("commercial_combined").content, /\{\{cancelamento_parcial_pacote\}\}/);
  assert.match(byCat("commercial_generic").content, /plataformas de terceiros[\s\S]*permanece responsável pelas falhas próprias/);
});

test("suspensão: só o serviço da cobrança vencida, com aviso prévio, restabelecida após regularização; destacada; assinatura só manual", () => {
  for (const t of v3.filter((x) => x.category !== "commercial_equipment_rental" && x.category !== "assinaturas")) {
    assert.match(t.content, /\*\*4\.2 Persistindo o atraso[\s\S]*\{\{tolerancia_inadimplencia_dias\}\} dias corridos[\s\S]*precedida de aviso/, t.category);
    assert.match(t.content, /Cobranças canceladas, indevidas ou sem vínculo comprovado com o serviço não autorizam a suspensão/, t.category);
    assert.match(t.content, /Confirmada a regularização do pagamento/, t.category);
  }
  const s = byCat("assinaturas").content;
  assert.match(s, /\*\*4\.2 O atraso no pagamento não suspende automaticamente a entrega/);
  assert.match(s, /somente por decisão expressa \(sem suspensão automática\) e mediante aviso prévio/);
  assert.match(s, /negociação em andamento ou pagamentos parciais acordados, a entrega poderá ser mantida/);
  assert.match(s, /não cancela a assinatura/);
});

test("reajuste facultativo, nunca automático e sem percentual fixo, em todos os modelos", () => {
  for (const t of v3) {
    assert.match(t.content, /Eventual reajuste é facultativo, não é automático e somente se aplica mediante acordo escrito/, t.category);
    assert.doesNotMatch(t.content, /reajust[^.]*\d+([,.]\d+)? ?%/i, t.category);
  }
});

test("assinatura do jornal: qualificação completa, contratada pelos Dados da empresa, periodicidade manual, sem decidir prorrogação", () => {
  const s = byCat("assinaturas");
  assert.match(s.content, /CONTRATANTE: \{\{cliente\.qualificacao\}\}/);
  assert.match(s.content, /CONTRATADA: \{\{contratada\.razao_social\}\}, CNPJ \{\{contratada\.cnpj\}\}/);
  assert.ok(s.variables.some((v) => v.key === "periodicidade_entrega" && v.required));
  assert.match(s.content, /Durante a suspensão não haverá entrega de exemplares/);
  assert.doesNotMatch(s.content, /prorroga/i, "decisão sobre prorrogação fica para revisão comercial/jurídica");
  assert.match(s.content, /sem multa, com a devolução proporcional/);
});

test("locação: LOCADORA/LOCATÁRIO, obrigações, sublocação, vistoria, desgaste natural, devolução sem retomada coercitiva, caução e diária", () => {
  const r = byCat("commercial_equipment_rental").content;
  assert.doesNotMatch(r.replace(/\{\{contratada\.[a-z_]+\}\}/g, ""), /CONTRATANTE|CONTRATADA|serviços executados/);
  assert.match(r, /LOCATÁRIO: \{\{cliente\.qualificacao\}\}/);
  assert.match(r, /condições adequadas de funcionamento/);
  assert.match(r, /manutenção decorrente do desgaste natural/);
  assert.match(r, /somente na finalidade contratada/);
  assert.match(r, /\*\*7\.2 Não sublocar, ceder, emprestar ou transferir/);
  assert.match(r, /termo de vistoria/);
  assert.match(r, /ressalvado o desgaste natural do uso regular/);
  assert.match(r, /caso fortuito ou força maior a que não tenha dado causa/);
  assert.match(r, /vedada a retomada dos equipamentos sem o consentimento do LOCATÁRIO ou ordem judicial/);
  // 30/11/2026: devolução da caução em até 10 dias úteis após devolução e vistoria (decisão do proprietário).
  assert.match(r, /\{\{valor_caucao\}\}[\s\S]*restituída ao LOCATÁRIO em até 10 \(dez\) dias úteis contados da devolução dos equipamentos e da conclusão da vistoria, deduzidos somente os valores de danos comprovados/);
  assert.match(r, /\*\*10\.2 \{\{clausula_diaria_atraso\}\}\*\*/);
  // 3.5: encargos da locação sem remeter a suspensão (a locação não tem cláusula de suspensão)
  assert.match(r, /3\.5 \{\{encargos_atraso_locacao\}\}/);
  assert.doesNotMatch(r, /\{\{encargos_inadimplencia\}\}|\{\{tolerancia_inadimplencia_dias\}\}/);
  assert.match(r, /\{\{logistica_retirada_entrega\}\}/);
});

// ------------------------------------------------------------------ preenchimento e documento definitivo
const client = (kind: "company" | "individual"): Client => ({
  id: "c1", kind, status: "active", internalReference: "CLI-1",
  ...(kind === "company"
    ? { companyName: "Padaria Teste Ltda", cnpj: "12345678000195", responsibleName: "Maria Responsável", responsibleCpf: "52998224725" }
    : { fullName: "João da Silva", cpf: "52998224725" }),
  address: { street: "Rua A", number: "10", neighborhood: "Centro", city: "Cidade", state: "SC", zip: "88888000" },
} as unknown as Client);
const contractor = buildContractorProfile(
  { legal_name: "Empresa Editora Ltda", trade_name: null, cnpj: "98765432000110", address_street: "Av Central", address_number: "100", address_complement: null, address_district: "Centro", address_city: "Cidade", address_state: "SC", address_zip: "88000000", email: null, phone: null } as never,
  [{ id: "r1", full_name: "Diretor Teste", cpf: "52998224725", role_title: "Diretor", nationality: "brasileiro", representation_rule: "individual", powers_description: "Plenos poderes de administração", powers_valid_from: null, powers_valid_until: null, is_default: true, active: true } as never],
  "2026-12-02",
);
const entries = (channels: string[], totals?: number[]): Array<CommercialServiceForPreview & { id: string }> => channels.map((channel, index) => ({
  id: "s" + index, item_ordinal: index, service_title: "Serviço " + channel, service_channel: channel,
  source_snapshot: { quantity: totals ? 3 : 1, unitPrice: 500, totalAmount: totals?.[index] ?? 500, serviceChannel: channel },
  starts_on: "2026-12-01", ends_on: "2027-02-28", service_location: "Praça Central", service_scope: "Veiculação conforme a cláusula 2", execution_conditions: null,
}));
// Os modelos v3 foram homologados com as condições de 02/12 (sem renovação automática, aviso de 30 dias).
const terms: ContractTerms = { ...OWNER_DEFAULT_TERMS, autoRenewal: false, cancellationNoticeDays: 30, rentalDeposit: "R$ 0,00", rentalLateDailyFee: "R$ 0,00", rentalLogistics: "Retirada e devolução na sede da LOCADORA, em horário comercial." };
const plan = (amount: number) => [{ installment: 1, dueDate: "2026-12-10", amount: amount / 2 }, { installment: 2, dueDate: "2027-01-10", amount: amount / 2 }];

function renderCommercial(t: Parsed, opts: { kind?: "company" | "individual"; condition?: string; final?: boolean; terms?: ContractTerms } = {}) {
  const qual = qualifyCommercialClient(client(opts.kind ?? "company"));
  const mode: "combined" | "separate" = t.category === "commercial_combined" ? "combined" : "separate";
  const channel = t.category === "commercial_generic" ? "social_media" : t.category.replace("commercial_", "");
  const list = entries(mode === "combined" ? ["led_panel", "newspaper", "website"] : [channel]);
  const amount = list.length * 500;
  const condition = opts.condition ?? "installments";
  const preview = buildCommercialContractPreview({ reference: "VD-2026-777", clientName: qual.variables["cliente.nome"], amount, mode, services: list }, { forLegalInstrument: opts.final !== false });
  const variables = commercialPredefinedVariables({
    qualification: qual.variables, contractor, mode, entries: list, docIndex: 0, terms: opts.terms ?? terms,
    sale: { description: "Campanha de verão", commercialCondition: condition, installmentsCount: 2, amount },
    schedule: condition === "installments" ? plan(amount) : condition === "cash" ? [{ installment: 1, dueDate: "2026-12-10", amount }] : [],
  });
  return renderCommercialLegalDraft({
    templateText: t.content, reference: "VD-2026-777", clientName: qual.variables["cliente.nome"],
    totalPrice: amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }), document: preview.documents[0],
    qualification: variables, numberedClauses: commercialNumberedClauses(mode, list, 0, opts.terms ?? terms), values: {},
    requiredVariables: [...t.variables, ...CONTRACTOR_FIELDS.map((key) => ({ key, label: key, required: true }))],
    final: opts.final !== false,
  });
}

test("seis modelos comerciais: preenchimento completo (PJ e PF), sem pendência e sem aviso de minuta no definitivo", () => {
  for (const t of v3.filter((x) => x.category !== "assinaturas")) {
    for (const kind of ["company", "individual"] as const) {
      const r = renderCommercial(t, { kind });
      assert.deepEqual(r.missing, [], `${t.category}/${kind}`);
      assert.ok(!r.text.includes("{{"), t.category);
      assert.doesNotMatch(r.text, /MINUTA|NÃO ASSINAR|NÃO É CONTRATO VÁLIDO|CONFERÊNCIA — SEM VALIDADE/i, `${t.category}: aviso de minuta no definitivo`);
      assert.match(r.text, /Empresa Editora Ltda/);
      assert.match(r.text, kind === "company" ? /Padaria Teste Ltda — CNPJ 12\.345\.678\/0001-95 — Rua A, 10, Centro, Cidade, SC, CEP 88888-000 — Representante: Maria Responsável, CPF 529\.982\.247-25/ : /João da Silva/);
      assert.match(r.text, /ANEXO OPERACIONAL/);
      assert.match(r.text, /O atraso no pagamento não gera multa nem juros de mora/, "padrão 0%/0%");
      assert.match(r.text, /Fica eleito o foro de Santa Rosa do Sul – SC/);
      assert.match(r.text, /Não há renovação automática/);
      assert.doesNotMatch(r.text, /Canal\/modalidade: [a-z_]+|proposta original|Justificativa/);
    }
  }
  // prévia de conferência (não definitiva) continua com o aviso
  const preview = renderCommercial(byCat("commercial_newspaper"), { final: false });
  assert.match(preview.text, /MINUTA PARA CONFERÊNCIA JURÍDICA — NÃO ASSINAR/);
});

test("condições alternativas: encargos máximos, à vista, permuta, cortesia; prazos acordados aparecem no texto", () => {
  const news = byCat("commercial_newspaper");
  const max = renderCommercial(news, { terms: { ...terms, lateFeePercent: 2, monthlyInterestPercent: 1, suspensionGraceDays: 5, cancellationNoticeDays: 15, materialLeadHours: 72 } });
  assert.match(max.text, /multa de 2% sobre o valor em atraso e juros de 1% ao mês/);
  assert.match(max.text, /por mais de 5 dias/);
  assert.match(max.text, /15 dias de antecedência/);
  assert.match(max.text, /72 horas/);
  assert.match(renderCommercial(news, { condition: "cash" }).text, /Pagamento à vista, no valor total de R\$\s?500,00/);
  const trade = renderCommercial(news, { condition: "trade" });
  assert.match(trade.text, /Contraprestação por permuta[\s\S]*Não se aplica: não há cobrança em dinheiro/);
  assert.match(renderCommercial(news, { condition: "courtesy" }).text, /Cortesia \(sem custo para o CONTRATANTE\)/);
});

test("locação gerada: LOCADORA/LOCATÁRIO; caução; sem diária acordada o contrato informa que não há essa cobrança", () => {
  const r = renderCommercial(byCat("commercial_equipment_rental"));
  assert.deepEqual(r.missing, []);
  assert.match(r.text, /2\. EQUIPAMENTOS LOCADOS/);
  assert.match(r.text, /Valor total deste item/);
  assert.match(r.text, /Período de locação: 01\/12\/2026 a 28\/02\/2027/);
  assert.match(r.text, /ITEM LOCADO 1/);
  assert.match(r.text, /Locatário: Padaria Teste Ltda/);
  assert.match(r.text, /Caução: R\$ 0,00/);
  assert.doesNotMatch(r.text, /R\$ 0,00 por dia/);
  assert.match(r.text, /10\.2 Não há cobrança de diária por atraso na devolução dos equipamentos; aplica-se o disposto na cláusula 10\.3\./);
  assert.match(r.text, /3\.5 O atraso no pagamento não gera multa nem juros de mora\.\n/);
  assert.doesNotMatch(r.text, /suspensão prevista nesta cláusula/);
  const paid = renderCommercial(byCat("commercial_equipment_rental"), { terms: { ...terms, rentalLateDailyFee: "R$ 40,00" } });
  assert.match(paid.text, /10\.2 A devolução fora do prazo gera a cobrança de R\$ 40,00 por dia de atraso/);
  assert.ok(isRentalOnly([{ service_channel: "equipment_rental" }]));
  assert.ok(!isRentalOnly([{ service_channel: "equipment_rental" }, { service_channel: "led_panel" }]));
});

test("valores coincidentes: cláusula 2 usa o total da venda (sem arredondar unitário) e bate com o Anexo; soma diferente bloqueia", () => {
  const list = entries(["newspaper"], [100]); // 3 unidades por R$ 100,00 → unitário 33,33
  const clauses = commercialNumberedClauses("separate", list, 0, terms)!;
  assert.match(clauses, /Valor total deste serviço: R\$\s?100,00/);
  assert.match(clauses, /o valor total prevalece sobre o unitário arredondado/);
  const annex = buildCommercialContractPreview({ reference: "VD", clientName: "X", amount: 100, mode: "separate", services: list }, { forLegalInstrument: true });
  assert.match(annex.documents[0].text, /Valor total negociado: R\$\s?100,00/);
  assert.ok(servicesMatchSaleAmount(100, [100]));
  assert.ok(servicesMatchSaleAmount(1500, [600, 500, 400]));
  assert.ok(!servicesMatchSaleAmount(1500, [600, 500, 399.99]));
});

test("PDF definitivo: corpo em 12 pt, cláusulas destacadas sem asteriscos, rodapé sem versão, paginação; rótulos da locação", async () => {
  assert.equal(BODY_SIZE, 12);
  assert.deepEqual(lineStyle("**4.2 Texto limitativo.**"), { text: "4.2 Texto limitativo.", emphasis: true });
  assert.equal(lineStyle("4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO").emphasis, true);
  assert.equal(lineStyle("4.1 O atraso no pagamento não gera multa.").emphasis, false);
  for (const t of v3.filter((x) => x.category !== "assinaturas")) {
    const r = renderCommercial(t);
    const pdf = await buildContractTemplatePdf({
      title: t.title, content: r.text, contractReference: "VD-2026-777", templateTitle: t.title, templateVersion: t.version,
      generatedAt: "2026-12-02T12:00:00.000Z",
      parties: { contractor: contractor.headerLines, contractee: ["Padaria Teste Ltda"], ...(t.category === "commercial_equipment_rental" ? { contractorLabel: "LOCADORA", contracteeLabel: "LOCATÁRIO" } : {}) },
    });
    const doc = await PDFDocument.load(pdf);
    assert.ok(doc.getPageCount() >= 3, `${t.category}: ${doc.getPageCount()} páginas`);
    const { text, bodySizes } = await extractPdf(pdf);
    assert.doesNotMatch(text, /\*\*/, "marcadores de destaque não são impressos");
    assert.doesNotMatch(text, /modelo "|v\d+ ?$|MINUTA/m, "rodapé sem versão de software e sem aviso de minuta");
    assert.match(text, new RegExp(`Página 1 de ${doc.getPageCount()}`));
    assert.ok(Math.min(...bodySizes) >= 12, `${t.category}: corpo com fonte menor que 12 (${Math.min(...bodySizes)})`);
    if (t.category === "commercial_equipment_rental") assert.match(text, /LOCADORA[\s\S]*LOCATÁRIO/);
  }
});

/** Texto e tamanhos de fonte do CORPO (exclui cabeçalho/rodapé de identificação) via pdf.js, sem avaliar código. */
async function extractPdf(bytes: Uint8Array): Promise<{ text: string; bodySizes: number[] }> {
  const { createRequire } = await import("node:module");
  const pdfjs = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.js") as { getDocument: (o: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str: string; transform: number[] }> }> }> }> } };
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true }).promise;
  let text = "";
  const bodySizes: number[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const content = await (await doc.getPage(n)).getTextContent();
    for (const item of content.items) {
      text += item.str + "\n";
      const y = item.transform[5];
      const size = Math.round(Math.hypot(item.transform[0], item.transform[1]) * 10) / 10;
      if (item.str.trim() && y > 90 && y < 760) bodySizes.push(size); // corpo do contrato (entre cabeçalho e rodapé)
    }
  }
  return { text, bodySizes };
}

// ------------------------------------------------------------------ política, trava oficial e institucional
test("política de encargos: multa até 2%, juros até 1% ao mês, renovação automática liberada em 16/12/2026; leitura de snapshot antigo sem retroatividade", () => {
  const base = { ...OWNER_DEFAULT_TERMS };
  assert.equal(TERMS_POLICY.maxLateFeePercent, 2);
  assert.equal(TERMS_POLICY.maxMonthlyInterestPercent, 1);
  assert.ok(validateContractTerms({ ...base, lateFeePercent: 2, monthlyInterestPercent: 1 }).ok);
  const over = validateContractTerms({ ...base, lateFeePercent: 2.01, monthlyInterestPercent: 1.5 });
  assert.ok(!over.ok && over.errors.lateFeePercent && over.errors.monthlyInterestPercent);
  assert.ok(validateContractTerms({ ...base, autoRenewal: true }).ok, "renovação automática por prazo indeterminado liberada");
  assert.ok(validateContractTerms({ ...base, autoRenewal: true, cancellationNoticeDays: 0 }).ok, "aviso prévio de 0 dia é válido");
  assert.ok(validateContractTerms({ ...base, lateFeePercent: 10, autoRenewal: true }, undefined, { policy: false }).ok, "snapshot antigo continua legível");
  const ui = read("../src/features/comercial/CommercialTermsReview.tsx") + read("../src/features/configuracoes/ContractDefaultTermsForm.tsx");
  assert.equal((ui.match(/validateContractTerms\(/g) ?? []).length, 2, "interface valida antes de enviar");
  assert.equal((ui.match(/<option value="yes" disabled>/g) ?? []).length, 0, "opção de renovação automática habilitada");
  const store = read("../src/lib/contracts/commercialContractTermsStore.ts");
  assert.match(store, /validateContractTerms\(raw\.terms, undefined, \{ policy: false \}\)/);
});

test("modelo oficial: só versão ativa, aprovada e com texto idêntico ao aprovado; genérico nunca substitui modelo próprio", () => {
  const content = "Texto aprovado";
  const ok = { id: "t", title: "Modelo", version: 3, active: true, content, document_mode: "text", legal_approved_at: "2026-12-02", legal_approval_content_sha256: contentSha256(content) };
  assert.deepEqual(checkOfficialTemplate(ok), { ok: true });
  assert.equal(contentSha256(content), createHash("sha256").update(content, "utf8").digest("hex"));
  for (const bad of [{ active: false }, { legal_approved_at: null }, { legal_approval_content_sha256: "0".repeat(64) }, { document_mode: "fixed_pdf" }]) {
    assert.equal(checkOfficialTemplate({ ...ok, ...bad }).ok, false, JSON.stringify(bad));
  }
  assert.ok(templateCategoryAllowed({ mode: "separate", channel: "newspaper", category: "commercial_newspaper" }));
  for (const channel of ["newspaper", "website", "led_panel", "equipment_rental"]) {
    assert.ok(!templateCategoryAllowed({ mode: "separate", channel, category: "commercial_generic" }), channel);
  }
  assert.ok(templateCategoryAllowed({ mode: "separate", channel: "social_media", category: "commercial_generic" }));
  assert.ok(!templateCategoryAllowed({ mode: "combined", channel: "combined", category: "commercial_generic" }));
  const issuance = read("../src/lib/contracts/commercialIssuance.ts");
  assert.doesNotMatch(issuance, /row\.version>model\.version/, "a versão mais recente não é critério de oficialidade");
  assert.match(issuance, /servicesMatchSaleAmount\(sale\.amount, serviceTotals\)/);
  const institutional = read("../src/app/sistema/financeiro/contratos/template-generation-actions.ts");
  assert.match(institutional, /checkOfficialTemplate\(\{/);
  assert.match(institutional, /template\.modality === "commercial"/);
  assert.match(institutional, /unresolvedPlaceholders\(finalContent\)/);
});

test("institucional: qualificação completa exigida (empresa sem CPF do representante bloqueia), contratada pelos Dados da empresa", () => {
  const s = byCat("assinaturas");
  const contract = { contractNumber: "1", reference: "ASS-1", object: "Assinatura anual do jornal impresso", contractedAmount: 240, startsAt: "2026-12-01", endsAt: "2027-11-30" };
  const values = {
    periodicidade_entrega: "Semanal, 1 exemplar por edição", forma_pagamento: "Pix mensal", condicao_renovacao: "Não há renovação automática.",
    aviso_rescisao_dias: "30", encargos_inadimplencia: "O atraso no pagamento não gera multa nem juros de mora.", tolerancia_inadimplencia_dias: "10",
    comarca_foro: "Santa Rosa do Sul – SC", ...contractor.variables,
  };
  const ok = resolveTemplateVariables({ content: s.content, variables: s.variables, client: client("company"), contract, customValues: values, generatedAt: new Date("2026-12-02") });
  assert.deepEqual(ok.missingRequired, []);
  assert.match(ok.fieldValues["cliente.qualificacao"], /Padaria Teste Ltda — CNPJ 12\.345\.678\/0001-95 — .* — neste ato representada por Maria Responsável, CPF 529\.982\.247-25/);
  const incomplete = { ...client("company"), responsibleCpf: undefined } as unknown as Client;
  const blocked = resolveTemplateVariables({ content: s.content, variables: s.variables, client: incomplete, contract, customValues: values, generatedAt: new Date() });
  assert.ok(blocked.missingRequired.some((v) => v.key === "cliente.qualificacao"));
  // modelo sem a chave nova não é afetado (contratos administrativos preservados)
  const legacy = resolveTemplateVariables({ content: "Contrato {{cliente.nome}}", variables: [], client: incomplete, contract, customValues: {}, generatedAt: new Date() });
  assert.deepEqual(legacy.missingRequired, []);
});

test("01/12/2026: assinatura do jornal sem tolerância herdada do LED, suspensão manual; dados da CONTRATADA declarados", () => {
  const a = byCat("assinaturas");
  assert.doesNotMatch(a.content, /tolerancia_inadimplencia_dias|dias corridos/);
  assert.match(a.content, /somente por decisão expressa \(sem suspensão automática\)/);
  assert.ok(!a.variables.some((v) => v.key === "tolerancia_inadimplencia_dias"));
  for (const key of ["contratada.razao_social", "contratada.cnpj", "contratada.endereco", "contratada.representante"]) {
    assert.ok(a.variables.some((v) => v.key === key), `assinatura declara ${key}`);
  }
});

test("01/12/2026: combinada explicita que suspensão e restabelecimento automáticos valem só para painel LED", () => {
  const c = byCat("commercial_combined").content;
  assert.match(c, /4\.6 A suspensão e o restabelecimento automáticos aplicam-se exclusivamente aos serviços de painel LED/);
  assert.match(c, /Nos demais serviços deste contrato não há suspensão nem restabelecimento automáticos/);
  for (const other of ["commercial_newspaper", "commercial_website", "commercial_generic"]) {
    assert.doesNotMatch(byCat(other).content, /automaticamente pelo sistema de gestão/, other);
  }
});
test("01/12/2026: sem Anexo, nada se perde — local e condições adicionais negociadas aparecem na cláusula 2 e no Anexo da combinada", () => {
  const withConditions = entries(["led_panel"]).map((e) => ({ ...e, execution_conditions: "Exibição extra aos domingos sem custo adicional" }));
  const single = commercialDocumentSections(byCat("commercial_led_panel").content, "separate", withConditions, 0, terms, "VD-2026-777");
  assert.equal(single.annex, null);
  assert.match(single.numberedClauses, /Entrega\/veiculação: Local: Praça Central/);
  assert.match(single.numberedClauses, /Condições adicionais negociadas: Exibição extra aos domingos sem custo adicional/);
  const combined = commercialDocumentSections(byCat("commercial_combined").content, "combined",
    entries(["led_panel", "newspaper"]).map((e, i) => ({ ...e, execution_conditions: i === 1 ? "Página ímpar" : null })), 0, terms, "VD-2026-777");
  assert.match(combined.annex ?? "", /Condições adicionais negociadas: Página ímpar/);
  // versões anteriores (sem seções novas): mesma linha única de entrega de antes
  assert.match(commercialNumberedClauses("separate", withConditions, 0, terms), /Entrega\/veiculação: Local: Praça Central\. Exibição extra aos domingos sem custo adicional/);
});