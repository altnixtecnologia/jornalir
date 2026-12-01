import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";
import { stampCompanySignature } from "./companySignaturePdf";
import type { ExternalSignatureAppearance } from "./externalSignaturePlacement";
import type { GoogleEvidenceSnapshot } from "./googleSignatureEvidence";
import { winAnsiSafe } from "../contracts/contractTemplatePdf";
import {
  BODY_TOP, INK, MARGIN_X, PAGE,
  cellAt, drawBrandWatermark, drawDocumentFooter, drawDocumentHeader, drawEvidenceBlock, drawSignatureCell,
  drawVerificationQr, evidenceLines, isCompleted, readAnchor, wrapText, type DocFonts, type DocumentAnchor,
} from "../contracts/contractDocumentStyle";

export interface SignedPdfInput {
  originalBytes: Uint8Array;
  signatureJpeg: Uint8Array;
  documentName: string;
  signerName: string;
  signerEmail: string;
  signedAt: string;
  originalSha256: string;
  invitationId: string;
  consentVersion?: string;
  sourceIsCumulative?: boolean;
  /** Campos reservados à CONTRATANTE no PDF já assinado pela empresa. */
  externalAppearance?: ExternalSignatureAppearance | null;
  googleEvidence?: GoogleEvidenceSnapshot | null;
  /** Página pública sem nome, CPF, token de convite ou acesso ao PDF. */
  verificationUrl?: string | null;
  /** IP de origem registrado pelo servidor (impresso só quando a impressão do IP estiver autorizada). */
  signerIp?: string | null;
  /** Função DEFINIDA no convite (contratante/testemunha). Nunca deduzida da ordem de assinatura. */
  signerRole?: string | null;
}

function safeText(s: string): string {
  // Helvetica WinAnsi cannot encode exotic Unicode. Do not discard pages;
  // normalize only the displayed signature evidence sheet.
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, " ").slice(0, 110);
}

async function verificationQr(url: string | null | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  // QR da VERSÃO DESTE ACEITE. O hash do PDF resultante é persistido
  // no banco após esta renderização, nunca é obtido de dados do navegador.
  if (!/^https:\/\//.test(url)) throw new Error("Endereço de verificação inválido.");
  const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 220 });
  return Buffer.from(dataUrl.split(",")[1] ?? "", "base64");
}

/**
 * Preserva TODAS as páginas do PDF original e registra a assinatura do cliente. Este arquivo NÃO é uma
 * assinatura digital ICP-Brasil: não há transformação criptográfica PAdES. Um comprovante autônomo também é
 * salvo para auditoria.
 *
 *  - Contrato no PADRÃO DOCUMENTAL (âncora no PDF) e VAGA prevista para a função do convite: assinatura, rubricas e
 *    carimbo técnico (com QR de verificação) no próprio bloco "Assinaturas".
 *  - Padrão documental, participante NÃO previsto na preparação: "Folha complementar de assinatura" no mesmo padrão,
 *    vinculada ao documento (código e paginação do contrato), sem ocupar a vaga de outra pessoa.
 *  - PDF sem âncora (externo/antigo): folha de registro de aceite acrescentada, como antes.
 */
