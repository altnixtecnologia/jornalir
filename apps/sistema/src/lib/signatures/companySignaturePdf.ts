import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { winAnsiSafe } from "../contracts/contractTemplatePdf";
import {
  CELL_HEIGHT, INITIALS_BAND, MARGIN_X, PAGE,
  applyBrandWatermarkOnce, cellGeometry, drawEvidenceBlock, drawSignatureCell, evidenceLines, readAnchor, rowsFor,
  type DocFonts, type DocumentAnchor,
} from "../contracts/contractDocumentStyle";
import {
  PAGE_MARGIN,
  autoLayout,
  initialsOf,
  manualLayout,
  type LayoutResult,
  type PlacedField,
  type SignerSlot,
} from "./signaturePlacement";

/**
 * PDF de assinatura da EMPRESA (Etapa 3A). Duas operações:
 *
 *  1. `prepareSignaturePdf` — gera o PDF PREPARADO: modelo interno (automático)
 *     = páginas originais + "Folha de assinaturas" com as caixas dos signatários;
 *     PDF externo/modelo especial (manual) = o próprio original, sem página
 *     acrescentada, com os campos salvos para a versão do modelo.
 *     NADA é assinado nem carimbado aqui (nenhuma rubrica antes da confirmação).
 *  2. `stampCompanySignature` — SOMENTE após o signatário confirmar: aplica a
 *     rubrica nas páginas, a assinatura (PNG = representação visual), o nome e
 *     a data/hora nos campos dele. Cumulativo: parte do PDF anterior da rodada.
 *
 * Isto NÃO é assinatura digital qualificada (ICP-Brasil/PAdES): é registro
 * gráfico de uma confirmação eletrônica, cuja prova é o conjunto hash +
 * autoria + data/hora + auditoria gravados no banco.
 */

export interface PreparedSignaturePdf {
  bytes: Uint8Array;
  layout: LayoutResult;
  contentPageCount: number;
  mode: "automatic" | "manual";
}

const INK = rgb(0.12, 0.19, 0.29);
const GRAY = rgb(0.4, 0.45, 0.5);
const LIGHT = rgb(0.82, 0.85, 0.88);
const WHITE = rgb(1, 1, 1);

interface Fonts extends DocFonts {
  supported: Set<number>;
}

async function loadFonts(pdf: PDFDocument): Promise<Fonts> {
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  return { regular, bold, serif, serifBold, supported: new Set<number>(regular.getCharacterSet()) };
}

const round4 = (value: number): number => Math.round(value * 10000) / 10000;

function normalizedField(kind: PlacedField["kind"], signerKey: string, page: number, rect: { x: number; y: number; width: number; height: number }): PlacedField {
  return {
    kind, signerKey, page,
    x: round4(rect.x / PAGE.width), y: round4((PAGE.height - (rect.y + rect.height)) / PAGE.height),
    width: round4(rect.width / PAGE.width), height: round4(rect.height / PAGE.height),
  };
}

function partyOf(anchor: DocumentAnchor, signerKey: string): DocumentAnchor["contractor"] | null {
  if (signerKey.startsWith("contratada")) return anchor.contractor;
  if (signerKey.startsWith("contratante")) return anchor.contractee;
  return null;
}

/**
 * Layout do PADRÃO DOCUMENTAL: redesenha as células da área "Assinaturas" (última página) para os signatários
 * reais da rodada — CONTRATADA (um ou mais representantes) e CONTRATANTE, duas por linha — e reserva, sob cada
 * assinatura, o espaço do carimbo técnico (campo "datetime"). Rubricas na faixa própria acima do rodapé de cada
 * página anterior. Se os signatários não couberem na última página, devolve null e o fluxo anterior (folha de
 * assinaturas acrescentada) é usado, com um aviso no lugar do bloco.
 */
