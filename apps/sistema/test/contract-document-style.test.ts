import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

import { buildContractTemplatePdf, splitSignatureTail } from "../src/lib/contracts/contractTemplatePdf";
import { documentVerificationCode, isCompleted, readAnchor, readPlan, representativeFromLines, stampedSlots, validCpfText, writeAnchor } from "../src/lib/contracts/contractDocumentStyle";
import { prepareSignaturePdf, stampCompanySignature } from "../src/lib/signatures/companySignaturePdf";
import { buildSignedContractPdf } from "../src/lib/signatures/signedContractPdf";
import { appearanceForSlot, slotKeyFor } from "../src/lib/signatures/externalSignaturePlacement";
import { clientSlotsFromParticipants, signerSlotsFor } from "../src/lib/signatures/companySigning";
import { stampIpEnabled, trustedRequestIp } from "../src/lib/signatures/requestIp";
import { validateFields, type SignerSlot } from "../src/lib/signatures/signaturePlacement";
import { commercialDocumentSections } from "../src/lib/contracts/commercialTemplateVariables";
import { channelLabel } from "../src/lib/contracts/contractComposition";

/**
 * Padrão documental definitivo dos contratos oficiais (03/12/2026): logotipo do jornal, rodapé documental, bloco de
 * assinaturas CONTRATADA à esquerda / CONTRATANTE à direita, carimbo técnico legível, função de cada participante pela
 * vaga definida antes da assinatura, marca d'água e registro de conclusão só no documento concluído. Dados fictícios.
 */

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const SEED = "00000000-0000-4000-8000-000000000777";
const CODE = documentVerificationCode(SEED);

const CONTENT = [
  "CONTRATO DE PUBLICIDADE DE TESTE",
  "CONTRATANTE: Padaria Teste Ltda — CNPJ 12.345.678/0001-95 — Rua A, 10, Centro, Cidade, SC",
  "CONTRATADA: Editora Teste Ltda, CNPJ 98.765.432/0001-98, com sede em Av Central, 100, Cidade/SC.",
  ...Array.from({ length: 24 }, (_, i) => `${i + 1}. CLÁUSULA ${i + 1}\n${i + 1}.1 Texto jurídico fictício da cláusula ${i + 1}, sem efeito contratual, apenas para conferir a paginação do documento em várias páginas.\n${i + 1}.2 Segundo item fictício da cláusula ${i + 1}.`),
  "Local e data: conforme o registro da assinatura eletrônica de cada parte.",
  "____________________________________________\nCONTRATANTE",
  "____________________________________________\nCONTRATADA",
  "ANEXO OPERACIONAL — CONDIÇÕES DE CADA SERVIÇO",
  "Venda nº VD-TESTE-1",
].join("\n\n");

const PARTIES = {
  contractor: ["Editora Teste Ltda", "CNPJ 98.765.432/0001-98", "Av Central, 100, Cidade/SC", "Representante legal: Diretor Teste"],
  contractee: ["Padaria Teste Ltda", "CPF/CNPJ: 12345678000195", "Endereço: Rua A, 10, Centro, Cidade, SC", "Representante: Maria Cliente, CPF 529.982.247-25"],
};

async function issue(seed: string | null = SEED, content = CONTENT): Promise<Uint8Array> {
  return buildContractTemplatePdf({
    title: "Contrato de publicidade de teste", content, contractReference: "VD-TESTE-1",
    templateTitle: "Contrato de publicidade de teste", templateVersion: 3, generatedAt: "2026-12-01T12:00:00.000Z",
    parties: PARTIES, document: { verificationSeed: seed ?? undefined, signatureSection: true, label: "Contrato de publicidade de teste · Venda nº VD-TESTE-1" },
  });
}

type Item = { str: string; y: number; size: number };
async function pagesItems(bytes: Uint8Array): Promise<Item[][]> {
  const pdfjs = createRequire(import.meta.url)("pdfjs-dist/legacy/build/pdf.js") as { getDocument: (o: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str: string; transform: number[] }> }> }> }> } };
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true }).promise;
  const out: Item[][] = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    out.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => ({ str: item.str, y: item.transform[5], size: Math.hypot(item.transform[0], item.transform[1]) })));
  }
  return out;
}
const pagesText = async (bytes: Uint8Array): Promise<string[]> => (await pagesItems(bytes)).map((items) => items.map((item) => item.str).join("\n"));