export async function buildSignedContractPdf(input: SignedPdfInput): Promise<Uint8Array> {
  const qrPng = await verificationQr(input.verificationUrl);
  const source = await PDFDocument.load(input.originalBytes, { updateMetadata: false });
  const anchor = readAnchor(source);

  if (anchor && input.externalAppearance?.fields.length) {
    return stampCompanySignature({
      baseBytes: input.originalBytes,
      fields: input.externalAppearance.fields,
      hasPlaceholders: input.externalAppearance.hasPlaceholders,
      signerName: input.signerName,
      signerTitle: "",
      signatureJpeg: input.signatureJpeg,
      signedAtIso: input.signedAt,
      baseSha256: input.originalSha256,
      evidence: { email: input.signerEmail, authId: input.invitationId, ip: input.signerIp ?? null, qrPng },
    });
  }
  if (anchor) return appendComplementarySheet(source, anchor, input, qrPng);

  // O PDF original/da rodada permanece intacto em Storage. Aplicamos a
  // representação visual apenas na NOVA versão, após o OTP e o aceite.
  const workingBytes = input.externalAppearance?.fields.length
    ? await stampCompanySignature({
        baseBytes: input.originalBytes,
        fields: input.externalAppearance.fields,
        hasPlaceholders: input.externalAppearance.hasPlaceholders,
        signerName: input.signerName,
        signerTitle: "CONTRATANTE",
        signatureJpeg: input.signatureJpeg,
        signedAtIso: input.signedAt,
        baseSha256: input.originalSha256,
      })
    : input.originalBytes;
  const pdf = await PDFDocument.load(workingBytes, { updateMetadata: false });
  if (!pdf.getPageCount()) throw new Error("PDF original sem páginas.");
  if (pdf.isEncrypted) throw new Error("PDF protegido não pode receber folha de aceite.");
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.19, 0.29);
  const gray = rgb(0.35, 0.4, 0.46);
  const line = (value: string, y: number, size = 11, emphasized = false) =>
    page.drawText(safeText(value), { x: 48, y, size, font: emphasized ? bold : font, color: emphasized ? ink : gray });

  page.drawRectangle({ x: 40, y: 798, width: 515, height: 5, color: rgb(0.1, 0.35, 0.56) });
  line("REGISTRO DE ACEITE E ASSINATURA ELETRONICA", 765, 15, true);
  line("Esta folha foi anexada ao final das paginas do documento conferido.", 733, 10);
  line("Documento: " + input.documentName, 699);
  line("Signatario: " + input.signerName, 672);
  line("Email confirmado: " + input.signerEmail, 645);
  const time = new Date(input.signedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  line("Data de aceite: " + time + " (Brasilia)", 618);
  line("Versao do consentimento: " + (input.consentVersion ?? "contract-v1"), 591);
  line("Representacao grafica da assinatura:", 549, 12, true);
  page.drawRectangle({ x: 47, y: 332, width: 501, height: 187, borderWidth: 1, borderColor: rgb(0.82,0.85,0.88) });
  const img = await pdf.embedJpg(input.signatureJpeg);
  const scale = Math.min(470 / img.width, 155 / img.height);
  page.drawImage(img, { x: 60 + (470 - img.width * scale) / 2,
    y: 350 + (155 - img.height * scale) / 2,
    width: img.width * scale, height: img.height * scale });
  line(input.sourceIsCumulative ? "SHA-256 do PDF base desta assinatura:" : "SHA-256 do arquivo original:", 288, 10, true);
  line(input.originalSha256, 270, 9);
  line("Convite: " + input.invitationId, 236, 9);
  line("A imagem e o hash demonstram o registro de aceite; nao equivalem,", 193, 10);
  line("isoladamente, a uma assinatura digital qualificada ICP-Brasil.", 176, 10);
  line("O PDF original permanece imutavel e esta folha foi acrescentada.", 150, 10);
  if (input.googleEvidence) {
    line("Google adicional: e-mail " + input.googleEvidence.email, 129, 9);
    line("SHA-256 do ID da conta: " + input.googleEvidence.subjectSha256.slice(0, 32), 112, 9);
    line("Google confirma uso de conta, nao identidade civil ou CPF.", 95, 9);
  }
  if (qrPng) {
    const qr = await pdf.embedPng(qrPng);
    page.drawRectangle({ x: 448, y: 111, width: 101, height: 114, color: rgb(1, 1, 1) });
    page.drawImage(qr, { x: 458, y: 135, width: 82, height: 82 });
    page.drawText("VERIFICAR ACEITE", { x: 453, y: 124, size: 7, font: bold, color: ink });
  }
  pdf.setTitle(safeText("Versão para conferência assinada - " + input.documentName));
  pdf.setSubject("Registro eletrônico de aceite; nao ICP-Brasil");
  return pdf.save({ useObjectStreams: false });
}

