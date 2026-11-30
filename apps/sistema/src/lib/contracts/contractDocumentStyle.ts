import "server-only";
import { createHash } from "node:crypto";
import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { IR_HEADER_LOGO_PNG_BASE64, IR_WATERMARK_MARK_PNG_BASE64 } from "./contractBrandAssets.generated";

/**
 * PADRÃO DOCUMENTAL DOS CONTRATOS OFICIAIS (01/12/2026).
 *
 * Referência visual: contratos assinados antigos (A4, cabeçalho limpo, cláusulas numeradas, rodapé
 * "Documento | Cliente / Cód. Verificação / Página X de Y", marca d'água da marca nas páginas do documento
 * assinado, bloco de assinaturas na última página com o carimbo técnico de cada signatário). A identidade é a
 * do Jornal Informativo Regional (marcas oficiais em public/brand). NADA aqui altera o texto jurídico: só a
 * apresentação. Layout de proposta/orçamento/OS (tabelas de itens, totais, condições comerciais) NÃO é usado.
 *
 * O bloco de assinaturas é reservado pelo gerador do contrato e descrito numa ÂNCORA gravada nas palavras-chave
 * do próprio PDF; a preparação para assinatura e o carimbo leem essa âncora para posicionar as assinaturas na
 * última página (sem folha extra, preservando a paginação "X de Y"). PDF sem âncora (externo, antigo) segue o
 * fluxo anterior inalterado.
 */

export const PAGE = { width: 595, height: 842 } as const;
export const MARGIN_X = 56;
/** Primeira linha de texto do corpo (abaixo do cabeçalho com o logotipo). */
export const BODY_TOP = 738;
/** Última linha útil do corpo: abaixo dela ficam a faixa das rubricas e o rodapé. */
export const BODY_BOTTOM = 112;
const HEADER_LOGO_WIDTH = 168;
const HEADER_LINE_Y = 754;
const FOOTER_LINE_Y = 70;
/** Faixa reservada às rubricas (entre o corpo e o rodapé), em pontos a partir da base da página. */
export const INITIALS_BAND = { bottom: 76, top: 100 } as const;

export const INK = rgb(0.1, 0.12, 0.16);
export const GRAY = rgb(0.38, 0.42, 0.47);
export const LIGHT = rgb(0.8, 0.83, 0.86);
export const WHITE = rgb(1, 1, 1);

/** Fundamento declarado no próprio contrato (cláusula de assinatura eletrônica dos modelos oficiais). */
export const LEGAL_BASIS = "MP 2.200-2/2001, art. 10, § 2º";

// ------------------------------------------------------------------ código de verificação

/**
 * Código de verificação do DOCUMENTO (estável por documento emitido, impresso no rodapé de todas as páginas e
 * repetido no carimbo de cada assinatura). Derivado do identificador do documento: não é segredo nem dá acesso
 * ao PDF; serve para conferir que páginas e carimbos pertencem ao mesmo documento.
 */
export function documentVerificationCode(seed: string): string {
  const hex = createHash("sha256").update("jornalir-documento:v1:" + seed).digest("hex").slice(0, 16).toUpperCase();
  return (hex.match(/.{4}/g) as string[]).join("-");
}

// ------------------------------------------------------------------ âncora do bloco de assinaturas

export interface PartySummary {
  /** Rótulo do papel (CONTRATADA/CONTRATANTE; locação: LOCADORA/LOCATÁRIO). */
  label: string;
  name: string;
  taxId: string;
}

export interface DocumentAnchor {
  v: 1;
  code: string | null;
  /** Tipo e número do documento (rodapé). */
  label: string;
  client: string;
  contractor: PartySummary;
  contractee: PartySummary;
  /** Página (1-based) e topo (pt a partir da base) da área de assinaturas; `floor` = limite inferior utilizável. */
  signature: { page: number; top: number; floor: number };
  pages: number;
}

const ANCHOR_PREFIX = "jornalir-doc-v1:";
const WATERMARK_FLAG = "jornalir-marca-dagua-v1";