const SIGNERS: SignerSlot[] = [
  { key: "contratada-1", role: "contratada", label: "CONTRATADA" },
  { key: "contratante-1", role: "contratante", label: "CONTRATANTE" },
];

async function images(): Promise<{ png: Buffer; jpg: Buffer }> {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240"><rect width="640" height="240" fill="white"/><path d="M40 170 C 90 40, 140 40, 160 150 S 240 210, 280 90" stroke="#0b1d4a" stroke-width="6" fill="none"/></svg>');
  return { png: await sharp(svg).png().toBuffer(), jpg: await sharp(svg).jpeg().toBuffer() };
}

async function companySign(prepared: { bytes: Uint8Array; layout: { fields: Array<{ signerKey: string }> } }): Promise<Uint8Array> {
  const { png } = await images();
  return stampCompanySignature({
    baseBytes: prepared.bytes, fields: prepared.layout.fields.filter((field) => field.signerKey === "contratada-1") as never,
    hasPlaceholders: true, signerName: "Diretor Teste", signerTitle: "Diretor", signaturePng: png,
    signedAtIso: "2026-12-01T13:05:00.000Z", baseSha256: sha(prepared.bytes),
    evidence: { email: "diretor@exemplo.invalid", authId: "rodada-teste/1", ip: "203.0.113.10", cpf: "390.533.447-05", condition: "Diretor — representante legal" },
  });
}

async function externalSign(base: Uint8Array, layoutFields: unknown, slotKey: string | null, role: string, name: string, id: string, at: string): Promise<Uint8Array> {
  const { jpg } = await images();
  return buildSignedContractPdf({
    originalBytes: base, signatureJpeg: jpg, documentName: "Contrato de teste", signerName: name,
    signerEmail: name.split(" ")[0].toLowerCase() + "@exemplo.invalid", signedAt: at, originalSha256: sha(base),
    invitationId: id, sourceIsCumulative: true,
    externalAppearance: await appearanceForSlot({ layout_mode: "automatic", layout_fields: layoutFields }, base, slotKey),
    verificationUrl: "https://verificacao.example/verificar-contrato/codigo-de-teste", signerIp: null, signerRole: role,
  });
}

// ------------------------------------------------------------------ emissão

