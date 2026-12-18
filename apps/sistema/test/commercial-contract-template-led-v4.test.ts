import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import type { Client } from "@ir/types";
import { CONTRACTOR_FIELDS } from "../src/lib/contracts/commercialPartyRequirements";
import { qualifyCommercialClient } from "../src/lib/contracts/commercialQualification";
import { buildCommercialContractPreview, type CommercialServiceForPreview } from "../src/lib/contracts/commercialContractPreview";
import { renderCommercialLegalDraft } from "../src/lib/contracts/commercialLegalDraft";
import { buildContractorProfile } from "../src/lib/contracts/contractorProfile";
import { commercialDocumentSections, commercialPredefinedVariables } from "../src/lib/contracts/commercialTemplateVariables";
import { BODY_SIZE, buildContractTemplatePdf } from "../src/lib/contracts/contractTemplatePdf";
import { OWNER_DEFAULT_TERMS, TERM_VARIABLE_KEYS } from "../src/lib/contracts/commercialContractTerms";
import { readAnchor } from "../src/lib/contracts/contractDocumentStyle";

/**
 * Modelo de contrato de publicidade em painel LED — versão 4 (16/12/2026). O texto do proprietário fica em
 * docs/modelos-contrato/*.txt e a migration insere EXATAMENTE esse texto como nova versão, inativa e sem aprovação.
 */
const dir = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(resolve(dir, rel), "utf8").replace(/\r\n/g, "\n");
const SQL = read("../../../supabase/migrations/20261216100000_contract_template_led_v4.sql");
const ROLLBACK = read("../../../supabase/rollback/20261216100000_contract_template_led_v4.rollback.sql");
const V3 = read("../../../supabase/migrations/20261202100000_contract_templates_v3_legal_review.sql");
const TXT = read("../../../docs/modelos-contrato/Modelo_Contrato_Publicidade_Painel_LED_v4.txt").replace(/\n+$/, "");

