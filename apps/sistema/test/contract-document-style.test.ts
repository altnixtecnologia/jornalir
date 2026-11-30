import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

import { buildContractTemplatePdf, splitSignatureTail } from "../src/lib/contracts/contractTemplatePdf";
import { documentVerificationCode, readAnchor } from "../src/lib/contracts/contractDocumentStyle";
import { prepareSignaturePdf, stampCompanySignature } from "../src/lib/signatures/companySignaturePdf";
import { buildSignedContractPdf } from "../src/lib/signatures/signedContractPdf";
import { clientFieldsForBase } from "../src/lib/signatures/externalSignaturePlacement";
import { validateFields, type SignerSlot } from "../src/lib/signatures/signaturePlacement";

/**
 * Padrão documental dos contratos oficiais (01/12/2026): logotipo do jornal, rodapé com documento/cliente/código/
 * paginação, bloco "Assinaturas" na última página com carimbo técnico, marca d'água no documento assinado.
 * Dados fictícios; nada é gravado.
 */

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const SEED = "00000000-0000-4000-8000-000000000777";
const CODE = documentVerificationCode(SEED);

const CONTENT = [
  "CONTRATO DE PUBLICIDADE DE TESTE",
  "CONTRATANTE: Padaria Teste Ltda — CNPJ 12.345.678/0001-95 — Rua A, 10, Centro, Cidade, SC",
  "CONTRATADA: Editora Teste Ltda, CNPJ 98.765.432/0001-10, com sede em Av Central, 100, Cidade/SC.",
  ...Array.from({ length: 40 }, (_, i) => `${i + 1}. CLÁUSULA ${i + 1}\n${i + 1}.1 Texto jurídico fictício da cláusula ${i + 1}, sem efeito contratual, apenas para paginação.`),
  "Local e data: conforme o registro da assinatura eletrônica de cada parte.",
  "____________________________________________\nCONTRATANTE",
  "____________________________________________\nCONTRATADA",
  "ANEXO OPERACIONAL — DADOS DA VENDA E DOS SERVIÇOS",
  "Venda: VD-TESTE-1",
].join("\n\n");

const PARTIES = {
  contractor: ["Editora Teste Ltda", "CNPJ 98.765.432/0001-10", "Av Central, 100, Cidade/SC", "Representante legal: Diretor Teste"],
  contractee: ["Padaria Teste Ltda", "CPF/CNPJ: 12.345.678/0001-95", "Endereço: Rua A, 10, Centro, Cidade, SC"],
};

async function issue(seed: string | null = SEED): Promise<Uint8Array> {
  return buildContractTemplatePdf({
    title: "Contrato de publicidade de teste", content: CONTENT, contractReference: "VD-TESTE-1",
    templateTitle: "Contrato de publicidade de teste", templateVersion: 3, generatedAt: "2026-12-01T12:00:00.000Z",
    parties: PARTIES, document: { verificationSeed: seed ?? undefined, signatureSection: true },
  });
}

async function pagesText(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.js") as { getDocument: (o: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str: string }> }> }> }> } };
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true }).promise;
  const out: string[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) out.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => item.str).join("\n"));
  return out;
}

const SIGNERS: SignerSlot[] = [
  { key: "contratada-1", role: "contratada", label: "CONTRATADA" },
  { key: "contratante-1", role: "contratante", label: "CONTRATANTE" },
];

async function signatureImages(): Promise<{ png: Buffer; jpg: Buffer }> {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240"><rect width="640" height="240" fill="white"/><path d="M40 170 C 90 40, 140 40, 160 150 S 240 210, 280 90" stroke="#0b1d4a" stroke-width="6" fill="none"/></svg>');
  return { png: await sharp(svg).png().toBuffer(), jpg: await sharp(svg).jpeg().toBuffer() };
}