function keywordTokens(pdf: PDFDocument): string[] {
  return (pdf.getKeywords() ?? "").split(/\s+/).filter(Boolean);
}

export function writeAnchor(pdf: PDFDocument, anchor: DocumentAnchor): void {
  const payload = Buffer.from(JSON.stringify(anchor), "utf8").toString("base64url");
  pdf.setKeywords([ANCHOR_PREFIX + payload]);
}

export function readAnchor(pdf: PDFDocument): DocumentAnchor | null {
  const token = keywordTokens(pdf).find((value) => value.startsWith(ANCHOR_PREFIX));
  if (!token) return null;
  try {
    const parsed = JSON.parse(Buffer.from(token.slice(ANCHOR_PREFIX.length), "base64url").toString("utf8")) as DocumentAnchor;
    const sig = parsed?.signature;
    if (parsed?.v !== 1 || !sig || !Number.isInteger(sig.page) || sig.page < 1 || sig.page > pdf.getPageCount()) return null;
    if (!Number.isFinite(sig.top) || !Number.isFinite(sig.floor) || sig.top > PAGE.height || sig.floor < 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ geometria das células de assinatura

/** Altura de uma linha de células (assinatura + linha + rótulo + nome + carimbo técnico). */
export const CELL_HEIGHT = 178;
const CELL_GAP = 20;
const COLUMN_WIDTH = (PAGE.width - MARGIN_X * 2 - CELL_GAP) / 2;

export interface CellGeometry {
  x: number;
  width: number;
  /** Topo da célula (pt a partir da base). */
  top: number;
  image: { x: number; y: number; width: number; height: number };
  lineY: number;
  labelY: number;
  nameY: number;
  evidence: { x: number; y: number; width: number; height: number };
}

export function cellGeometry(areaTop: number, index: number): CellGeometry {
  const column = index % 2;
  const row = Math.floor(index / 2);
  const x = MARGIN_X + column * (COLUMN_WIDTH + CELL_GAP);
  const top = areaTop - row * CELL_HEIGHT;
  return {
    x, width: COLUMN_WIDTH, top,
    image: { x: x + 12, y: top - 54, width: COLUMN_WIDTH - 24, height: 50 },
    lineY: top - 58,
    labelY: top - 72,
    nameY: top - 86,
    evidence: { x, y: top - CELL_HEIGHT + 4, width: COLUMN_WIDTH, height: 72 },
  };
}

export function rowsFor(cells: number): number {
  return Math.ceil(Math.max(cells, 1) / 2);
}

// ------------------------------------------------------------------ texto

export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) current = candidate;
    else { lines.push(current); current = words[i]; }
  }
  lines.push(current);
  return lines;
}

export function fitText(font: PDFFont, text: string, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let current = text;
  while (current.length > 1 && font.widthOfTextAtSize(current + "…", size) > maxWidth) current = current.slice(0, -1);
  return current.trimEnd() + "…";
}

function drawCentered(page: PDFPage, text: string, font: PDFFont, size: number, centerX: number, y: number, color = INK): void {
  page.drawText(text, { x: centerX - font.widthOfTextAtSize(text, size) / 2, y, size, font, color });
}

// ------------------------------------------------------------------ cabeçalho, rodapé, marca d'água

const imageCache = new WeakMap<PDFDocument, { header?: PDFImage; mark?: PDFImage }>();

async function brandImage(pdf: PDFDocument, kind: "header" | "mark"): Promise<PDFImage> {
  const cached = imageCache.get(pdf) ?? {};
  if (!cached[kind]) {
    cached[kind] = await pdf.embedPng(Buffer.from(kind === "header" ? IR_HEADER_LOGO_PNG_BASE64 : IR_WATERMARK_MARK_PNG_BASE64, "base64"));
    imageCache.set(pdf, cached);
  }
  return cached[kind] as PDFImage;
}

