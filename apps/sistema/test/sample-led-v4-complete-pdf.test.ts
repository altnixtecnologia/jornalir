import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type { Client } from "@ir/types";
import { CONTRACTOR_FIELDS } from "../src/lib/contracts/commercialPartyRequirements";
import { qualifyCommercialClient } from "../src/lib/contracts/commercialQualification";
import { buildCommercialContractPreview, type CommercialServiceForPreview } from "../src/lib/contracts/commercialContractPreview";
import { renderCommercialLegalDraft } from "../src/lib/contracts/commercialLegalDraft";
import { buildContractorProfile } from "../src/lib/contracts/contractorProfile";
import { commercialDocumentSections, commercialPredefinedVariables } from "../src/lib/contracts/commercialTemplateVariables";
import { buildContractTemplatePdf } from "../src/lib/contracts/contractTemplatePdf";
import { OWNER_DEFAULT_TERMS } from "../src/lib/contracts/commercialContractTerms";
import { buildContinuityStatement } from "../src/lib/contracts/continuityAcceptance";
import { documentVerificationCode } from "../src/lib/contracts/contractDocumentStyle";
import { prepareSignaturePdf, stampCompanySignature } from "../src/lib/signatures/companySignaturePdf";
import { buildSignedContractPdf } from "../src/lib/signatures/signedContractPdf";
import { appearanceForSlot, slotKeyFor } from "../src/lib/signatures/externalSignaturePlacement";
import { buildSignatureReceiptPdf } from "../src/lib/signatures/signatureReceiptPdf";
import type { SignerSlot } from "../src/lib/signatures/signaturePlacement";

/**
 * PDF de EXEMPLO completo, gerado pelo próprio sistema (modelo LED v4 real, cláusula 2 com os parâmetros estruturados,
 * assinaturas empilhadas, carimbo da contratada, carimbo do cliente e comprovante com aceite de continuidade).
 * Dados 100% fictícios. Para gravar os arquivos: SAMPLE_PDF_DIR=<pasta> (sem a variável, só valida em memória).
 */
const dir = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(resolve(dir, "../../../docs/modelos-contrato/Modelo_Contrato_Publicidade_Painel_LED_v4.txt"), "utf8").replace(/\r\n/g, "\n").replace(/\n+$/, "");
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const SEED = "00000000-0000-4000-8000-000000000a01";

const client = { id: "c1", kind: "company", status: "active", internalReference: "CLI-EXEMPLO", companyName: "Padaria Exemplo Ltda", cnpj: "12345678000195", responsibleName: "Maria Cliente Exemplo", responsibleCpf: "52998224725", address: { street: "Rua das Flores", number: "10", neighborhood: "Centro", city: "Cidade Exemplo", state: "SC", zip: "88888000" } } as unknown as Client;
const contractor = buildContractorProfile(
  { legal_name: "EMPRESA CONTRATADA EXEMPLO LTDA", trade_name: "JORNAL EXEMPLO", cnpj: "11222333000181", address_street: "AV CENTRAL", address_number: "100", address_complement: null, address_district: "CENTRO", address_city: "CIDADE EXEMPLO", address_state: "SC", address_zip: "88970000", email: null, phone: null } as never,
  [{ id: "r1", full_name: "Diretor Exemplo", cpf: "39053344705", role_title: "Sócio-administrador", nationality: "brasileiro", representation_rule: "individual", powers_description: "Plenos poderes de administração", powers_valid_from: null, powers_valid_until: null, is_default: true, active: true } as never],
  "2026-12-17",
);
const services = [{
  id: "s1", item_ordinal: 0, service_title: "Painel LED — Praça Central", service_channel: "led_panel",
  source_snapshot: { quantity: 3, unitPrice: 500, totalAmount: 1500, serviceChannel: "led_panel" },
  starts_on: "2027-01-05", ends_on: "2027-04-04", service_location: "Painel LED da Praça Central, Cidade Exemplo/SC",
  service_scope: "Divulgação da marca do cliente no painel LED", execution_conditions: "Material em vídeo MP4 1920x1080",
  service_parameters: { insertionSeconds: 15, frequencyCount: 12, frequencyUnit: "hour", operatingStart: "07:00", operatingEnd: "22:00", operatingDays: "todos os dias", panelWidthMeters: 4, panelHeightMeters: 2.25, includedArts: 2, includedChanges: 1, maxAdvertisers: 10 },
  service_recurrence: "recurring", auto_renewal_enabled: true,
}] as unknown as Array<CommercialServiceForPreview & { id: string }>;