test("emissão: título forte, rodapé documento | cliente, código de verificação estável e 'Página X de Y' em todas as páginas", async () => {
  const bytes = await issue();
  const pages = await pagesText(bytes);
  assert.ok(pages.length >= 3);
  assert.match(pages[0], /CONTRATO DE PUBLICIDADE DE TESTE/);
  pages.forEach((text, index) => {
    assert.match(text, /Contrato de publicidade de teste nº VD-TESTE-1 \| Cliente: Padaria Teste Ltda/);
    assert.match(text, new RegExp(`Cód\\. Verificação: ${CODE}`));
    assert.match(text, new RegExp(`Página ${index + 1} de ${pages.length}`));
  });
  assert.match(CODE, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(documentVerificationCode(SEED), CODE, "mesmo documento, mesmo código");
  assert.notEqual(documentVerificationCode(SEED + "x"), CODE);
  assert.match(Buffer.from(bytes).toString("latin1"), /\/Subtype\s*\/Image/, "logotipo do jornal no cabeçalho");
});

test("emissão: bloco Assinaturas na ÚLTIMA página, depois do Anexo; traços em texto não são impressos; frase 'Local e data' preservada", async () => {
  const bytes = await issue();
  const pages = await pagesText(bytes);
  const all = pages.join("\n");
  const last = pages[pages.length - 1];
  assert.match(last, /ASSINATURAS/);
  assert.match(last, /CONTRATADA[\s\S]*Editora Teste Ltda[\s\S]*CONTRATANTE[\s\S]*Padaria Teste Ltda/);
  assert.match(last, /Local e data: conforme o registro da assinatura eletrônica de cada parte\./);
  assert.doesNotMatch(all, /_{8,}/);
  assert.ok(all.indexOf("ANEXO OPERACIONAL") < all.indexOf("ASSINATURAS"), "anexo antes das assinaturas");
  assert.doesNotMatch(pages[0], /^CONTRATADA$/m, "caixa das partes omitida: o texto já qualifica as duas partes");
  const anchor = readAnchor(await PDFDocument.load(bytes));
  assert.ok(anchor);
  assert.equal(anchor.signature.page, pages.length);
  assert.equal(anchor.code, CODE);
  assert.equal(anchor.contractor.taxId, "98.765.432/0001-10");
  assert.equal(anchor.contractee.taxId, "12.345.678/0001-95");
});

test("prévia/minuta sem identificador: sem código de verificação (não inventa) e sem carimbo", async () => {
  const pages = await pagesText(await issue(null));
  assert.match(pages[0], /Sem código de verificação: documento ainda não emitido/);
  assert.doesNotMatch(pages.join("\n"), /Cód\. Verificação|Assinado por/);
});

test("splitSignatureTail: retira os traços e a frase de local/data, mantém o Anexo; texto sem traços fica intacto", () => {
  const split = splitSignatureTail(CONTENT);
  assert.deepEqual(split.labels, ["CONTRATANTE", "CONTRATADA"]);
  assert.match(split.localLine ?? "", /^Local e data:/);
  assert.match(split.body, /ANEXO OPERACIONAL/);
  assert.doesNotMatch(split.body, /_{8,}|Local e data/);
  assert.deepEqual(splitSignatureTail("Texto sem assinatura."), { body: "Texto sem assinatura.", localLine: null, labels: [] });
});

test("assinatura: preparação sem folha extra; empresa e cliente carimbados no bloco; marca d'água; versões anteriores intactas", async () => {
  const original = await issue();
  const originalHash = sha(original);
  const pageCount = (await PDFDocument.load(original)).getPageCount();

  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: SIGNERS, documentTitle: "Contrato de teste" });
  assert.equal(prepared.mode, "automatic");
  assert.equal(prepared.layout.appendsSignatureSheet, false);
  assert.equal((await PDFDocument.load(prepared.bytes)).getPageCount(), pageCount, "paginação 'X de Y' preservada");
  assert.deepEqual(validateFields(prepared.layout.fields, SIGNERS, pageCount), []);
  for (const signer of SIGNERS) {
    const own = prepared.layout.fields.filter((field) => field.signerKey === signer.key);
    assert.equal(own.filter((field) => field.kind === "signature" && field.page === pageCount).length, 1);
    assert.equal(own.filter((field) => field.kind === "datetime" && field.page === pageCount).length, 1);
    assert.ok(!own.some((field) => field.kind === "initials" && field.page === pageCount), "sem rubrica na página das assinaturas");
    assert.equal(own.filter((field) => field.kind === "initials").length, pageCount - 1);
  }

  const { png, jpg } = await signatureImages();
  const company = await stampCompanySignature({
    baseBytes: prepared.bytes, fields: prepared.layout.fields.filter((field) => field.signerKey === "contratada-1"),
    hasPlaceholders: true, signerName: "Diretor Teste", signerTitle: "Diretor", signaturePng: png,
    signedAtIso: "2026-12-01T13:05:00.000Z", baseSha256: sha(prepared.bytes),
    evidence: { email: "diretor@exemplo.invalid", authId: "rodada-teste/1", ip: "203.0.113.10" },
  });
  const companyText = (await pagesText(company)).join("\n");
  for (const expected of ["Assinado por: Diretor Teste", "Email: diretor@exemplo.invalid", "CPF/CNPJ: 98.765.432/0001-10",
    "ID de autenticação: rodada-teste/1", "IP: 203.0.113.10", "Data e hora: 01/12/2026 10:05:00 (Brasília)", `Cód. Verificação: ${CODE}`,
    "Validade jurídica: MP 2.200-2/2001, art. 10, § 2º"]) {
    assert.ok(companyText.includes(expected), `carimbo da empresa: ${expected}`);
  }
  assert.match((await PDFDocument.load(company)).getKeywords() ?? "", /jornalir-marca-dagua-v1/, "marca d'água aplicada");

  const appearance = clientFieldsForBase({ final_sha256: sha(company), layout_mode: "automatic", layout_fields: prepared.layout.fields }, sha(company));
  const client = await buildSignedContractPdf({
    originalBytes: company, signatureJpeg: jpg, documentName: "Contrato de teste", signerName: "Maria Cliente",
    signerEmail: "maria@exemplo.invalid", signedAt: "2026-12-01T18:22:00.000Z", originalSha256: sha(company),
    invitationId: "1d63e217-18f8-49ee-a92d-9c27e489b113", sourceIsCumulative: true, externalAppearance: appearance,
    verificationUrl: "https://verificacao.example/verificar-contrato/codigo-de-teste", signerIp: "198.51.100.23",
  });
  const clientDoc = await PDFDocument.load(client);
  assert.equal(clientDoc.getPageCount(), pageCount, "cliente assina no bloco, sem folha extra");
  assert.equal(((clientDoc.getKeywords() ?? "").match(/jornalir-marca-dagua-v1/g) ?? []).length, 1, "marca d'água uma única vez");
  const clientText = (await pagesText(client)).join("\n");
  for (const expected of ["Assinado por: Maria Cliente", "Email: maria@exemplo.invalid", "CPF/CNPJ: 12.345.678/0001-95",
    "ID de autenticação: 1d63e217-18f8-49ee-a92d-9c27e489b113", "IP: 198.51.100.23", "Assinado por: Diretor Teste"]) {
    assert.ok(clientText.includes(expected), `carimbo do cliente: ${expected}`);
  }

  // Segundo signatário externo: folha complementar no mesmo padrão, sem presumir que seja a CONTRATANTE.
  const second = await buildSignedContractPdf({
    originalBytes: client, signatureJpeg: jpg, documentName: "Contrato de teste", signerName: "João Adicional",
    signerEmail: "joao@exemplo.invalid", signedAt: "2026-12-02T10:00:00.000Z", originalSha256: sha(client),
    invitationId: "2e74f328-29a9-4aff-b93e-ad38f59ac224", sourceIsCumulative: true, externalAppearance: null,
  });
  const secondPages = await pagesText(second);
  assert.equal(secondPages.length, pageCount + 1);
  const sheet = secondPages[secondPages.length - 1];
  assert.match(sheet, /FOLHA COMPLEMENTAR DE ASSINATURA/);
  assert.match(sheet, /SIGNATÁRIO ADICIONAL/);
  assert.match(sheet, new RegExp(`Cód\\. Verificação: ${CODE}`));
  assert.doesNotMatch(sheet, /CPF\/CNPJ: 12\.345\.678/);

  assert.equal(sha(original), originalHash, "documento emitido permanece imutável");
});