const m = /values \(\n\s*'([0-9a-f-]{36})', '([0-9a-f-]{36})', (\d+),\n\s*'((?:[^']|'')*)',\n\s*'(?:[^']|'')*',\n\s*'([a-z_]+)',\n\s*'commercial',\n\s*\$content\$([\s\S]*?)\$content\$,\n\s*'(\[[\s\S]*?\])'::jsonb,\n\s*false\n\)\non conflict \(group_id, version\) do nothing;/.exec(SQL)!;
const tpl = { id: m[1], groupId: m[2], version: Number(m[3]), category: m[5], content: m[6], variables: JSON.parse(m[7].replace(/''/g, "'")) as Array<{ key: string; label: string; required: boolean }> };

test("migration: nova versão 4 na MESMA família da v3, inativa, sem aprovação, sem apagar nada", () => {
  assert.ok(m, "bloco de inserção reconhecido");
  const v3 = /'(ab96dabf-1887-4454-ab12-179a0394bfcd)', '([0-9a-f-]{36})', 3,/.exec(V3)!;
  assert.equal(tpl.groupId, v3[2], "mesma família do modelo LED (v3 conhecida)");
  assert.notEqual(tpl.id, v3[1]);
  assert.equal(tpl.version, 4);
  assert.equal(tpl.category, "commercial_led_panel");
  assert.doesNotMatch(SQL, /record_contract_template_legal_approval\s*\(|set_contract_template_active\s*\(|set_contract_template_test_mode\s*\(|\bupdate public\.contract_templates|\bdelete from|\bdrop |\btruncate\b/i);
  assert.match(ROLLBACK, new RegExp(tpl.id));
  assert.match(ROLLBACK, /active or legal_approved_at is not null/, "reversão só se nunca aprovada/ativada");
});

test("texto: idêntico ao arquivo do proprietário, 18 variáveis, todas declaradas e resolvidas pelo sistema", () => {
  assert.equal(tpl.content, TXT, "cláusulas preservadas integralmente");
  const used = [...new Set([...tpl.content.matchAll(/\{\{([a-zA-Z0-9_.]+)\}\}/g)].map((x) => x[1]))].sort();
  assert.equal(used.length, 18);
  assert.deepEqual(tpl.variables.map((v) => v.key).sort(), used, "variables declara exatamente as 18 do texto");
  assert.ok(tpl.variables.every((v) => v.required === true));
  const auto = new Set(["cliente.qualificacao", "contratada.razao_social", "contratada.cnpj", "contratada.endereco", "contratada.representante", "venda.referencia", "venda.vigencia", "servicos.clausulas", "venda.valor", "pagamento.condicao", "pagamento.vencimentos"]);
  for (const key of used) assert.ok(auto.has(key) || (TERM_VARIABLE_KEYS as readonly string[]).includes(key), `variável sem origem no sistema: ${key}`);
  assert.doesNotMatch(tpl.content, /_{6,}/, "sem linhas de assinatura manuscrita no texto-base");
  assert.doesNotMatch(tpl.content, /testemunha/i);
  assert.doesNotMatch(tpl.content, /Anexo Operacional/i, "cláusula 2 completa, sem anexo");
});

// ------------------------------------------------------------------ preenchimento
const client = { id: "c1", kind: "company", status: "active", internalReference: "CLI-1", companyName: "Padaria Teste Ltda", cnpj: "12345678000195", responsibleName: "Maria Responsável", responsibleCpf: "52998224725", address: { street: "Rua A", number: "10", neighborhood: "Centro", city: "Cidade", state: "SC", zip: "88888000" } } as unknown as Client;
const contractor = buildContractorProfile(
  { legal_name: "INFORMATIVO REGIONAL LTDA", trade_name: "CARDOSO COMUNICACOES", cnpj: "23970969000190", address_street: "R JOAQUIM PEREIRA MACIEL", address_number: "256", address_complement: null, address_district: "CENTRO", address_city: "SAO JOAO DO SUL", address_state: "SC", address_zip: "88970000", email: null, phone: null } as never,
  [{ id: "r1", full_name: "Representante Teste", cpf: "52998224725", role_title: "Sócio-administrador", nationality: "brasileiro", representation_rule: "individual", powers_description: "Plenos poderes de administração", powers_valid_from: null, powers_valid_until: null, is_default: true, active: true } as never],
  "2026-12-16",
);
const services: Array<CommercialServiceForPreview & { id: string }> = [{
  id: "s1", item_ordinal: 0, service_title: "Painel LED — Praça Central", service_channel: "led_panel",
  source_snapshot: { quantity: 3, unitPrice: 500, totalAmount: 1500, serviceChannel: "led_panel" },
  starts_on: "2026-12-20", ends_on: "2027-03-19", service_location: "Painel LED da Praça Central, São João do Sul/SC",
  service_scope: "Divulgação da marca do cliente no painel LED", execution_conditions: "Material em vídeo MP4 1920x1080",
  service_parameters: { insertionSeconds: 15, frequencyCount: 12, frequencyUnit: "hour", operatingStart: "07:00", operatingEnd: "22:00", operatingDays: "todos os dias", panelWidthMeters: 4, panelHeightMeters: 2.25, includedArts: 2, includedChanges: 1, maxAdvertisers: 10 },
}] as never;

function render(terms = OWNER_DEFAULT_TERMS) {
  const qual = qualifyCommercialClient(client);
  const amount = 1500;
  const preview = buildCommercialContractPreview({ reference: "VD-2026-900", clientName: qual.variables["cliente.nome"], amount, mode: "separate", services }, { forLegalInstrument: true });
  const variables = commercialPredefinedVariables({
    qualification: qual.variables, contractor, mode: "separate", entries: services, docIndex: 0, terms,
    sale: { description: "Campanha", commercialCondition: "installments", installmentsCount: 2, amount },
    schedule: [{ installment: 1, dueDate: "2026-12-20", amount: 750 }, { installment: 2, dueDate: "2027-01-20", amount: 750 }],
  });
  const sections = commercialDocumentSections(tpl.content, "separate", services, 0, terms, "VD-2026-900");
  return renderCommercialLegalDraft({
    templateText: tpl.content, reference: "VD-2026-900", clientName: qual.variables["cliente.nome"], totalPrice: "R$ 1.500,00",
    document: preview.documents[0], qualification: variables, numberedClauses: sections.numberedClauses, values: {}, annex: sections.annex,
    requiredVariables: [...tpl.variables, ...CONTRACTOR_FIELDS.map((key) => ({ key, label: key, required: true }))], final: true,
  });
}

test("preenchimento automático: sem pendência; renovação por prazo indeterminado e aviso de 0 dia; cláusula 2 com local, escopo, vigência e condições", () => {
  const r = render();
  r.text = r.text.replace(/\u00a0/g, " ");
  assert.deepEqual(r.missing, []);
  assert.ok(!r.text.includes("{{"));
  assert.match(r.text, /INFORMATIVO REGIONAL LTDA, CNPJ 23\.970\.969\/0001-90/);
  assert.match(r.text, /renova-se automaticamente, por prazo indeterminado/);
  assert.match(r.text, /O prazo de aviso prévio acordado é de 0 dias corridos\. Quando o prazo for zero, o encerramento produzirá efeitos na data solicitada/);
  assert.match(r.text, /Persistindo o atraso por mais de 3 dias corridos/);
  assert.match(r.text, /antecedência mínima de 48 horas/);
  assert.match(r.text, /foro da Comarca de Santa Rosa do Sul – SC/);
  assert.match(r.text, /\n2\. SERVIÇO CONTRATADO\n/);
  for (const expected of ["Painel LED — Praça Central", "Publicidade em painel LED", "Quantidade: 3", "Valor total deste serviço: R$ 1.500,00", "Vigência: 20/12/2026 a 19/03/2027",
    "Local: Painel LED da Praça Central, São João do Sul/SC", "Duração de cada inserção: 15 segundos", "Frequência de exibição: 12 inserções por hora", "Horário de funcionamento do painel: 07h00 às 22h00 (todos os dias)", "Dimensões do painel: 4 m (largura) × 2,25 m (altura); localização: Painel LED da Praça Central", "Artes incluídas: 2; trocas de arte incluídas: 1", "Máximo de anunciantes no ciclo de exibição: 10", "Material em vídeo MP4 1920x1080", "Renovação:", "Encerramento:"]) {
    assert.ok(r.text.includes(expected), `cláusula 2 deve conter: ${expected}`);
  }
  assert.doesNotMatch(r.text, /ANEXO OPERACIONAL/);
});

test("renovação desligada nas condições da contratação: o texto do modelo continua coerente (condicional da cláusula 8.1)", () => {
  const r = render({ ...OWNER_DEFAULT_TERMS, autoRenewal: false, cancellationNoticeDays: 30 });
  assert.deepEqual(r.missing, []);
  assert.match(r.text, /Não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito/);
  assert.match(r.text, /aviso prévio acordado é de 30 dias corridos/);
});

// ------------------------------------------------------------------ PDF
async function items(bytes: Uint8Array): Promise<Array<{ str: string; size: number; page: number }>> {
  const pdfjs = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.js") as { getDocument: (o: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str: string; transform: number[] }> }> }> }> } };
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true }).promise;
  const out: Array<{ str: string; size: number; page: number }> = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    for (const item of (await (await doc.getPage(n)).getTextContent()).items) out.push({ str: item.str, size: Math.hypot(item.transform[0], item.transform[1]), page: n });
  }
  return out;
}

test("PDF: corpo em 12 pt ou mais, cláusulas limitativas em negrito sem asteriscos, dois blocos de assinatura verticais e código em todas as páginas", async () => {
  const r = render();
  const bytes = await buildContractTemplatePdf({
    title: "Contrato de publicidade em painel LED", content: r.text, contractReference: "VD-2026-900", templateTitle: "Contrato de publicidade em painel LED", templateVersion: 4,
    generatedAt: "2026-12-16T12:00:00.000Z",
    parties: { contractor: ["INFORMATIVO REGIONAL LTDA", "CNPJ 23.970.969/0001-90"], contractee: ["Padaria Teste Ltda", "CNPJ 12.345.678/0001-95"] },
    document: { verificationSeed: "00000000-0000-4000-8000-000000000904", signatureSection: true, label: "Contrato de publicidade em painel LED · Venda nº VD-2026-900" },
  });
  assert.ok(BODY_SIZE >= 12);
  const all = await items(bytes);
  const text = all.map((i) => i.str).join(" ");
  assert.doesNotMatch(text, /\*\*/, "asteriscos nunca impressos");
  const body = all.filter((i) => i.str.trim().length > 40 && !/Venda nº|Contratante:|Cód\. Verificação|Assinatura eletrônica \(MP/.test(i.str));
  assert.ok(body.length > 20, `linhas de corpo encontradas: ${body.length}`);
  assert.ok(body.every((i) => i.size >= 11.9), `corpo ≥ 12 pt: ${[...new Set(body.map((i) => Math.round(i.size * 10) / 10))]}`);
  const doc = await PDFDocument.load(bytes);
  const anchor = readAnchor(doc)!;
  assert.equal(anchor.layout, "stacked");
  const last = all.filter((i) => i.page === anchor.signature.page).map((i) => i.str).join(" ");
  assert.match(last, /ASSINATURAS/);
  assert.doesNotMatch(text, /_{6,}|TESTEMUNHA/i);
  assert.equal(doc.getKeywords()?.includes("jornalir-doc-v1:"), true);
  const footers = all.filter((i) => /Cód\.|Código/i.test(i.str));
  assert.ok(footers.length >= doc.getPageCount(), "código de verificação em todas as páginas");
});