/** Signatário adicional de um contrato no padrão documental: folha complementar no mesmo estilo. */
async function appendComplementarySheet(pdf: PDFDocument, anchor: DocumentAnchor, input: SignedPdfInput, qrPng: Uint8Array | null): Promise<Uint8Array> {
  if (pdf.isEncrypted) throw new Error("PDF protegido não pode receber folha de aceite.");
  const fonts: DocFonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    serif: await pdf.embedFont(StandardFonts.TimesRoman),
    serifBold: await pdf.embedFont(StandardFonts.TimesRomanBold),
  };
  const supported = new Set<number>(fonts.serif.getCharacterSet());
  const safe = (text: string): string => winAnsiSafe(text, supported);
  const page = pdf.addPage([PAGE.width, PAGE.height]);
  // A marca d'água só existe em documento concluído; folha acrescentada depois da conclusão a recebe também.
  if (isCompleted(pdf)) await drawBrandWatermark(pdf, page);
  await drawDocumentHeader(pdf, page);
  const sheetNumber = pdf.getPageCount() - anchor.pages;
  drawDocumentFooter(page, fonts.regular, {
    label: safe(anchor.label), client: safe(anchor.client), clientLabel: anchor.contractee.label.charAt(0) + anchor.contractee.label.slice(1).toLowerCase(),
    code: anchor.code, pageLabel: `Folha complementar ${sheetNumber} (contrato com ${anchor.pages} páginas)`,
  });

  let y = BODY_TOP;
  const title = "FOLHA COMPLEMENTAR DE ASSINATURA";
  page.drawText(title, { x: (PAGE.width - fonts.serifBold.widthOfTextAtSize(title, 14)) / 2, y, size: 14, font: fonts.serifBold, color: INK });
  y -= 26;
  const intro = `Assinatura eletrônica de participante não previsto no bloco "Assinaturas" do documento "${input.documentName}", com evidências próprias. Esta folha integra o documento identificado pelo código abaixo e não altera o seu conteúdo.`;
  for (const line of wrapText(safe(intro), fonts.serif, 12, PAGE.width - MARGIN_X * 2)) {
    page.drawText(line, { x: MARGIN_X, y, size: 12, font: fonts.serif, color: INK });
    y -= 16;
  }
  y -= 14;
  const cell = cellAt(y, 0);
  // Função DEFINIDA no convite; sem ela, papel neutro (nunca ocupa o lugar do CONTRATANTE).
  const role = input.signerRole === "testemunha" ? "TESTEMUNHA" : input.signerRole === "contratante" ? `${anchor.contractee.label} (signatário adicional)` : "SIGNATÁRIO ADICIONAL";
  drawSignatureCell(page, fonts, cell, safe(role), safe(input.signerName));
  const img = await pdf.embedJpg(input.signatureJpeg);
  const scale = Math.min(cell.image.width / img.width, cell.image.height / img.height);
  page.drawImage(img, {
    x: cell.image.x + (cell.image.width - img.width * scale) / 2, y: cell.image.y + (cell.image.height - img.height * scale) / 2,
    width: img.width * scale, height: img.height * scale,
  });
  if (qrPng) await drawVerificationQr(pdf, page, fonts, cell.qr, qrPng);
  const lines = evidenceLines({
    // Sem CPF/CNPJ de parte: não se presume que o participante adicional represente a CONTRATANTE.
    signerName: input.signerName, condition: input.signerRole === "testemunha" ? "Testemunha" : "Participante adicional",
    email: input.signerEmail, authId: input.invitationId, ip: input.signerIp ?? null, signedAtIso: input.signedAt, code: anchor.code,
  }).map(safe);
  drawEvidenceBlock(page, fonts, cell.evidence, lines);
  return pdf.save({ useObjectStreams: false });
}