async function prepareAnchoredLayout(
  pdf: PDFDocument, anchor: DocumentAnchor, signers: SignerSlot[], fonts: Fonts, safe: (text: string) => string,
): Promise<LayoutResult | null> {
  const pageIndex = anchor.signature.page - 1;
  const page = pdf.getPage(pageIndex);
  const areaTop = anchor.signature.top;
  // Limpa as células genéricas desenhadas na emissão (somente nesta versão PREPARADA; o original fica intacto).
  page.drawRectangle({ x: MARGIN_X - 4, y: areaTop - CELL_HEIGHT - 2, width: PAGE.width - MARGIN_X * 2 + 8, height: CELL_HEIGHT + 4, color: WHITE });
  if (areaTop - rowsFor(signers.length) * CELL_HEIGHT < anchor.signature.floor) {
    page.drawText(safe("As assinaturas deste documento constam da folha de assinaturas ao final."), {
      x: MARGIN_X, y: areaTop - 20, size: 10, font: fonts.serif, color: INK,
    });
    return null;
  }

  const fields: PlacedField[] = [];
  signers.forEach((signer, index) => {
    const cell = cellGeometry(areaTop, index);
    const party = partyOf(anchor, signer.key);
    const label = signer.role === "contratada"
      ? signer.label.replace(/^CONTRATADA/, anchor.contractor.label)
      : signer.role === "contratante" ? signer.label.replace(/^CONTRATANTE/i, anchor.contractee.label) : signer.label;
    drawSignatureCell(page, fonts, cell, safe(label), safe(party?.name ?? ""), false);
    fields.push(normalizedField("signature", signer.key, pageIndex + 1, cell.image));
    fields.push(normalizedField("datetime", signer.key, pageIndex + 1, cell.evidence));
  });

  // Rubricas: uma casinha por signatário, alinhadas à direita na faixa entre o corpo e o rodapé.
  const gap = 0.012;
  const width = Math.min(0.085, (0.5 - gap * (signers.length - 1)) / signers.length);
  const total = signers.length * width + (signers.length - 1) * gap;
  const startX = 1 - PAGE_MARGIN.right - total;
  const top = (PAGE.height - INITIALS_BAND.top) / PAGE.height;
  const height = (INITIALS_BAND.top - INITIALS_BAND.bottom) / PAGE.height;
  for (let pageNumber = 1; pageNumber <= pdf.getPageCount(); pageNumber += 1) {
    if (pageNumber === pageIndex + 1) continue; // a página das assinaturas não recebe rubrica
    signers.forEach((signer, index) => {
      fields.push({ kind: "initials", signerKey: signer.key, page: pageNumber, x: round4(startX + index * (width + gap)), y: round4(top), width: round4(width), height: round4(height) });
    });
  }
  return { fields, appendsSignatureSheet: false, totalPages: pdf.getPageCount() };
}

function toRect(page: PDFPage, field: PlacedField): { x: number; y: number; width: number; height: number } {
  const { width, height } = page.getSize();
  return {
    x: field.x * width,
    y: height - (field.y + field.height) * height,
    width: field.width * width,
    height: field.height * height,
  };
}

function assertUsable(pdf: PDFDocument): void {
  if (pdf.isEncrypted) throw new Error("PDF protegido por senha não pode receber assinatura.");
  if (pdf.getPageCount() < 1) throw new Error("PDF sem páginas.");
}

export async function prepareSignaturePdf(input: {
  originalBytes: Uint8Array;
  signers: SignerSlot[];
  documentTitle: string;
  /** Campos salvos para a versão do modelo (PDF externo/modelo especial). Sem isto, layout automático. */
  manualFields?: PlacedField[];
}): Promise<PreparedSignaturePdf> {
  const pdf = await PDFDocument.load(input.originalBytes, { updateMetadata: false });
  assertUsable(pdf);
  const contentPageCount = pdf.getPageCount();

  if (input.manualFields && input.manualFields.length > 0) {
    const layout = manualLayout(contentPageCount, input.signers, input.manualFields);
    return { bytes: await pdf.save({ useObjectStreams: false }), layout, contentPageCount, mode: "manual" };
  }

  const fonts = await loadFonts(pdf);
  const safe = (text: string) => winAnsiSafe(text, fonts.supported);

  // Contrato oficial no padrão documental: assinaturas na última página do próprio contrato (sem folha extra).
  const anchor = readAnchor(pdf);
  if (anchor) {
    const anchored = await prepareAnchoredLayout(pdf, anchor, input.signers, fonts, safe);
    if (anchored) return { bytes: await pdf.save({ useObjectStreams: false }), layout: anchored, contentPageCount, mode: "automatic" };
  }

  const layout = autoLayout(contentPageCount, input.signers);
  const first = pdf.getPage(0).getSize();
  const page = pdf.addPage([first.width, first.height]);

  page.drawRectangle({ x: 0, y: first.height - 6, width: first.width, height: 6, color: rgb(0.1, 0.35, 0.56) });
  page.drawText("FOLHA DE ASSINATURAS", { x: 0.06 * first.width, y: first.height - 0.075 * first.height, size: 15, font: fonts.bold, color: INK });
  page.drawText(safe(`Documento: ${input.documentTitle}`).slice(0, 100), { x: 0.06 * first.width, y: first.height - 0.105 * first.height, size: 9, font: fonts.regular, color: GRAY });
  page.drawText(safe("As assinaturas e rubricas abaixo só aparecem após a confirmação eletrônica de cada signatário."), {
    x: 0.06 * first.width, y: first.height - 0.12 * first.height, size: 8, font: fonts.regular, color: GRAY,
  });

  for (const signer of input.signers) {
    const box = layout.fields.find((field) => field.kind === "signature" && field.signerKey === signer.key);
    if (!box) continue;
    const rect = toRect(page, box);
    page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, borderWidth: 0.8, borderColor: LIGHT, color: WHITE });
    page.drawText(safe(signer.label).slice(0, 60), { x: rect.x + 6, y: rect.y + rect.height - 14, size: 9, font: fonts.bold, color: INK });
    page.drawText(safe("Assinatura pendente"), { x: rect.x + 6, y: rect.y + 6, size: 8, font: fonts.regular, color: LIGHT });
    const stamp = layout.fields.find((field) => field.kind === "datetime" && field.signerKey === signer.key);
    if (stamp) {
      const stampRect = toRect(page, stamp);
      page.drawLine({ start: { x: stampRect.x, y: stampRect.y }, end: { x: stampRect.x + stampRect.width, y: stampRect.y }, thickness: 0.5, color: LIGHT });
    }
  }

  return { bytes: await pdf.save({ useObjectStreams: false }), layout, contentPageCount, mode: "automatic" };
}