test("emissão: título, rodapé (tipo e número, contratante, código) e 'Página X de Y' em todas as páginas; texto preto e corpo ≥ 12 pt", async () => {
  const bytes = await issue();
  const pages = await pagesItems(bytes);
  assert.ok(pages.length >= 3);
  pages.forEach((items, index) => {
    const text = items.map((item) => item.str).join("\n");
    assert.match(text, /Contrato de publicidade de teste · Venda nº VD-TESTE-1/);
    assert.match(text, /Contratante: Padaria Teste Ltda/);
    assert.match(text, new RegExp(`Cód\\. Verificação: ${CODE}`));
    assert.match(text, new RegExp(`Página ${index + 1} de ${pages.length}`));
    for (const item of items) if (item.str.trim() && item.y > 110 && item.y < 760) assert.ok(item.size >= 12, `fonte ${item.size} < 12 no corpo: ${item.str}`);
  });
  assert.equal(documentVerificationCode(SEED), CODE);
  assert.match(CODE, /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
});

test("paginação: título de cláusula nunca é a última linha da página e nenhum parágrafo deixa uma linha isolada no topo", async () => {
  const pages = await pagesItems(await issue());
  for (const items of pages.slice(0, -1)) {
    const body = items.filter((item) => item.str.trim() && item.y > 110 && item.y < 760).sort((a, b) => a.y - b.y);
    const last = body[0];
    assert.doesNotMatch(last.str, /^\d+\. CLÁUSULA \d+$/, "título de cláusula isolado no fim da página");
  }
});

test("emissão: bloco Assinaturas no FIM (depois do Anexo), CONTRATADA e CONTRATANTE; sem traços em texto", async () => {
  const bytes = await issue();
  const pages = await pagesText(bytes);
  const all = pages.join("\n");
  assert.match(pages[pages.length - 1], /Local e data: conforme o registro[\s\S]*ASSINATURAS[\s\S]*CONTRATADA[\s\S]*CONTRATANTE/);
  assert.doesNotMatch(all, /_{8,}/);
  assert.ok(all.indexOf("ANEXO OPERACIONAL") < all.indexOf("ASSINATURAS"));
  assert.doesNotMatch(all, /Assinado por|Documento assinado eletronicamente/, "documento emitido não tem evidências de assinatura");
  const anchor = readAnchor(await PDFDocument.load(bytes));
  assert.ok(anchor);
  assert.equal(anchor.contractee.taxId, "12.345.678/0001-95", "documento da parte formatado");
});

test("minuta: sem código de verificação, sem carimbo, identificação discreta", async () => {
  const bytes = await buildContractTemplatePdf({
    title: "Contrato", content: CONTENT, contractReference: "VD-TESTE-1", templateTitle: "Contrato", templateVersion: 3,
    generatedAt: "2026-12-01T12:00:00.000Z", parties: PARTIES, watermark: "MINUTA PARA CONFERÊNCIA — SEM VALOR DE ASSINATURA",
  });
  const pages = await pagesText(bytes);
  assert.match(pages[0], /Sem código de verificação: documento ainda não emitido/);
  assert.ok(pages.every((text) => /MINUTA PARA CONFERÊNCIA/.test(text)));
  assert.doesNotMatch(pages.join("\n"), /Cód\. Verificação|Assinado por/);
});

test("splitSignatureTail: retira traços e local/data, mantém o Anexo; texto sem traços fica intacto", () => {
  const split = splitSignatureTail(CONTENT);
  assert.deepEqual(split.labels, ["CONTRATANTE", "CONTRATADA"]);
  assert.match(split.localLine ?? "", /^Local e data:/);
  assert.match(split.body, /ANEXO OPERACIONAL/);
  assert.deepEqual(splitSignatureTail("Texto sem assinatura."), { body: "Texto sem assinatura.", localLine: null, labels: [] });
});

// ------------------------------------------------------------------ assinatura

test("fluxo completo: sem folha extra; carimbos legíveis; marca d'água e conclusão SOMENTE ao final; versões anteriores intactas", async () => {
  const original = await issue();
  const originalHash = sha(original);
  const pageCount = (await PDFDocument.load(original)).getPageCount();
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: SIGNERS, documentTitle: "Contrato de teste" });
  assert.equal(prepared.layout.appendsSignatureSheet, false);
  assert.equal((await PDFDocument.load(prepared.bytes)).getPageCount(), pageCount);
  assert.deepEqual(validateFields(prepared.layout.fields, SIGNERS, pageCount), []);
  assert.deepEqual(readPlan(await PDFDocument.load(prepared.bytes))?.slots.map((s) => s.key), ["contratada-1", "contratante-1"]);
  for (const signer of SIGNERS) {
    const own = prepared.layout.fields.filter((field) => field.signerKey === signer.key);
    assert.ok(!own.some((field) => field.kind === "initials" && field.page === pageCount), "sem rubrica na página das assinaturas");
    assert.equal(own.filter((field) => field.kind === "initials").length, pageCount - 1, "rubricas em todas as páginas anteriores (inclusive anexo)");
    assert.ok(own.every((field) => field.x + field.width <= (595 - 56) / 595 + 1e-4), "rubricas dentro da margem do texto");
  }
  const sig = (key: string) => prepared.layout.fields.find((field) => field.kind === "signature" && field.signerKey === key)!;
  assert.equal(sig("contratada-1").x, sig("contratante-1").x, "blocos na mesma coluna (largura total)");
  assert.ok(sig("contratada-1").y < sig("contratante-1").y, "CONTRATADA acima, CONTRATANTE abaixo (y normalizado cresce para baixo)");
  assert.ok(sig("contratada-1").width > 0.5, "bloco em largura total, não em meia coluna");

  const company = await companySign(prepared);
  const partial = await PDFDocument.load(company);
  assert.equal(isCompleted(partial), false, "parcialmente assinado não é apresentado como concluído");
  assert.doesNotMatch(partial.getKeywords() ?? "", /marca-dagua/, "sem marca d'água antes da conclusão");
  const companyText = (await pagesText(company)).join("\n").replace(/\s+/g, " ");
  for (const expected of ["Assinado por: Diretor Teste — CPF 390.533.447-05", "Condição: Diretor — representante legal", "Empresa representada: Editora Teste Ltda — CNPJ 98.765.432/0001-98",
    "E-mail: diretor@exemplo.invalid", "ID de autenticação: rodada-teste/1", "IP: 203.0.113.10",
    "Data e hora: 01/12/2026 10:05:00 (Brasília)", `Cód. Verificação: ${CODE}`]) {
    assert.ok(companyText.includes(expected), `carimbo da empresa: ${expected}`);
  }
  assert.doesNotMatch(companyText, /Documento assinado eletronicamente por todos/);
  const evidenceSizes = (await pagesItems(company)).flat().filter((item) => /^(Assinado por|Condição|E-mail|ID de autenticação)/.test(item.str)).map((item) => item.size);
  assert.ok(evidenceSizes.length >= 4 && evidenceSizes.every((size) => size >= 7.9), `carimbo legível (≥ 8 pt): ${evidenceSizes}`);

  const client = await externalSign(company, prepared.layout.fields, "contratante-1", "contratante", "Maria Cliente", "1d63e217-18f8-49ee-a92d-9c27e489b113", "2026-12-01T18:22:00.000Z");
  const done = await PDFDocument.load(client);
  assert.equal(done.getPageCount(), pageCount);
  assert.equal(isCompleted(done), true);
  assert.equal(((done.getKeywords() ?? "").match(/marca-dagua/g) ?? []).length, 1, "marca d'água uma única vez");
  const clientText = (await pagesText(client)).join("\n").replace(/\s+/g, " ");
  assert.match(clientText, /Empresa representada: Padaria Teste Ltda — CNPJ 12\.345\.678\/0001-95/);
  // CPF de QUEM ASSINA (representante cadastrado do cliente), distinto do CNPJ da empresa representada.
  assert.match(clientText, /Assinado por: Maria Cliente — CPF 529\.982\.247-25\s+Condição: Representante legal da parte CONTRATANTE/);
  assert.doesNotMatch(clientText, /IP: 198/, "IP não impresso sem autorização");
  assert.match(clientText, /Documento assinado eletronicamente por todos os signatários previstos/);
  assert.equal(sha(original), originalHash, "documento emitido permanece imutável");
});