/** Cabeçalho limpo: logotipo oficial à esquerda e um traço fino. Sem tabelas, sem dados comerciais. */
export async function drawDocumentHeader(pdf: PDFDocument, page: PDFPage): Promise<void> {
  const logo = await brandImage(pdf, "header");
  const height = HEADER_LOGO_WIDTH * (logo.height / logo.width);
  page.drawImage(logo, { x: MARGIN_X - 6, y: PAGE.height - 20 - height, width: HEADER_LOGO_WIDTH, height });
  page.drawLine({ start: { x: MARGIN_X, y: HEADER_LINE_Y }, end: { x: PAGE.width - MARGIN_X, y: HEADER_LINE_Y }, thickness: 0.5, color: LIGHT });
}

export interface FooterInfo {
  label: string;
  client: string;
  code: string | null;
  /** Texto à direita (padrão "Página X de Y"). */
  pageLabel: string;
}

/** Rodapé documental: "Documento | Cliente", código de verificação e paginação. */
export function drawDocumentFooter(page: PDFPage, font: PDFFont, info: FooterInfo): void {
  const size = 8;
  page.drawLine({ start: { x: MARGIN_X, y: FOOTER_LINE_Y }, end: { x: PAGE.width - MARGIN_X, y: FOOTER_LINE_Y }, thickness: 0.5, color: LIGHT });
  const rightWidth = font.widthOfTextAtSize(info.pageLabel, size);
  const leftMax = PAGE.width - MARGIN_X * 2 - rightWidth - 16;
  const first = info.client ? `${info.label} | Cliente: ${info.client}` : info.label;
  page.drawText(fitText(font, first, size, leftMax), { x: MARGIN_X, y: 58, size, font, color: GRAY });
  page.drawText(
    info.code ? `Cód. Verificação: ${info.code}` : "Sem código de verificação: documento ainda não emitido",
    { x: MARGIN_X, y: 48, size, font, color: GRAY },
  );
  page.drawText(info.pageLabel, { x: PAGE.width - MARGIN_X - rightWidth, y: 58, size, font, color: GRAY });
}

/** Marca d'água com o símbolo do jornal, discreta, numa página. */
export async function drawBrandWatermark(pdf: PDFDocument, page: PDFPage): Promise<void> {
  const mark = await brandImage(pdf, "mark");
  const { width, height } = page.getSize();
  const w = width * 0.66;
  const h = w * (mark.height / mark.width);
  page.drawImage(mark, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h, opacity: 0.075 });
}

/** Aplica a marca d'água em TODAS as páginas uma única vez (documento assinado/carimbado). */
export async function applyBrandWatermarkOnce(pdf: PDFDocument): Promise<boolean> {
  const tokens = keywordTokens(pdf);
  if (tokens.includes(WATERMARK_FLAG)) return false;
  for (const page of pdf.getPages()) await drawBrandWatermark(pdf, page);
  pdf.setKeywords([...tokens, WATERMARK_FLAG]);
  return true;
}

// ------------------------------------------------------------------ células e carimbo técnico

export interface DocFonts {
  regular: PDFFont;
  bold: PDFFont;
  serif: PDFFont;
  serifBold: PDFFont;
}

/**
 * Célula de assinatura: espaço da rubrica/assinatura, traço, papel (CONTRATADA/CONTRATANTE) e nome da parte.
 * Rótulo e nome em 12 pt (mesma fonte mínima do corpo). `pending` escreve um aviso discreto no espaço da assinatura.
 */
export function drawSignatureCell(page: PDFPage, fonts: DocFonts, cell: CellGeometry, label: string, name: string, pending: boolean): void {
  const center = cell.x + cell.width / 2;
  if (pending) drawCentered(page, "Aguardando assinatura eletrônica", fonts.regular, 7.5, center, cell.image.y + cell.image.height / 2 - 3, LIGHT);
  page.drawLine({ start: { x: cell.x + 8, y: cell.lineY }, end: { x: cell.x + cell.width - 8, y: cell.lineY }, thickness: 0.7, color: INK });
  drawCentered(page, fitText(fonts.serifBold, label, 12, cell.width - 8), fonts.serifBold, 12, center, cell.labelY);
  if (name) {
    const lines = wrapText(name, fonts.serif, 12, cell.width - 8).slice(0, 2);
    lines.forEach((line, index) => drawCentered(page, fitText(fonts.serif, line, 12, cell.width - 8), fonts.serif, 12, center, cell.nameY - index * 13));
  }
}