test("signatários que não cabem na última página: aviso no bloco e folha de assinaturas anterior (sem sobreposição)", async () => {
  const original = await issue();
  const many: SignerSlot[] = [
    // 9 representantes + cliente = 5 linhas de células: não cabem numa página.
    ...Array.from({ length: 9 }, (_, i) => ({ key: `contratada-${i + 1}`, role: "contratada" as const, label: `CONTRATADA - Representante ${i + 1}` })),
    { key: "contratante-1", role: "contratante", label: "CONTRATANTE" },
  ];
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: many, documentTitle: "Contrato de teste" });
  const pages = await pagesText(prepared.bytes);
  assert.equal(prepared.layout.appendsSignatureSheet, true);
  assert.match(pages[pages.length - 2], /As assinaturas deste documento constam da folha de assinaturas ao final\./);
  assert.match(pages[pages.length - 1], /FOLHA DE ASSINATURAS/);
});

test("PDF sem âncora (externo/antigo) continua no fluxo anterior: folha de assinaturas e folha de aceite", async () => {
  const source = await PDFDocument.create();
  source.addPage([595, 842]);
  const bytes = await source.save();
  const prepared = await prepareSignaturePdf({ originalBytes: bytes, signers: SIGNERS, documentTitle: "Externo" });
  assert.equal(prepared.layout.appendsSignatureSheet, true);
  assert.equal(readAnchor(await PDFDocument.load(prepared.bytes)), null);
});