export interface StampInput {
  /** PDF anterior da rodada (preparado ou já com assinaturas de outros signatários). */
  baseBytes: Uint8Array;
  fields: PlacedField[];
  /** Modo automático: a caixa tem texto "pendente" que precisa ser coberto. */
  hasPlaceholders: boolean;
  signerName: string;
  /** Linha sob o nome (cargo/qualificação). */
  signerTitle: string;
  /** PNG cadastrado (representação visual). Opcional: sem ele, usa o nome em texto. */
  signaturePng?: Uint8Array;
  /** Desenho do cliente convertido em JPEG no fluxo externo já existente. */
  signatureJpeg?: Uint8Array;
  signedAtIso: string;
  baseSha256: string;
  /**
   * Evidências do carimbo técnico (padrão documental). O CPF/CNPJ, se não informado, vem da qualificação da parte
   * gravada na emissão; o código de verificação vem sempre do próprio documento. Campos ausentes não são impressos.
   */
  evidence?: { email?: string | null; taxId?: string | null; authId?: string | null; ip?: string | null; qrPng?: Uint8Array | null };
}

function formatBrasilia(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }).replace(", ", " ");
}

function fitText(font: PDFFont, text: string, size: number, maxWidth: number): string {
  let current = text;
  while (current.length > 1 && font.widthOfTextAtSize(current, size) > maxWidth) current = current.slice(0, -1);
  return current;
}