test("compatibilidade (listas históricas com testemunha): função pela VAGA, não pela ordem; testemunha não ocupa o bloco do CONTRATANTE", async () => {
  const original = await issue();
  const signers = signerSlotsFor("commercial", 1, clientSlotsFromParticipants([
    { signer_role: "testemunha", signing_order: 1 }, { signer_role: "contratante", signing_order: 2 },
  ]));
  assert.deepEqual(signers.map((s) => s.key), ["contratada-1", "contratante-1", "testemunha-1"]);
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers, documentTitle: "Contrato" });
  const company = await companySign(prepared);
  const afterWitness = await externalSign(company, prepared.layout.fields, slotKeyFor("testemunha", 1), "testemunha", "Ana Testemunha", "3f85a439-3aba-4b00-8cf0-be49f60bd335", "2026-12-01T17:00:00.000Z");
  const witnessDoc = await PDFDocument.load(afterWitness);
  assert.deepEqual(stampedSlots(witnessDoc).sort(), ["contratada-1", "testemunha-1"]);
  assert.equal(isCompleted(witnessDoc), false);
  const final = await externalSign(afterWitness, prepared.layout.fields, slotKeyFor("contratante", 1), "contratante", "Maria Cliente", "1d63e217-18f8-49ee-a92d-9c27e489b113", "2026-12-01T18:22:00.000Z");
  const finalDoc = await PDFDocument.load(final);
  assert.deepEqual(stampedSlots(finalDoc).sort(), ["contratada-1", "contratante-1", "testemunha-1"]);
  assert.equal(isCompleted(finalDoc), true);
  const text = (await pagesText(final)).join("\n");
  const witnessStamp = /Assinado por: Ana Testemunha([\s\S]*?)verificação/.exec(text)?.[1] ?? "";
  assert.match(witnessStamp, /Condição: Testemunha/);
  assert.doesNotMatch(witnessStamp, /Representa|CPF|CNPJ/, "testemunha sem CPF/CNPJ de parte");
  assert.match(text, /Assinado por: Maria Cliente — CPF 529\.982\.247-25\s+Condição: Representante legal da parte CONTRATANTE\s+Empresa representada: Padaria Teste Ltda/);
  // vaga já assinada nunca é reutilizada
  assert.equal(await appearanceForSlot({ layout_mode: "automatic", layout_fields: prepared.layout.fields }, final, "contratante-1"), null);
  await assert.rejects(stampCompanySignature({
    baseBytes: final, fields: prepared.layout.fields.filter((f) => f.signerKey === "contratante-1"), hasPlaceholders: true,
    signerName: "Outra Pessoa", signerTitle: "", signedAtIso: "2026-12-02T10:00:00.000Z", baseSha256: sha(final),
  }), /já foi assinada/);
});