export interface EvidenceInput {
  signerName: string;
  signerTitle?: string;
  email?: string | null;
  taxId?: string | null;
  authId?: string | null;
  ip?: string | null;
  signedAtIso: string;
  code?: string | null;
  /** QR público de verificação (PNG), opcional. */
  qrPng?: Uint8Array | null;
}

export function formatBrasilia(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }).replace(", ", " ");
}

export function evidenceLines(input: EvidenceInput): string[] {
  const lines = [`Assinado por: ${input.signerName}`];
  if (input.signerTitle) lines.push(`Na qualidade de: ${input.signerTitle}`);
  if (input.email) lines.push(`Email: ${input.email}`);
  if (input.taxId) lines.push(`CPF/CNPJ: ${input.taxId}`);
  if (input.authId) lines.push(`ID de autenticação: ${input.authId}`);
  if (input.ip) lines.push(`IP: ${input.ip}`);
  lines.push(`Data e hora: ${formatBrasilia(input.signedAtIso)} (Brasília)`);
  if (input.code) lines.push(`Cód. Verificação: ${input.code}`);
  lines.push(`Validade jurídica: ${LEGAL_BASIS}`);
  return lines;
}

/** Carimbo técnico no estilo dos contratos antigos: texto pequeno, centralizado, logo abaixo da assinatura. */
export async function drawEvidenceBlock(
  pdf: PDFDocument, page: PDFPage, fonts: DocFonts, rect: { x: number; y: number; width: number; height: number },
  lines: string[], qrPng?: Uint8Array | null,
): Promise<void> {
  page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: WHITE, opacity: 0.85 });
  const qrSize = qrPng ? Math.min(54, rect.height - 6) : 0;
  const textWidth = rect.width - (qrSize ? qrSize + 6 : 0);
  const center = rect.x + textWidth / 2;
  const size = 6.6;
  const step = Math.min(7.8, (rect.height - 2) / Math.max(lines.length, 1));
  let y = rect.y + rect.height - size - 1;
  lines.forEach((line, index) => {
    const font = index === 0 ? fonts.bold : fonts.regular;
    // Reduz a fonte da linha (até 5,2 pt) antes de abreviar: identificadores longos ficam inteiros.
    let lineSize = size;
    while (lineSize > 5.2 && font.widthOfTextAtSize(line, lineSize) > textWidth - 2) lineSize -= 0.2;
    drawCentered(page, fitText(font, line, lineSize, textWidth - 2), font, lineSize, center, y, index === 0 ? INK : GRAY);
    y -= step;
  });
  if (qrPng) {
    const qr = await pdf.embedPng(qrPng);
    page.drawImage(qr, { x: rect.x + rect.width - qrSize, y: rect.y + (rect.height - qrSize) / 2 + 4, width: qrSize, height: qrSize });
    drawCentered(page, "verificar", fonts.regular, 5.5, rect.x + rect.width - qrSize / 2, rect.y + (rect.height - qrSize) / 2 - 2, GRAY);
  }
}

// ------------------------------------------------------------------ dados das partes a partir do cabeçalho

/** CPF/CNPJ declarado nas linhas de qualificação já usadas no cabeçalho das partes (nunca inventa). */
export function taxIdFromLines(lines: string[] | undefined): string {
  for (const line of lines ?? []) {
    const match = /^(?:CPF\/CNPJ|CNPJ|CPF)[:\s]+(.+)$/i.exec(line.trim());
    if (match && !/PENDENTE/i.test(match[1])) return match[1].trim();
  }
  return "";
}

export function nameFromLines(lines: string[] | undefined): string {
  const first = (lines ?? [])[0]?.trim() ?? "";
  return /PENDENTE/i.test(first) ? "" : first;
}
