import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { winAnsiSafe } from "../contracts/contractTemplatePdf";
import {
  BODY_TOP, CELL_HEIGHT, COMPLETION_SPACE, INITIALS_BAND, MARGIN_X, PAGE,
  STACKED_CELL_HEIGHT, arrangeSlots, arrangeSlotsStacked, cellAt, stackedCellAt, completeDocument, drawDocumentFooter, drawDocumentHeader, drawEvidenceBlock, drawInitialsMark,
  drawSignatureCell, drawVerificationQr, evidenceLines, isCompanyTaxId, markStamped, normalizePersonName, readAnchor,
  readPlan, stampedSlots, validCpfText, validPartyDocument, writePlan,
  type DocFonts, type DocumentAnchor, type PlannedSlot,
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


/** Rótulo da célula: papel definido na preparação, com a denominação do modelo (CONTRATADA/LOCADORA…). */
function slotLabel(anchor: DocumentAnchor, signer: SignerSlot): string {
  if (signer.role === "contratada") return signer.label.replace(/^CONTRATADA/, anchor.contractor.label);
  if (signer.role === "contratante") return signer.label.replace(/^CONTRATANTE/i, anchor.contractee.label);
  return signer.label;
}

/**
 * Layout do PADRÃO DOCUMENTAL, definido ANTES de qualquer aceite: CONTRATADA à esquerda e CONTRATANTE à direita na
 * área "Assinaturas" da última página; participantes excepcionais (testemunhas) nas linhas seguintes. Cada vaga tem o
 * espaço da assinatura e, logo abaixo, o do carimbo técnico (campo "datetime"). Se as linhas não couberem na última
 * página, seguem numa "folha complementar de assinaturas" no mesmo padrão (sem renumerar as páginas do contrato).
 * O plano (vagas e lugar do registro de conclusão) fica gravado no PDF preparado.
 */
async function prepareAnchoredLayout(
  pdf: PDFDocument, anchor: DocumentAnchor, signers: SignerSlot[], fonts: Fonts, safe: (text: string) => string,
): Promise<LayoutResult> {
  const signaturePage = anchor.signature.page;
  const base = pdf.getPage(signaturePage - 1);
  // Limpa as células genéricas da emissão (somente nesta versão PREPARADA; o original fica intacto).
  const stacked = anchor.layout === "stacked";
  const cellHeight = stacked ? STACKED_CELL_HEIGHT : CELL_HEIGHT;
  // Documento novo: dois blocos empilhados gerados na emissão; documento anterior: a linha única de duas colunas.
  const cleared = stacked ? cellHeight * 2 : cellHeight;
  base.drawRectangle({ x: MARGIN_X - 4, y: anchor.signature.top - cleared - 2, width: PAGE.width - MARGIN_X * 2 + 8, height: cleared + 4, color: WHITE });

  const slots: PlannedSlot[] = signers.map((signer) => ({ key: signer.key, role: signer.role, label: signer.label }));
  const arranged = stacked ? arrangeSlotsStacked(slots) : arrangeSlots(slots);
  const rows = Math.max(...arranged.map((item) => item.row)) + 1;
  const rowAt: Array<{ page: number; top: number }> = [];
  let page = signaturePage;
  let top = anchor.signature.top;
  const contentPages = pdf.getPageCount();
  for (let row = 0; row < rows; row += 1) {
    const need = cellHeight + (row === rows - 1 ? COMPLETION_SPACE : 0);
    if (top - need < anchor.signature.floor) {
      const extra = pdf.addPage([PAGE.width, PAGE.height]);
      await drawDocumentHeader(pdf, extra);
      drawDocumentFooter(extra, fonts.regular, {
        label: safe(anchor.label), client: safe(anchor.client), clientLabel: titleCase(anchor.contractee.label), code: anchor.code,
        pageLabel: `Folha complementar de assinaturas (contrato com ${contentPages} páginas)`,
      });
      const heading = "ASSINATURAS (continuação)";
      extra.drawText(heading, { x: (PAGE.width - fonts.serifBold.widthOfTextAtSize(heading, 12)) / 2, y: BODY_TOP, size: 12, font: fonts.serifBold, color: INK });
      page = pdf.getPageCount();
      top = BODY_TOP - 16;
    }
    rowAt.push({ page, top });
    top -= cellHeight;
  }

  const fields: PlacedField[] = [];
  for (const { slot, row, column } of arranged) {
    const position = rowAt[row];
    const cell = stacked ? stackedCellAt(position.top) : cellAt(position.top, column);
    const party = slot.role === "contratada" ? anchor.contractor : slot.role === "contratante" ? anchor.contractee : null;
    drawSignatureCell(pdf.getPage(position.page - 1), fonts, cell, safe(slotLabel(anchor, slot)), safe(party?.name ?? ""), stacked ? "stacked" : "classic");
    fields.push(normalizedField("signature", slot.key, position.page, cell.image));
    fields.push(normalizedField("datetime", slot.key, position.page, cell.evidence));
  }
  const last = rowAt[rowAt.length - 1];
  writePlan(pdf, { slots, completion: { page: last.page, y: last.top - cellHeight - 10 } });

  // Rubricas: uma casinha por signatário na faixa acima do rodapé de cada página de conteúdo (inclusive anexos),
  // exceto na página das assinaturas.
  const gap = 0.012;
  const width = Math.min(0.085, (0.5 - gap * (signers.length - 1)) / signers.length);
  const total = signers.length * width + (signers.length - 1) * gap;
  // Alinhadas à margem do texto (nunca além dela).
  const startX = (PAGE.width - MARGIN_X) / PAGE.width - total;
  const bandTop = (PAGE.height - INITIALS_BAND.top) / PAGE.height;
  const height = (INITIALS_BAND.top - INITIALS_BAND.bottom) / PAGE.height;
  for (let pageNumber = 1; pageNumber <= contentPages; pageNumber += 1) {
    if (pageNumber === signaturePage) continue;
    signers.forEach((signer, index) => {
      fields.push({ kind: "initials", signerKey: signer.key, page: pageNumber, x: round4(startX + index * (width + gap)), y: round4(bandTop), width: round4(width), height: round4(height) });
    });
  }
  return { fields, appendsSignatureSheet: pdf.getPageCount() > contentPages, totalPages: pdf.getPageCount() };
}

function titleCase(label: string): string {
  return label.charAt(0) + label.slice(1).toLowerCase();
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

  // Contrato oficial no padrão documental: assinaturas na última página do próprio contrato.
  const anchor = readAnchor(pdf);
  if (anchor) {
    const anchored = await prepareAnchoredLayout(pdf, anchor, input.signers, fonts, safe);
    return { bytes: await pdf.save({ useObjectStreams: false }), layout: anchored, contentPageCount, mode: "automatic" };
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
   * Evidências do carimbo técnico (padrão documental). A parte representada e o documento DELA vêm da qualificação
   * gravada na emissão; o CPF do signatário só é impresso quando informado; o código vem do próprio documento.
   * Campos ausentes não são impressos (nada é inventado).
   */
  evidence?: { email?: string | null; cpf?: string | null; authId?: string | null; ip?: string | null; qrPng?: Uint8Array | null; condition?: string | null };
  /** Quando concluir: instante usado no registro de conclusão (padrão: o desta assinatura). */
  completedAtIso?: string;
}

/** Condição e parte representada no carimbo, a partir da VAGA (papel definido na preparação). */
type Representation = { condition: string | null; represents: string | null; representsLabel: string | null; cpf: string | null };

/**
 * Condição, parte representada e CPF do signatário no carimbo, a partir da VAGA (papel definido na preparação).
 * O CPF impresso é sempre o da PESSOA que assina; o CNPJ (ou CPF) da parte vai só na linha da parte representada.
 * Somente dados identificados e válidos: CPF do signatário informado pelo cadastro do representante, ou o CPF da
 * própria parte pessoa física quando é ela quem assina, ou o CPF do representante cadastrado da parte quando o nome
 * de quem assina é o dele. Documento inválido nunca é impresso.
 */
function representation(anchor: DocumentAnchor, slotKey: string, signerName: string, title: string, givenCpf?: string | null): Representation {
  const known = validCpfText(givenCpf);
  if (slotKey.startsWith("testemunha")) return { condition: "Testemunha", represents: null, representsLabel: null, cpf: known };
  const party = slotKey.startsWith("contratada") ? anchor.contractor : slotKey.startsWith("contratante") ? anchor.contractee : null;
  if (!party) return { condition: title || null, represents: null, representsLabel: null, cpf: known };
  const doc = validPartyDocument(party.taxId);
  const same = (a: string | undefined | null) => Boolean(a) && normalizePersonName(a as string) === normalizePersonName(signerName);
  // Pessoa física que assina por si mesma: o CPF é o dela e não há "parte representada".
  if (doc?.kind === "CPF" && same(party.name)) {
    return { condition: `${party.label} (a própria parte)`, represents: null, representsLabel: null, cpf: doc.text };
  }
  const represents = party.name ? `${party.name}${doc ? ` — ${doc.kind} ${doc.text}` : ""}` : null;
  const representsLabel = doc?.kind === "CNPJ" || (!doc && isCompanyTaxId(party.taxId)) ? "Empresa representada" : "Parte representada";
  const rep = party.representative && same(party.representative.name) ? party.representative : null;
  return {
    condition: title ? title : rep ? `Representante legal da parte ${party.label}` : `Assina pela parte ${party.label}`,
    represents, representsLabel,
    cpf: known ?? validCpfText(rep?.cpf),
  };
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

  // Padrão documental: assinatura, rubricas e carimbo na VAGA definida na preparação; marca d'água e registro de
  // conclusão somente quando TODAS as vagas previstas estiverem assinadas.
  const anchor = readAnchor(pdf);
  if (anchor) {
    const slotKeys = [...new Set(input.fields.map((field) => field.signerKey))];
    if (slotKeys.length !== 1) throw new Error("Cada assinatura ocupa exatamente uma vaga do documento.");
    const slotKey = slotKeys[0];
    if (stampedSlots(pdf).includes(slotKey)) throw new Error("Esta vaga de assinatura já foi assinada neste documento.");
    const plan = readPlan(pdf);
    const slot = plan?.slots.find((item) => item.key === slotKey);
    const roleLabel = slot ? (slot.role === "contratada" ? anchor.contractor.label : slot.role === "contratante" ? anchor.contractee.label : slot.label) : "";
    const who = representation(anchor, slotKey, input.signerName, input.evidence?.condition ?? input.signerTitle, input.evidence?.cpf);
    for (const field of input.fields) {
      const page = pdf.getPage(field.page - 1);
      const rect = toRect(page, field);
      if (field.kind === "initials") {
        drawInitialsMark(page, fonts, rect, initialsOf(input.signerName), safe(roleLabel));
      } else if (field.kind === "signature") {
        if (!drawImageFit(page, rect)) {
          const text = fitText(fonts.serifBold, name, 14, rect.width);
          page.drawText(text, { x: rect.x + (rect.width - fonts.serifBold.widthOfTextAtSize(text, 14)) / 2, y: rect.y + rect.height / 2 - 5, size: 14, font: fonts.serifBold, color: INK });
        }
        // QR de verificação ao lado da assinatura (lugar reservado na célula): nunca sobre o carimbo vizinho.
        if (input.evidence?.qrPng) {
          await drawVerificationQr(pdf, page, fonts, { x: rect.x + rect.width + 10, y: rect.y + 3, size: 48 }, input.evidence.qrPng);
        }
      } else {
        const lines = evidenceLines({
          signerName: input.signerName, condition: who.condition, represents: who.represents, representsLabel: who.representsLabel, cpf: who.cpf,
          email: input.evidence?.email, authId: input.evidence?.authId, ip: input.evidence?.ip,
          signedAtIso: input.signedAtIso, code: anchor.code,
        }).map(safe);
        drawEvidenceBlock(page, fonts, rect, lines);
      }
    }
    markStamped(pdf, slotKey);
    if (plan && plan.slots.every((item) => stampedSlots(pdf).includes(item.key))) {
      await completeDocument(pdf, fonts, plan, input.completedAtIso ?? input.signedAtIso);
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