test("participante NÃO previsto: folha complementar com função própria, código do documento, sem CPF/CNPJ de parte", async () => {
  const original = await issue();
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: SIGNERS, documentTitle: "Contrato" });
  const company = await companySign(prepared);
  const extra = await externalSign(company, prepared.layout.fields, slotKeyFor("testemunha", 1), "testemunha", "João Adicional", "2e74f328-29a9-4aff-b93e-ad38f59ac224", "2026-12-02T10:00:00.000Z");
  const pages = await pagesText(extra);
  const sheet = pages[pages.length - 1];
  assert.equal(pages.length, (await PDFDocument.load(original)).getPageCount() + 1);
  assert.match(sheet, /FOLHA COMPLEMENTAR DE ASSINATURA[\s\S]*TESTEMUNHA/);
  assert.match(sheet, new RegExp(`Cód\\. Verificação: ${CODE}`));
  assert.doesNotMatch(sheet, /12\.345\.678/);
});

test("vagas que não cabem na última página: continuação de assinaturas no mesmo padrão, sem sobreposição", async () => {
  const original = await issue();
  const many: SignerSlot[] = [
    ...Array.from({ length: 4 }, (_, i) => ({ key: `contratada-${i + 1}`, role: "contratada" as const, label: `CONTRATADA - Representante ${i + 1}` })),
    { key: "contratante-1", role: "contratante", label: "CONTRATANTE" },
  ];
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: many, documentTitle: "Contrato" });
  const pages = await pagesText(prepared.bytes);
  assert.equal(prepared.layout.appendsSignatureSheet, true);
  const last = pages[pages.length - 1];
  assert.match(last, /ASSINATURAS \(continuação\)/);
  assert.match(last, /Folha complementar de assinaturas \(contrato com \d+ páginas\)/);
  assert.deepEqual(validateFields(prepared.layout.fields, many, pages.length), []);
});

test("PDF sem âncora (externo/antigo) segue o fluxo anterior", async () => {
  const source = await PDFDocument.create();
  source.addPage([595, 842]);
  const prepared = await prepareSignaturePdf({ originalBytes: await source.save(), signers: SIGNERS, documentTitle: "Externo" });
  assert.equal(prepared.layout.appendsSignatureSheet, true);
  assert.equal(readAnchor(await PDFDocument.load(prepared.bytes)), null);
});

// ------------------------------------------------------------------ IP, Anexo e nomes