async function signatureImages(label: string): Promise<{ png: Buffer; jpg: Buffer }> {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240"><rect width="640" height="240" fill="white"/><path d="M40 170 C 90 40, 140 40, 160 150 S 240 210, 280 90 S 360 40, 420 150" stroke="#0b1d4a" stroke-width="6" fill="none"/><text x="40" y="225" font-size="22" fill="#0b1d4a">${label}</text></svg>`);
  return { png: await sharp(svg).png().toBuffer(), jpg: await sharp(svg).jpeg().toBuffer() };
}

test("PDF de exemplo completo: emissão → assinatura da contratada → assinatura do cliente → documento concluído", async () => {
  const qual = qualifyCommercialClient(client);
  const preview = buildCommercialContractPreview({ reference: "VD-EXEMPLO-001", clientName: qual.variables["cliente.nome"], amount: 1500, mode: "separate", services }, { forLegalInstrument: true });
  assert.deepEqual(preview.missing, []);
  const variables = commercialPredefinedVariables({
    qualification: qual.variables, contractor, mode: "separate", entries: services, docIndex: 0, terms: OWNER_DEFAULT_TERMS,
    sale: { description: "Campanha de exemplo", commercialCondition: "installments", installmentsCount: 2, amount: 1500 },
    schedule: [{ installment: 1, dueDate: "2027-01-05", amount: 750 }, { installment: 2, dueDate: "2027-02-05", amount: 750 }],
  });
  const sections = commercialDocumentSections(TEMPLATE, "separate", services, 0, OWNER_DEFAULT_TERMS, "VD-EXEMPLO-001");
  const draft = renderCommercialLegalDraft({
    templateText: TEMPLATE, reference: "VD-EXEMPLO-001", clientName: qual.variables["cliente.nome"], totalPrice: "R$ 1.500,00",
    document: preview.documents[0], qualification: variables, numberedClauses: sections.numberedClauses, values: {}, annex: sections.annex,
    requiredVariables: [...Array.from(new Set([...TEMPLATE.matchAll(/\{\{([a-zA-Z0-9_.]+)\}\}/g)].map((x) => x[1]))).map((key) => ({ key, label: key, required: true })), ...CONTRACTOR_FIELDS.map((key) => ({ key, label: key, required: true }))], final: true,
  });
  assert.deepEqual(draft.missing, []);
  const emitted = await buildContractTemplatePdf({
    title: "Contrato de publicidade em painel LED", content: draft.text, contractReference: "VD-EXEMPLO-001", templateTitle: "Contrato de publicidade em painel LED", templateVersion: 4,
    generatedAt: "2026-12-17T12:00:00.000Z",
    parties: { contractor: ["EMPRESA CONTRATADA EXEMPLO LTDA", "CNPJ 11.222.333/0001-81", "Representante legal: Diretor Exemplo, CPF 390.533.447-05"], contractee: ["Padaria Exemplo Ltda", "CNPJ 12.345.678/0001-95", "Representante: Maria Cliente Exemplo, CPF 529.982.247-25"] },
    document: { verificationSeed: SEED, signatureSection: true, label: "Contrato de publicidade em painel LED · Venda nº VD-EXEMPLO-001" },
  });
  const signers: SignerSlot[] = [
    { key: "contratada-1", role: "contratada", label: "CONTRATADA" },
    { key: "contratante-1", role: "contratante", label: "CONTRATANTE" },
  ];
  const prepared = await prepareSignaturePdf({ originalBytes: emitted, signers, documentTitle: "Contrato de publicidade em painel LED" });
  const company = await stampCompanySignature({
    baseBytes: prepared.bytes, fields: prepared.layout.fields.filter((field) => field.signerKey === "contratada-1") as never,
    hasPlaceholders: true, signerName: "Diretor Exemplo", signerTitle: "Sócio-administrador", signaturePng: (await signatureImages("Diretor Exemplo")).png,
    signedAtIso: "2026-12-17T13:05:00.000Z", baseSha256: sha(prepared.bytes),
    evidence: { email: "diretor@exemplo.invalid", authId: "rodada-exemplo/1", cpf: "390.533.447-05", condition: "Sócio-administrador — representante legal" },
  });
  const clientJpeg = (await signatureImages("Maria Cliente")).jpg;
  const completed = await buildSignedContractPdf({
    originalBytes: company, signatureJpeg: clientJpeg, documentName: "Contrato de publicidade em painel LED", signerName: "Maria Cliente Exemplo",
    signerEmail: "maria@exemplo.invalid", signedAt: "2026-12-17T18:22:00.000Z", originalSha256: sha(company),
    invitationId: "6b1f1d1e-4a6e-4c55-9d0a-2f1c0e3b9a11", sourceIsCumulative: true,
    externalAppearance: await appearanceForSlot({ layout_mode: "automatic", layout_fields: prepared.layout.fields }, company, slotKeyFor("contratante", 1)),
    verificationUrl: "https://verificacao.example/verificar-contrato/codigo-de-exemplo", signerIp: null, signerRole: "contratante",
  });
  const statement = buildContinuityStatement(OWNER_DEFAULT_TERMS, services)!;
  const jpegInfo = await sharp(clientJpeg).metadata();
  const receipt = buildSignatureReceiptPdf({
    signerName: "Maria Cliente Exemplo", signerEmail: "maria@exemplo.invalid", documentName: "Contrato de publicidade em painel LED", contractNumber: "VD-EXEMPLO-001",
    signedAt: "2026-12-17T18:22:00.000Z", originalSha256: sha(company), invitationId: "6b1f1d1e-4a6e-4c55-9d0a-2f1c0e3b9a11", consentVersion: "commercial-v1", sourceIsCumulative: true,
    jpegBytes: clientJpeg, jpegWidth: jpegInfo.width ?? 640, jpegHeight: jpegInfo.height ?? 240,
    continuity: { statementSha256: statement.sha256, cancellationNoticeDays: statement.cancellationNoticeDays },
  });

  const pages = (await PDFDocument.load(completed)).getPageCount();
  const pdfjs = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.js") as { getDocument: (o: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str: string }> }> }> }> } };
  const doc = await pdfjs.getDocument({ data: new Uint8Array(completed), isEvalSupported: false, disableFontFace: true }).promise;
  let text = "";
  for (let n = 1; n <= doc.numPages; n += 1) text += (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join(" ") + "\n";
  text = text.replace(/\s+/g, " ");
  assert.ok(pages >= 4);
  assert.match(text, /Duração de cada inserção: 15 segundos/);
  assert.match(text, /Natureza do serviço: recorrente/);
  assert.match(text, /Máximo de anunciantes no ciclo de exibição: 10/);
  assert.match(text, /renova-se automaticamente, por prazo indeterminado/);
  assert.match(text, /Assinado por: Diretor Exemplo/);
  assert.match(text, /Assinado por: Maria Cliente Exemplo/);
  assert.match(text, new RegExp(`Cód\\. Verificação: ${documentVerificationCode(SEED)}`));
  assert.doesNotMatch(text, /TESTEMUNHA/i);

  const out = process.env.SAMPLE_PDF_DIR;
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "contrato-led-v4-exemplo-completo.pdf"), completed);
    writeFileSync(join(out, "contrato-led-v4-exemplo-1-emitido.pdf"), emitted);
    writeFileSync(join(out, "contrato-led-v4-exemplo-comprovante-cliente.pdf"), receipt);
  }
});
