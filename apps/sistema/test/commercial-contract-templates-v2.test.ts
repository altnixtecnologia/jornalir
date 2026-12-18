import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { ContractTemplateService } from "@ir/core";
import type { ContractTemplateRepository, NewContractTemplateVersionRecord } from "@ir/core";
import type { Client, ContractTemplate } from "@ir/types";
import { missingCommercialLegalParties, CONTRACTOR_FIELDS } from "../src/lib/contracts/commercialPartyRequirements";
import { qualifyCommercialClient } from "../src/lib/contracts/commercialQualification";
import { buildCommercialContractPreview, type CommercialServiceForPreview } from "../src/lib/contracts/commercialContractPreview";
import { renderCommercialLegalDraft } from "../src/lib/contracts/commercialLegalDraft";
import { buildContractorProfile } from "../src/lib/contracts/contractorProfile";
import {
  buildCommercialPaymentVariables, commercialNumberedClauses, commercialPredefinedVariables,
} from "../src/lib/contracts/commercialTemplateVariables";
import { buildContractTemplatePdf } from "../src/lib/contracts/contractTemplatePdf";
import { OWNER_DEFAULT_TERMS, type ContractTerms } from "../src/lib/contracts/commercialContractTerms";

const dir = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(dir, "../../../supabase/migrations/");
const V1 = readFileSync(resolve(migrationsDir, "20261101110000_contract_templates_seed_minutas.sql"), "utf8");
// Normaliza CRLF (checkout no Windows com core.autocrlf) para as expressões com quebra de linha LF.
const V2 = readFileSync(resolve(migrationsDir, "20261130110000_commercial_contract_templates_v2.sql"), "utf8").replace(/\r\n/g, "\n");