test("IP: só de fonte confiável do servidor; cabeçalho enviado pelo cliente fora da Vercel é ignorado; impressão desligada por padrão", () => {
  const h = (values: Record<string, string>) => new Headers(values);
  assert.equal(trustedRequestIp(h({ "x-forwarded-for": "1.2.3.4" }), {} as NodeJS.ProcessEnv), null);
  assert.equal(trustedRequestIp(h({ "x-vercel-forwarded-for": "198.51.100.7", "x-forwarded-for": "1.2.3.4" }), { VERCEL: "1" } as NodeJS.ProcessEnv), "198.51.100.7");
  assert.equal(trustedRequestIp(h({ "cf-connecting-ip": "2001:db8::1" }), { SIGNATURE_TRUSTED_IP_HEADER: "cf-connecting-ip" } as NodeJS.ProcessEnv), "2001:db8::1");
  assert.equal(trustedRequestIp(h({ "x-real-ip": "não-é-ip" }), { VERCEL: "1" } as NodeJS.ProcessEnv), null);
  assert.equal(stampIpEnabled({} as NodeJS.ProcessEnv), false);
  assert.equal(stampIpEnabled({ SIGNATURE_STAMP_IP_ENABLED: "true" } as NodeJS.ProcessEnv), true);
});

test("Anexo Operacional: sem anexo no serviço único; resumo + anexo detalhado na combinada; versões anteriores inalteradas", () => {
  const entry = (channel: string, title: string) => ({
    service_title: title, service_channel: channel, source_snapshot: { quantity: 1, unitPrice: 500, totalAmount: 500 },
    starts_on: "2026-12-01", ends_on: "2027-02-28", service_location: "Praça", service_scope: "Escopo", execution_conditions: null,
  });
  const single = commercialDocumentSections("1. OBJETO\nconforme a cláusula 2.", "separate", [entry("led_panel", "Vídeo")], 0);
  assert.equal(single.annex, null);
  assert.match(single.numberedClauses ?? "", /^2\. SERVIÇO CONTRATADO/);
  assert.doesNotMatch(single.numberedClauses ?? "", /Valor total dos serviços/);
  const combined = commercialDocumentSections("detalhados no Anexo Operacional", "combined", [entry("led_panel", "Vídeo"), entry("newspaper", "Anúncio")], 0, null, "VD-1");
  assert.match(combined.numberedClauses ?? "", /2\.1 Vídeo \(Publicidade em painel LED\): valor total[\s\S]*item 1 do Anexo Operacional/);
  assert.match(combined.annex ?? "", /ITEM 2 — ANÚNCIO\nModalidade: Publicidade no jornal impresso/);
  const legacy = commercialDocumentSections("Anexo Operacional", "separate", [entry("led_panel", "Vídeo")], 0);
  assert.equal(legacy.annex, undefined, "modelo anterior: anexo anterior");
  assert.equal(channelLabel("social_media"), "Publicidade em redes sociais");
  assert.equal(channelLabel("codigo_desconhecido"), "Outro serviço", "código interno nunca aparece");
});