export async function stampCompanySignature(input: StampInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(input.baseBytes, { updateMetadata: false });
  assertUsable(pdf);
  const fonts = await loadFonts(pdf);
  const safe = (text: string) => winAnsiSafe(text, fonts.supported);
  const picture = input.signaturePng
    ? await pdf.embedPng(input.signaturePng)
    : input.signatureJpeg ? await pdf.embedJpg(input.signatureJpeg) : undefined;
  const name = safe(input.signerName);
  const when = formatBrasilia(input.signedAtIso);

  const drawImageFit = (page: PDFPage, rect: { x: number; y: number; width: number; height: number }) => {
    if (!picture) return false;
    const scale = Math.min(rect.width / picture.width, rect.height / picture.height);
    page.drawImage(picture, {
      x: rect.x + (rect.width - picture.width * scale) / 2,
      y: rect.y + (rect.height - picture.height * scale) / 2,
      width: picture.width * scale,
      height: picture.height * scale,
    });
    return true;
  };

  const hasDatetimeField = input.fields.some((field) => field.kind === "datetime");

  // Padrão documental: marca d'água do jornal em todas as páginas (uma vez, na 1ª assinatura) e carimbo técnico.
  const anchor = readAnchor(pdf);
  if (anchor) {
    await applyBrandWatermarkOnce(pdf);
    for (const field of input.fields) {
      const page = pdf.getPage(field.page - 1);
      const rect = toRect(page, field);
      if (field.kind === "initials") {
        if (!drawImageFit(page, { x: rect.x + 1, y: rect.y + 1, width: rect.width - 2, height: rect.height - 2 })) {
          const text = initialsOf(input.signerName);
          const size = Math.min(10, rect.height * 0.6);
          page.drawText(text, { x: rect.x + (rect.width - fonts.bold.widthOfTextAtSize(text, size)) / 2, y: rect.y + (rect.height - size) / 2 + 1, size, font: fonts.bold, color: INK });
        }
        page.drawLine({ start: { x: rect.x, y: rect.y }, end: { x: rect.x + rect.width, y: rect.y }, thickness: 0.4, color: LIGHT });
      } else if (field.kind === "signature") {
        if (!drawImageFit(page, rect)) {
          page.drawText(fitText(fonts.serifBold, name, 14, rect.width), {
            x: rect.x + (rect.width - fonts.serifBold.widthOfTextAtSize(fitText(fonts.serifBold, name, 14, rect.width), 14)) / 2,
            y: rect.y + rect.height / 2 - 5, size: 14, font: fonts.serifBold, color: INK,
          });
        }
      } else {
        const party = partyOf(anchor, field.signerKey);
        const lines = evidenceLines({
          signerName: input.signerName, signerTitle: input.signerTitle || undefined,
          email: input.evidence?.email, taxId: input.evidence?.taxId ?? (party?.taxId || null),
          authId: input.evidence?.authId, ip: input.evidence?.ip, signedAtIso: input.signedAtIso, code: anchor.code,
        }).map(safe);
        await drawEvidenceBlock(pdf, page, fonts, rect, lines, input.evidence?.qrPng);
      }
    }
    return pdf.save({ useObjectStreams: false });
  }

  for (const field of input.fields) {
    const page = pdf.getPage(field.page - 1);
    const rect = toRect(page, field);

    if (field.kind === "initials") {
      page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, borderWidth: 0.4, borderColor: LIGHT, color: WHITE });
      const inner = { x: rect.x + 2, y: rect.y + 2, width: rect.width - 4, height: rect.height - 4 };
      if (!drawImageFit(page, inner)) {
        const text = initialsOf(input.signerName);
        const size = Math.min(10, inner.height * 0.7);
        page.drawText(text, { x: inner.x + (inner.width - fonts.bold.widthOfTextAtSize(text, size)) / 2, y: inner.y + (inner.height - size) / 2 + 1, size, font: fonts.bold, color: INK });
      }
    } else if (field.kind === "signature") {
      if (input.hasPlaceholders) page.drawRectangle({ x: rect.x + 1, y: rect.y + 1, width: rect.width - 2, height: rect.height - 2, color: WHITE });
      page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, borderWidth: 0.8, borderColor: INK });
      const textLines = hasDatetimeField ? 2 : 3;
      const reserved = textLines * 10 + 6;
      const imageArea = { x: rect.x + 6, y: rect.y + reserved, width: rect.width - 12, height: Math.max(rect.height - reserved - 4, 8) };
      if (!drawImageFit(page, imageArea)) {
        page.drawText(fitText(fonts.bold, name, 13, imageArea.width), { x: imageArea.x, y: imageArea.y + imageArea.height / 2 - 4, size: 13, font: fonts.bold, color: INK });
      }
      const maxWidth = rect.width - 12;
      page.drawText(fitText(fonts.bold, name, 8.5, maxWidth), { x: rect.x + 6, y: rect.y + reserved - 10, size: 8.5, font: fonts.bold, color: INK });
      page.drawText(fitText(fonts.regular, safe(input.signerTitle), 7.5, maxWidth), { x: rect.x + 6, y: rect.y + reserved - 20, size: 7.5, font: fonts.regular, color: GRAY });
      if (!hasDatetimeField) {
        page.drawText(fitText(fonts.regular, `Confirmado eletronicamente em ${when} (Brasilia)`, 7, maxWidth), { x: rect.x + 6, y: rect.y + 4, size: 7, font: fonts.regular, color: GRAY });
      }
    } else {
      page.drawRectangle({ x: rect.x, y: rect.y - 1, width: rect.width, height: rect.height + 2, color: WHITE });
      const label = `Em ${when} (Brasilia) - base ${input.baseSha256.slice(0, 10)}`;
      page.drawText(fitText(fonts.regular, label, 7.5, rect.width), { x: rect.x, y: rect.y + 2, size: 7.5, font: fonts.regular, color: GRAY });
      page.drawLine({ start: { x: rect.x, y: rect.y }, end: { x: rect.x + rect.width, y: rect.y }, thickness: 0.5, color: LIGHT });
    }
  }

  return pdf.save({ useObjectStreams: false });
}