type Variable = { key: string; label: string; required: boolean };
interface Parsed { id: string; groupId: string; version: number; category: string; content: string; variables: Variable[] }
function parse(sql: string): Parsed[] {
  const re = /values \(\s*\n\s*'([0-9a-f-]{36})', '([0-9a-f-]{36})', (\d+),[\s\S]*?\n\s*'((?:commercial_[a-z_]+|assinaturas))',\s*\n\s*(?:'commercial'|'institutional'),\s*\n\s*\$content\$([\s\S]*?)\$content\$,\s*\n\s*'(\[[\s\S]*?\])'::jsonb/g;
  const out: Parsed[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) out.push({ id: m[1], groupId: m[2], version: Number(m[3]), category: m[4], content: m[5], variables: JSON.parse(m[6].replace(/''/g, "'")) });
  return out;
}
const v2 = parse(V2);
const v1groups = new Map([...V1.matchAll(/values \(\s*\n\s*'([0-9a-f-]{36})', '[0-9a-f-]{36}', 1,[\s\S]*?\n\s*'((?:commercial_[a-z_]+|assinaturas))',/g)].map((m) => [m[2], m[1]]));
const AUTO = new Set([
  "cliente.nome", "cliente.cpf_cnpj", "cliente.endereco", "cliente.representante", "cliente.contato", "contrato.numero", "contrato.referencia",
  "contrato.objeto", "contrato.valor", "contrato.vigencia_inicio", "contrato.vigencia_fim", "data.hoje",
  "cliente.documento", "cliente.representante_cpf", "cliente.qualificacao", "venda.referencia", "venda.valor", "servicos.resumo",
  "servicos.clausulas", "pagamento.condicao", "pagamento.vencimentos", "venda.vigencia", "venda.descricao",
]);

test("revisão consolidada: 7 modelos (versão 2 dos seis + genérico novo), versões anteriores preservadas", () => {
  assert.equal(v2.length, 7);
  assert.deepEqual(v2.map((t) => t.category).sort(), [
    "assinaturas", "commercial_combined", "commercial_equipment_rental", "commercial_generic", "commercial_led_panel", "commercial_newspaper", "commercial_website",
  ]);
  for (const t of v2.filter((x) => x.category !== "commercial_generic")) {
    assert.equal(t.version, 2, t.category);
    assert.equal(t.groupId, v1groups.get(t.category), "mesma família da v1: " + t.category);
    assert.notEqual(t.id, t.groupId);
  }
  const generic = v2.find((t) => t.category === "commercial_generic")!;
  assert.equal(generic.version, 1);
  assert.equal(generic.id, generic.groupId);
  assert.equal(new Set(v2.map((t) => t.id)).size, 7);
  // v1 intacta: ainda seis inserts, todos inativos
  assert.equal((V1.match(/insert into public.contract_templates/g) ?? []).length, 6);
  assert.equal((V1.replace(/\r/g, "").match(/\n  false\n\);/g) ?? []).length, 6);
});

test("nenhuma aprovação jurídica fictícia nem ativação: tudo entra inativo e a aprovação continua por função própria", () => {
  assert.equal((V2.match(/\n  false\n\)\non conflict \(group_id, version\) do nothing;/g) ?? []).length, 7);
  assert.doesNotMatch(V2, /active\s*=\s*true|legal_approved_at|record_contract_template_legal_approval\s*\(|set_contract_template_active\s*\(|set_contract_template_test_mode\s*\(/i);
  assert.doesNotMatch(V2, /\b(update|delete from|truncate|drop table)\b/i);
  assert.match(V2, /MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO/);
  for (const t of v2) assert.match(t.content, /MINUTA PARA REVISÃO JURÍDICA, NÃO É CONTRATO VÁLIDO/);
});

test("cada modelo comercial identifica as partes e passa a validação real do ContractTemplateService", async () => {
  class Repo implements ContractTemplateRepository {
    private rows: ContractTemplate[] = [];
    async listCurrentVersions() { return this.rows; }
    async getById(id: string) { return this.rows.find((r) => r.id === id) ?? null; }
    async listVersionsByGroup(groupId: string) { return this.rows.filter((r) => r.groupId === groupId); }
    async getLatestVersionByGroup(groupId: string) { return this.rows.filter((r) => r.groupId === groupId).sort((a, b) => b.version - a.version)[0] ?? null; }
    async createFirstVersion(record: NewContractTemplateVersionRecord) { const id = "id-" + this.rows.length; const row = { id, groupId: id, version: 1, active: true, createdAt: "2026-11-30", ...record } as ContractTemplate; this.rows.push(row); return row; }
    async createNextVersion(groupId: string, record: NewContractTemplateVersionRecord) { const row = { id: "id-" + this.rows.length, groupId, version: 2, active: true, createdAt: "2026-11-30", ...record } as ContractTemplate; this.rows.push(row); return row; }
    async setActive(id: string, active: boolean) { const row = this.rows.find((r) => r.id === id)!; row.active = active; return row; }
  }
  for (const t of v2) {
    if (t.category.startsWith("commercial_")) {
      assert.deepEqual(missingCommercialLegalParties(t.content, t.variables.map((v) => v.key)), [], t.category);
    }
    await assert.doesNotReject(() => new ContractTemplateService(new Repo()).create({
      title: "Minuta de teste", category: t.category, content: t.content, variables: t.variables,
      modality: (t.category.startsWith("commercial_") ? "commercial" : "institutional") as "commercial" | "institutional",
    }), t.category);
  }
});

test("toda variável declarada é usada, todo placeholder é declarado ou automático, e os modelos comerciais usam os campos automáticos", () => {
  for (const t of v2) {
    const used = new Set([...t.content.matchAll(/\{\{([a-zA-Z0-9_.-]+)\}\}/g)].map((m) => m[1]));
    const declared = new Set(t.variables.map((v) => v.key));
    for (const key of declared) assert.ok(used.has(key), `${t.category}: "${key}" declarada e não usada`);
    for (const key of used) assert.ok(AUTO.has(key) || declared.has(key), `${t.category}: "{{${key}}}" não declarado nem automático`);
    // nada que já está cadastrado/automático é pedido de novo como variável digitada
    for (const key of declared) assert.ok(!AUTO.has(key) || key.startsWith("contratada."), `${t.category}: "${key}" é automático e foi declarado como digitado`);
    assert.ok(t.variables.every((v) => v.required === true), `${t.category}: variável opcional não funciona (campo vazio bloqueia): torne obrigatória`);
    if (t.category.startsWith("commercial_")) {
      for (const key of ["servicos.clausulas", "pagamento.condicao", "pagamento.vencimentos", "venda.vigencia", "venda.valor", "cliente.qualificacao"]) {
        assert.ok(used.has(key), `${t.category} deveria usar {{${key}}}`);
      }
      assert.ok(!used.has("servicos.resumo"), `${t.category}: o anexo operacional já é anexado automaticamente`);
    }
  }
});

test("cláusulas obrigatórias consolidadas em todos os modelos comerciais, sem número comercial inventado", () => {
  for (const t of v2.filter((x) => x.category.startsWith("commercial_"))) {
    const text = t.content.toUpperCase();
    for (const topic of ["PROTEÇÃO DE DADOS", "ASSINATURA ELETRÔNICA", "FORO", "VIGÊNCIA E RENOVAÇÃO", "DISPOSIÇÕES GERAIS", "RESPONSABILIDADE"]) {
      assert.ok(text.includes(topic), `${t.category}: falta ${topic}`);
    }
    assert.match(t.content, /cancelamento|CANCELAMENTO/);
    assert.match(t.content, /\{\{regra_renovacao\}\}/); // renovação vem das condições acordadas (padrão: desativada)
    // números/percentuais/valores só podem vir de variáveis: nenhum dígito comercial fixo (exceto a lei citada e a numeração)
    const stripped = t.content.replace(/\{\{[^}]+\}\}/g, "").replace(/Lei nº 13\.709\/2018/g, "").replace(/^\s*\d+(\.\d+)?\.? /gm, "");
    assert.doesNotMatch(stripped, /\d+\s*%|\bR\$\s*\d|\d+\s*dias|multa de|juros de/i, `${t.category}: número comercial fixo`);
  }
  const led = v2.find((t) => t.category === "commercial_led_panel")!;
  const combined = v2.find((t) => t.category === "commercial_combined")!;
  const rental = v2.find((t) => t.category === "commercial_equipment_rental")!;
  for (const t of [led, combined]) assert.match(t.content, /INDISPONIBILIDADE TÉCNICA E COMPENSAÇÃO/);
  assert.match(combined.content, /CONDIÇÕES ESPECÍFICAS DE CADA SERVIÇO/);
  assert.match(rental.content, /VISTORIA/);
  assert.match(rental.content, /RESPONSABILIDADE POR DANOS/);
  assert.match(rental.content, /LOGÍSTICA/);
});

// ---------------- preenchimento automático (dados já cadastrados) ----------------
const company = (kind: "company" | "individual"): Client => ({
  id: "c1", kind, status: "active", internalReference: "CLI-1",
  ...(kind === "company"
    ? { companyName: "Padaria Teste Ltda", cnpj: "12345678000195", responsibleName: "Maria Responsável", responsibleCpf: "52998224725" }
    : { fullName: "João da Silva", cpf: "52998224725" }),
  address: { street: "Rua A", number: "10", neighborhood: "Centro", city: "Cidade", state: "SC", zip: "88888000" },
} as unknown as Client);
const contractor = buildContractorProfile(
  { legal_name: "Empresa Editora Ltda", trade_name: null, cnpj: "98765432000110", address_street: "Av Central", address_number: "100", address_complement: null, address_district: "Centro", address_city: "Cidade", address_state: "SC", address_zip: "88888000", email: null, phone: null },
  [{ id: "r1", full_name: "Diretor Teste", cpf: "52998224725", role_title: "Diretor", nationality: "brasileiro", representation_rule: "individual", powers_description: "Plenos poderes de administração", powers_valid_from: null, powers_valid_until: null, active: true, is_default: true }],
  "2026-11-30",
);
const entries = (channels: string[]): Array<CommercialServiceForPreview & { id: string }> => channels.map((channel, index) => ({
  id: "s" + index, item_ordinal: index, service_title: "Serviço " + channel, service_channel: channel,
  source_snapshot: { quantity: 1, unitPrice: 500, totalAmount: 500, serviceChannel: channel },
  starts_on: "2026-12-01", ends_on: "2027-02-28", service_location: "Praça Central", service_scope: "Conforme proposta", execution_conditions: null,
  ...(channel === "led_panel" ? { service_parameters: { insertionSeconds: 10, frequencyCount: 6, frequencyUnit: "hour", operatingStart: "07:00", operatingEnd: "22:00", panelWidthMeters: 3, panelHeightMeters: 2, includedArts: 2, includedChanges: 1, maxAdvertisers: 12 } } : {}),
}));
const sale = (over: Partial<{ commercialCondition: string; installmentsCount: number; amount: number; description: string }> = {}) =>
  ({ description: "Campanha de verão", commercialCondition: "installments", installmentsCount: 2, amount: 1000, ...over });
const plan = [{ installment: 1, dueDate: "2026-12-10", amount: 500 }, { installment: 2, dueDate: "2027-01-10", amount: 500 }];
// Dados por contratação que NÃO são condições contratuais (o resto vem das condições acordadas/padrões do proprietário)
const owner = { metricas_acordadas: "10.000 impressões" };
const agreedTerms: ContractTerms = { ...OWNER_DEFAULT_TERMS, rentalDeposit: "Não se aplica", rentalLateDailyFee: "R$ 50,00 por dia", rentalLogistics: "Retirada na sede" };

function render(t: Parsed, mode: "combined" | "separate", docIndex: number, kind: "company" | "individual", over: { sale?: ReturnType<typeof sale>; schedule?: typeof plan; values?: Record<string, string>; terms?: ContractTerms | null } = {}) {
  const terms = over.terms === undefined ? agreedTerms : over.terms;
  const client = company(kind);
  const qual = qualifyCommercialClient(client);
  assert.deepEqual(qual.missing, []);
  const channels = t.category === "commercial_combined" ? ["led_panel", "newspaper"] : [t.category.replace("commercial_", "")];
  const list = entries(mode === "separate" && t.category !== "commercial_combined" ? [channels[0]] : channels);
  const s = over.sale ?? sale();
  const preview = buildCommercialContractPreview({ reference: "VD-2026-001", clientName: qual.variables["cliente.nome"], amount: s.amount, mode, services: list }, { forLegalInstrument: true });
  assert.deepEqual(preview.missing, []);
  const variables = commercialPredefinedVariables({
    qualification: qual.variables, contractor, sale: s, schedule: over.schedule ?? plan, mode, entries: list, docIndex, terms,
  });
  return renderCommercialLegalDraft({
    templateText: t.content, reference: "VD-2026-001", clientName: qual.variables["cliente.nome"],
    totalPrice: s.amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
    document: preview.documents[docIndex], qualification: variables,
    numberedClauses: commercialNumberedClauses(mode, list, docIndex, terms),
    values: over.values ?? owner,
    requiredVariables: [...t.variables, ...CONTRACTOR_FIELDS.map((key) => ({ key, label: key, required: true }))],
  });
}

test("preenchimento automático: cliente PJ e PF, contratada, serviços, valores, pagamento, vencimentos, vigência e local sem digitar de novo", () => {
  for (const t of v2.filter((x) => x.category.startsWith("commercial_") && x.category !== "commercial_combined")) {
    for (const kind of ["company", "individual"] as const) {
      const result = render(t, "separate", 0, kind);
      assert.deepEqual(result.missing, [], `${t.category}/${kind}`);
      assert.ok(!result.text.includes("{{"));
      assert.match(result.text, /Empresa Editora Ltda/);
      assert.match(result.text, /98\.765\.432\/0001-10/);
      assert.match(result.text, kind === "company" ? /Padaria Teste Ltda/ : /João da Silva/);
      assert.match(result.text, /Pagamento parcelado em 2 parcelas, totalizando R\$\s?1\.000,00/);
      assert.match(result.text, /Parcela 1: R\$\s?500,00, vencimento em 10\/12\/2026; Parcela 2: R\$\s?500,00, vencimento em 10\/01\/2027/);
      assert.match(result.text, /01\/12\/2026 a 28\/02\/2027/);
      assert.match(result.text, /Local: Praça Central|Praça Central/);
      assert.match(result.text, /2\.1 /);
    }
  }
});

test("contratação combinada: um documento com todos os serviços, valores individuais e total, independência por serviço", () => {
  const combined = v2.find((t) => t.category === "commercial_combined")!;
  const result = render(combined, "combined", 0, "company");
  assert.deepEqual(result.missing, []);
  assert.match(result.text, /2\.1 Serviço led_panel/);
  assert.match(result.text, /2\.2 Serviço newspaper/);
  assert.match(result.text, /Valor total dos serviços: R\$\s?1\.000,00/);
  assert.match(result.text, /Cada serviço acima tem vigência, valor e encerramento próprios/);
});

test("contratação individual de uma venda com vários serviços não rateia o pagamento e avisa que o plano é da venda", () => {
  const rows = entries(["led_panel", "newspaper"]);
  const vars = commercialPredefinedVariables({
    qualification: qualifyCommercialClient(company("company")).variables, contractor, sale: sale(), schedule: plan, mode: "separate", entries: rows, docIndex: 0,
  });
  assert.match(vars["pagamento.condicao"], /refere-se à venda como um todo/);
  assert.match(vars["venda.vigencia"], /01\/12\/2026 a 28\/02\/2027/);
});

test("condições comerciais: à vista, parcelado, permuta, comodato, cortesia e outra — nunca presume vencimentos", () => {
  const base = { amount: 1000, description: "Troca por serviços gráficos" };
  const cash = buildCommercialPaymentVariables({ ...base, condition: "cash", installments: 1, schedule: [{ installment: 1, dueDate: "2026-12-10", amount: 1000 }] });
  assert.match(cash["pagamento.condicao"], /à vista/);
  assert.match(cash["pagamento.vencimentos"], /vencimento em 10\/12\/2026/);
  // sem plano no Financeiro: vencimentos AUSENTE (bloqueia), não inventa data
  assert.equal(buildCommercialPaymentVariables({ ...base, condition: "installments", installments: 2, schedule: [] })["pagamento.vencimentos"], undefined);
  // plano incompleto ou com soma diferente do valor da venda também bloqueia
  assert.equal(buildCommercialPaymentVariables({ ...base, condition: "installments", installments: 2, schedule: [plan[0]] })["pagamento.vencimentos"], undefined);
  assert.equal(buildCommercialPaymentVariables({ ...base, condition: "installments", installments: 2, schedule: [plan[0], { installment: 2, dueDate: "2027-01-10", amount: 400 }] })["pagamento.vencimentos"], undefined);
  for (const [condition, text] of [["trade", /permuta/], ["bailment", /comodato/], ["courtesy", /Cortesia/], ["other", /específica/]] as const) {
    const vars = buildCommercialPaymentVariables({ ...base, condition, installments: 1, schedule: [] });
    assert.match(vars["pagamento.condicao"], text);
    assert.match(vars["pagamento.condicao"], /Troca por serviços gráficos/);
    assert.match(vars["pagamento.vencimentos"], /Não se aplica/);
  }
});

test("campos obrigatórios ausentes bloqueiam e são listados pelo nome (condições da contratação e dados financeiros)", () => {
  const led = v2.find((t) => t.category === "commercial_led_panel")!;
  // sem condições finalizadas da contratação: as variáveis de condições ficam pendentes (nunca presumidas)
  const noOwner = render(led, "separate", 0, "company", { values: {}, terms: null });
  for (const key of ["comarca_foro", "criterio_compensacao", "encargos_inadimplencia", "prazo_cancelamento_dias", "prazo_material_horas", "regra_renovacao", "tolerancia_inadimplencia_dias"]) {
    assert.ok(noOwner.missing.includes(key), "deveria apontar " + key);
  }
  assert.ok(!noOwner.missing.filter((m) => !m.includes(" ")).some((m) => /^(contratada|cliente|venda|servicos|pagamento)./.test(m)), "nenhum dado cadastrado é pedido de novo: " + noOwner.missing.join(", "));
  const noPlan = render(led, "separate", 0, "company", { schedule: [] });
  assert.deepEqual(noPlan.missing, ["pagamento.vencimentos"]);
  // empresa contratada não cadastrada: bloqueia pelos campos da contratada (não presume)
  const qual = qualifyCommercialClient(company("company"));
  const bare = renderCommercialLegalDraft({
    templateText: led.content, reference: "VD-1", clientName: "X", totalPrice: "R$ 1,00",
    document: { title: "t", text: "texto" }, qualification: qual.variables, values: owner,
    requiredVariables: [...led.variables],
  });
  assert.ok(bare.missing.includes("contratada.razao_social"));
});

test("assinatura do jornal: usa só campos automáticos do contrato institucional e variáveis de decisão", () => {
  const sub = v2.find((t) => t.category === "assinaturas")!;
  const declared = sub.variables.map((v) => v.key).sort();
  assert.deepEqual(declared, ["aviso_rescisao_dias", "comarca_foro", "condicao_renovacao", "encargos_inadimplencia", "forma_pagamento", "periodicidade_entrega", "tolerancia_inadimplencia_dias"]);
  for (const key of ["cliente.nome", "cliente.cpf_cnpj", "cliente.endereco", "contrato.referencia", "contrato.objeto", "contrato.valor", "contrato.vigencia_inicio", "contrato.vigencia_fim", "data.hoje"]) {
    assert.match(sub.content, new RegExp("\\{\\{" + key.replace(".", "\\.") + "\\}\\}"));
  }
  assert.match(sub.content, /Renovação: \{\{condicao_renovacao\}\}/); // não impõe renovação automática
  assert.doesNotMatch(sub.content, /renovável automaticamente/);
});

test("minuta em PDF: gerada pelo mesmo gerador do assinador, com cabeçalho das partes e sem marcadores pendentes", async () => {
  const newspaper = v2.find((t) => t.category === "commercial_newspaper")!;
  const result = render(newspaper, "separate", 0, "company");
  const pdf = await buildContractTemplatePdf({
    title: "MINUTA PARA CONFERÊNCIA — NÃO ASSINAR", content: result.text, contractReference: "VD-2026-001",
    templateTitle: "Publicidade no jornal impresso (MINUTA v2)", templateVersion: 2, generatedAt: "2026-11-30T12:00:00.000Z",
    parties: { contractor: contractor.headerLines, contractee: ["Padaria Teste Ltda", "CNPJ: 12.345.678/0001-95"] },
  });
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString("latin1"), "%PDF-");
  assert.ok(pdf.byteLength > 2000 && pdf.byteLength < 4 * 1024 * 1024);
  assert.match(result.text, /MINUTA PARA CONFERÊNCIA JURÍDICA — NÃO ASSINAR/);
  assert.ok(!/\{\{|\}\}/.test(result.text));
  // papéis do assinador existente (contratante/contratada/testemunha) correspondem às partes dos modelos
  assert.match(newspaper.content, /CONTRATANTE: /);
  assert.match(newspaper.content, /CONTRATADA: /);
});

test("compatibilidade com os serviços cadastrados: canais com modelo próprio e fallback genérico para os demais", () => {
  const categories = new Set(v2.map((t) => t.category));
  for (const channel of ["newspaper", "website", "led_panel", "equipment_rental"]) assert.ok(categories.has("commercial_" + channel), channel);
  assert.ok(categories.has("commercial_combined"));
  // social_media, package e other usam o genérico (aceito só em documento individual pela emissão)
  assert.ok(categories.has("commercial_generic"));
  // 02/12/2026: o genérico só vale em documento individual de canal SEM modelo próprio (regra única em officialTemplateGate).
  const issuance = readFileSync(resolve(dir, "../src/lib/contracts/commercialIssuance.ts"), "utf8");
  const gate = readFileSync(resolve(dir, "../src/lib/contracts/officialTemplateGate.ts"), "utf8");
  assert.match(issuance, /templateCategoryAllowed\(\{mode:pkg\.document_mode,channel:slot\.channel,category\}\)/);
  assert.match(gate, /category === "commercial_generic" && !\(CHANNELS_WITH_SPECIFIC_TEMPLATE/);
  const generic = v2.find((t) => t.category === "commercial_generic")!;
  const result = render({ ...generic, category: "commercial_generic" }, "separate", 0, "company");
  assert.deepEqual(result.missing, []);
  assert.match(result.text, /Campanha de verão/);
});

test("os três caminhos (emissão, verificação antes da revisão e PDF de conferência) usam o MESMO preenchimento automático", () => {
  const files = [
    "../src/lib/contracts/commercialIssuance.ts",
    "../src/app/sistema/publicidade/vendas/[id]/contract-actions.ts",
    "../src/app/sistema/publicidade/vendas/[id]/conferencia-pdf/route.ts",
  ];
  for (const file of files) {
    const source = readFileSync(resolve(dir, file), "utf8");
    assert.match(source, /commercialPredefinedVariables\(/, file);
    // 03/12/2026: cláusula 2 e Anexo pela mesma regra nos três caminhos (commercialDocumentSections).
    assert.match(source, /commercialDocumentSections\(/, file);
    assert.match(source, /loadCommercialTemplateContext\(/, file);
  }
  for (const file of files.slice(1)) {
    assert.match(readFileSync(resolve(dir, file), "utf8"), /CONTRACTOR_FIELDS\.map/, "campos da contratada exigidos como na emissão: " + file);
  }
  const context = readFileSync(resolve(dir, "../src/lib/contracts/commercialTemplateContext.ts"), "utf8");
  assert.doesNotMatch(context, /\.(insert|update|upsert|delete)\(|\.rpc\("(?!get_contract_contractor_profile)/);
  assert.match(context, /report_excluded_at/);
});

test("tela de preparação não pede de novo a CONTRATADA quando os Dados da empresa estão cadastrados (e pede só se não estiverem)", () => {
  const panel = readFileSync(resolve(dir, "../src/features/comercial/CommercialContractPreparationPanel.tsx"), "utf8");
  assert.match(panel, /contractorConfigured && v\.key\.startsWith\("contratada\."\)/);
  assert.equal((panel.match(/contractorConfigured=\{contractorConfigured\}/g) ?? []).length, 2, "contrato único e documento por serviço");
  const page = readFileSync(resolve(dir, "../src/app/sistema/publicidade/vendas/[id]/page.tsx"), "utf8");
  assert.match(page, /loadContractorProfile\(supabase, todayInSaoPauloISO\(\)\)/);
  assert.match(page, /contractorConfigured=\{contractorConfigured\}/);
});