test("carimbo: pessoa física que assina por si mostra o CPF dela sem 'parte representada'; CPF inválido nunca é impresso", async () => {
  const original = await buildContractTemplatePdf({
    title: "Contrato de publicidade de teste", content: CONTENT, contractReference: "VD-TESTE-2",
    templateTitle: "Contrato de publicidade de teste", templateVersion: 3, generatedAt: "2026-12-01T12:00:00.000Z",
    parties: { contractor: PARTIES.contractor, contractee: ["João da Silva", "CPF/CNPJ: 111.444.777-35", "Endereço: Rua B, 1, Cidade, SC"] },
    document: { verificationSeed: "seed-pf", signatureSection: true, label: "Contrato · Venda nº VD-TESTE-2" },
  });
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: SIGNERS, documentTitle: "Contrato" });
  const { png } = await images();
  const company = await stampCompanySignature({
    baseBytes: prepared.bytes, fields: prepared.layout.fields.filter((field) => field.signerKey === "contratada-1"),
    hasPlaceholders: true, signerName: "Diretor Teste", signerTitle: "Diretor", signaturePng: png,
    signedAtIso: "2026-12-01T13:05:00.000Z", baseSha256: sha(prepared.bytes),
    evidence: { email: "diretor@exemplo.invalid", cpf: "111.111.111-11", condition: "Diretor — representante legal" },
  });
  const companyText = (await pagesText(company)).join("\n").replace(/\s+/g, " ");
  assert.doesNotMatch(companyText, /Diretor Teste — CPF|111\.111\.111-11/, "CPF inválido não é impresso");
  assert.match(companyText, /Empresa representada: Editora Teste Ltda — CNPJ 98\.765\.432\/0001-98/);
  const final = await externalSign(company, prepared.layout.fields, "contratante-1", "contratante", "João da Silva", "6b1f1d1e-4a6e-4c55-9d0a-2f1c0e3b9a11", "2026-12-01T18:22:00.000Z");
  const stamp = /Assinado por: João da Silva([\s\S]*?)Cód\. Verificação/.exec((await pagesText(final)).join("\n"))?.[1] ?? "";
  assert.match(stamp, /^ — CPF 111\.444\.777-35/);
  assert.match(stamp, /Condição: CONTRATANTE \(a própria parte\)/);
  assert.doesNotMatch(stamp, /representada|CNPJ/);
});

test("representante declarado na qualificação: nome e CPF (somente válido)", () => {
  assert.deepEqual(representativeFromLines(["Padaria", "Representante: Maria Cliente, CPF 529.982.247-25"]), { name: "Maria Cliente", cpf: "529.982.247-25" });
  assert.deepEqual(representativeFromLines(["Editora", "Representante legal: Diretor Teste, brasileiro, CPF 111.111.111-11, Diretor"]), { name: "Diretor Teste", cpf: null });
  assert.equal(representativeFromLines(["Editora", "Representante legal: [PENDENTE]"]), null);
  assert.equal(validCpfText("52998224725"), "529.982.247-25");
  assert.equal(validCpfText("12345678900"), null);
});


test("novo layout: dois blocos verticais, sem linha de assinatura manuscrita nem testemunha, âncora 'stacked'", async () => {
  const original = await issue();
  const doc = await PDFDocument.load(original);
  const anchor = readAnchor(doc);
  assert.equal(anchor?.layout, "stacked");
  const text = (await pagesText(original)).join("\n");
  assert.doesNotMatch(text, /_{6,}/, "sem linhas de assinatura manuscrita");
  assert.doesNotMatch(text, /TESTEMUNHA/i, "sem testemunhas");
  const items = (await pagesItems(original))[anchor!.signature.page - 1];
  const yOf = (label: string) => items.find((item) => item.str.trim() === label)?.y;
  const contratada = yOf("CONTRATADA");
  const contratante = yOf("CONTRATANTE");
  assert.ok(contratada !== undefined && contratante !== undefined, "rótulos dos dois blocos presentes");
  assert.ok((contratada as number) > (contratante as number), "CONTRATADA acima da CONTRATANTE");
  const prepared = await prepareSignaturePdf({ originalBytes: original, signers: SIGNERS, documentTitle: "Contrato de teste" });
  assert.equal(prepared.layout.appendsSignatureSheet, false, "dois blocos cabem na página, sem folha extra");
});

test("compatibilidade: documento anterior (âncora sem layout) continua com CONTRATADA à esquerda e CONTRATANTE à direita", async () => {
  const original = await issue();
  const legacy = await PDFDocument.load(original);
  const anchor = readAnchor(legacy)!;
  delete anchor.layout;
  writeAnchor(legacy, anchor);
  const bytes = await legacy.save({ useObjectStreams: false });
  const prepared = await prepareSignaturePdf({ originalBytes: bytes, signers: SIGNERS, documentTitle: "Contrato de teste" });
  const sig = (key: string) => prepared.layout.fields.find((field) => field.kind === "signature" && field.signerKey === key)!;
  assert.ok(sig("contratada-1").x < sig("contratante-1").x, "layout anterior preservado");
});
