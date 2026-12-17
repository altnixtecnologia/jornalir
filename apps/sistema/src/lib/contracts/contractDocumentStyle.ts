import "server-only";
import { createHash } from "node:crypto";
import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { isValidCnpj, isValidCpf } from "@ir/core";
import { IR_HEADER_LOGO_PNG_BASE64, IR_WATERMARK_MARK_PNG_BASE64 } from "./contractBrandAssets.generated";

/**
 * PADRÃO DOCUMENTAL DOS CONTRATOS OFICIAIS (01/12/2026; simplificado em 03/12/2026).
 *
 * Referência visual: contratos assinados antigos (A4, cabeçalho limpo, cláusulas numeradas, rodapé documental, marca
 * d'água no documento assinado, assinaturas na última página com carimbo técnico de cada signatário), com a identidade
 * do Jornal Informativo Regional. NADA aqui altera o texto jurídico: só a apresentação.
 *
 * Estados do documento:
 *  - MINUTA/PRÉVIA: sem código de verificação, sem carimbos, identificação discreta de minuta.
 *  - EMITIDO para assinatura: número, código de verificação e os espaços dos participantes (sem evidências).
 *  - ASSINADO: assinaturas, rubricas e carimbos registrados; ao concluir TODAS as assinaturas previstas, marca d'água
 *    e registro de conclusão. Documento parcialmente assinado nunca recebe a marca nem o registro de conclusão.
 *
 * O plano de páginas e dos participantes fica gravado no próprio PDF (palavras-chave): âncora do bloco "Assinaturas"
 * (na emissão) e vagas previstas (na preparação, ANTES de qualquer aceite). A função de cada participante vem da vaga
 * definida previamente, nunca da ordem em que as pessoas assinam. PDF sem âncora (externo, antigo) segue o fluxo
 * anterior inalterado.
 */

export const PAGE = { width: 595, height: 842 } as const;
export const MARGIN_X = 56;
/** Primeira linha de texto do corpo (abaixo do cabeçalho discreto). */
export const BODY_TOP = 752;
/** Última linha útil do corpo: abaixo dela ficam a faixa das rubricas e o rodapé. */
export const BODY_BOTTOM = 116;
const HEADER_LOGO_WIDTH = 118;
const HEADER_LINE_Y = 772;
const FOOTER_LINE_Y = 74;
/** Faixa reservada às rubricas (entre o corpo e o rodapé), em pontos a partir da base da página. */
export const INITIALS_BAND = { bottom: 80, top: 104 } as const;

export const INK = rgb(0, 0, 0);
export const GRAY = rgb(0.28, 0.28, 0.28);
export const LIGHT = rgb(0.75, 0.75, 0.75);
export const WHITE = rgb(1, 1, 1);

/** Referência jurídica do carimbo: a mesma da cláusula de assinatura eletrônica dos modelos oficiais. */
export const LEGAL_BASIS = "Assinatura eletrônica (MP 2.200-2/2001, art. 10, § 2º); não é certificado ICP-Brasil";

// ------------------------------------------------------------------ código de verificação

/**
 * Código de verificação do DOCUMENTO (estável por documento emitido; rodapé de todas as páginas e carimbos). 64 bits
 * derivados do identificador do documento: não é segredo nem dá acesso ao PDF.
 */
export function documentVerificationCode(seed: string): string {
  const hex = createHash("sha256").update("jornalir-documento:v1:" + seed).digest("hex").slice(0, 16).toUpperCase();
  return (hex.match(/.{4}/g) as string[]).join("-");
}

// ------------------------------------------------------------------ palavras-chave (âncora, plano, assinaturas)

export interface PartySummary {
  /** Rótulo do papel (CONTRATADA/CONTRATANTE; locação: LOCADORA/LOCATÁRIO). */
  label: string;
  name: string;
  taxId: string;
  /** Representante legal cadastrado da parte (nome e CPF já validados no cadastro), quando houver. */
  representative?: { name: string; cpf: string | null } | null;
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
  /**
   * Disposição do bloco "Assinaturas". Ausente = layout ANTERIOR (CONTRATADA à esquerda e CONTRATANTE à direita, com
   * linha de assinatura): documentos já emitidos continuam sendo preparados e assinados exatamente como antes.
   * "stacked" = dois blocos verticais em largura total, CONTRATADA acima e CONTRATANTE abaixo, sem linha manuscrita.
   */
  layout?: "stacked";
}

/** Vaga prevista na preparação: quem assina e onde (célula). */
export interface PlannedSlot {
  key: string;
  role: "contratada" | "contratante" | "testemunha";
  label: string;
}

export interface SignaturePlan {
  slots: PlannedSlot[];
  /** Onde fica o registro de conclusão (página 1-based, y em pt). */
  completion: { page: number; y: number };
}

const ANCHOR_PREFIX = "jornalir-doc-v1:";
const PLAN_PREFIX = "jornalir-plano-v1:";
const SIGNED_PREFIX = "jornalir-assinou:";
const WATERMARK_FLAG = "jornalir-marca-dagua-v1";
const COMPLETED_FLAG = "jornalir-concluido-v1";

function keywordTokens(pdf: PDFDocument): string[] {
  return (pdf.getKeywords() ?? "").split(/\s+/).filter(Boolean);
}

function setTokens(pdf: PDFDocument, tokens: string[]): void {
  pdf.setKeywords([...new Set(tokens)]);
}

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
function decode<T>(token: string | undefined, prefix: string): T | null {
  if (!token) return null;
  try { return JSON.parse(Buffer.from(token.slice(prefix.length), "base64url").toString("utf8")) as T; } catch { return null; }
}

export function writeAnchor(pdf: PDFDocument, anchor: DocumentAnchor): void {
  setTokens(pdf, [...keywordTokens(pdf).filter((t) => !t.startsWith(ANCHOR_PREFIX)), ANCHOR_PREFIX + encode(anchor)]);
}

export function readAnchor(pdf: PDFDocument): DocumentAnchor | null {
  const parsed = decode<DocumentAnchor>(keywordTokens(pdf).find((value) => value.startsWith(ANCHOR_PREFIX)), ANCHOR_PREFIX);
  const sig = parsed?.signature;
  if (!parsed || parsed.v !== 1 || !sig || !Number.isInteger(sig.page) || sig.page < 1 || sig.page > pdf.getPageCount()) return null;
  if (!Number.isFinite(sig.top) || !Number.isFinite(sig.floor) || sig.top > PAGE.height || sig.floor < 0) return null;
  return parsed;
}

export function writePlan(pdf: PDFDocument, plan: SignaturePlan): void {
  setTokens(pdf, [...keywordTokens(pdf).filter((t) => !t.startsWith(PLAN_PREFIX)), PLAN_PREFIX + encode(plan)]);
}

export function readPlan(pdf: PDFDocument): SignaturePlan | null {
  const plan = decode<SignaturePlan>(keywordTokens(pdf).find((value) => value.startsWith(PLAN_PREFIX)), PLAN_PREFIX);
  return plan && Array.isArray(plan.slots) ? plan : null;
}

export function stampedSlots(pdf: PDFDocument): string[] {
  return keywordTokens(pdf).filter((t) => t.startsWith(SIGNED_PREFIX)).map((t) => t.slice(SIGNED_PREFIX.length));
}

export function markStamped(pdf: PDFDocument, slotKey: string): void {
  setTokens(pdf, [...keywordTokens(pdf), SIGNED_PREFIX + slotKey]);
}

export function isCompleted(pdf: PDFDocument): boolean {
  return keywordTokens(pdf).includes(COMPLETED_FLAG);
}

// ------------------------------------------------------------------ geometria das células de assinatura

/** Altura de uma linha de células (assinatura + traço + papel + nome + carimbo técnico em 8 pt). */
export const CELL_HEIGHT = 214;
/** Espaço sob as células para o registro de conclusão. */
export const COMPLETION_SPACE = 22;
/** Limite inferior na página das assinaturas: ela não recebe rubricas, então a faixa delas pode ser usada. */
export const SIGNATURE_FLOOR = INITIALS_BAND.bottom;
const CELL_GAP = 22;
const COLUMN_WIDTH = (PAGE.width - MARGIN_X * 2 - CELL_GAP) / 2;
const QR_SIZE = 48;

export interface CellGeometry {
  x: number;
  width: number;
  /** Topo da célula (pt a partir da base). */
  top: number;
  image: { x: number; y: number; width: number; height: number };
  /** Lugar do QR de verificação (à direita da assinatura), quando houver. */
  qr: { x: number; y: number; size: number };
  lineY: number;
  labelY: number;
  nameY: number;
  evidence: { x: number; y: number; width: number; height: number };
}

export function cellAt(top: number, column: 0 | 1): CellGeometry {
  const x = MARGIN_X + column * (COLUMN_WIDTH + CELL_GAP);
  return {
    x, width: COLUMN_WIDTH, top,
    image: { x: x + 8, y: top - 52, width: COLUMN_WIDTH - 16 - QR_SIZE - 10, height: 48 },
    qr: { x: x + COLUMN_WIDTH - QR_SIZE - 4, y: top - 49, size: QR_SIZE },
    lineY: top - 58,
    labelY: top - 72,
    nameY: top - 86,
    evidence: { x, y: top - CELL_HEIGHT + 2, width: COLUMN_WIDTH, height: 108 },
  };
}

// ---- Layout empilhado (documentos novos): um bloco por papel, em largura total, um abaixo do outro.

/** Altura de cada bloco empilhado (papel + nome + assinatura + carimbo técnico em largura total). */
export const STACKED_CELL_HEIGHT = 190;
const STACKED_PAD = 10;

export function stackedCellAt(top: number): CellGeometry {
  const width = PAGE.width - MARGIN_X * 2;
  const x = MARGIN_X;
  const sideWidth = width - STACKED_PAD * 2 - QR_SIZE - 14;
  return {
    x, width, top,
    // Título (papel e nome) no topo; assinatura logo abaixo; QR numa coluna própria à direita; carimbo técnico sob a
    // assinatura, ao lado da coluna do QR (nunca sobrepostos).
    image: { x: x + STACKED_PAD, y: top - 86, width: sideWidth, height: 48 },
    qr: { x: x + width - QR_SIZE - STACKED_PAD, y: top - 86, size: QR_SIZE },
    lineY: top - 88,
    labelY: top - 17,
    nameY: top - 31,
    evidence: { x: x + STACKED_PAD, y: top - STACKED_CELL_HEIGHT + 8, width: sideWidth, height: 94 },
  };
}

/** Vagas empilhadas: CONTRATADA(s), depois CONTRATANTE(s), depois demais participantes; uma por linha, coluna única. */
export function arrangeSlotsStacked(slots: PlannedSlot[]): Array<{ slot: PlannedSlot; row: number; column: 0 | 1 }> {
  const order = (role: PlannedSlot["role"]): number => (role === "contratada" ? 0 : role === "contratante" ? 1 : 2);
  return [...slots]
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => order(a.slot.role) - order(b.slot.role) || a.index - b.index)
    .map(({ slot }, row) => ({ slot, row, column: 0 as const }));
}

/**
 * Disposição das vagas: CONTRATADA (e seus representantes) na coluna da esquerda, CONTRATANTE na da direita;
 * participantes excepcionais (testemunhas) nas linhas seguintes, dois por linha.
 */
export function arrangeSlots(slots: PlannedSlot[]): Array<{ slot: PlannedSlot; row: number; column: 0 | 1 }> {
  const left = slots.filter((s) => s.role === "contratada");
  const right = slots.filter((s) => s.role === "contratante");
  const others = slots.filter((s) => s.role !== "contratada" && s.role !== "contratante");
  const placed: Array<{ slot: PlannedSlot; row: number; column: 0 | 1 }> = [];
  left.forEach((slot, row) => placed.push({ slot, row, column: 0 }));
  right.forEach((slot, row) => placed.push({ slot, row, column: 1 }));
  const base = Math.max(left.length, right.length);
  others.forEach((slot, index) => placed.push({ slot, row: base + Math.floor(index / 2), column: (index % 2) as 0 | 1 }));
  return placed;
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
  // Palavra única mais longa que a largura (ex.: identificador): quebra por caracteres, nunca ultrapassa o bloco.
  return lines.flatMap((line) => {
    if (font.widthOfTextAtSize(line, size) <= maxWidth) return [line];
    const parts: string[] = [];
    let chunk = "";
    for (const ch of line) {
      if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) { parts.push(chunk); chunk = ch; } else chunk += ch;
    }
    if (chunk) parts.push(chunk);
    return parts;
  });
}

export function fitText(font: PDFFont, text: string, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let current = text;
  while (current.length > 1 && font.widthOfTextAtSize(current + "…", size) > maxWidth) current = current.slice(0, -1);
  return current.trimEnd() + "…";
}

function drawLeft(page: PDFPage, text: string, font: PDFFont, size: number, x: number, y: number, color = INK): void {
  page.drawText(text, { x, y, size, font, color });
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

/** Cabeçalho discreto: logotipo oficial à esquerda e um traço fino. Sem tabelas, sem dados comerciais. */
export async function drawDocumentHeader(pdf: PDFDocument, page: PDFPage): Promise<void> {
  const logo = await brandImage(pdf, "header");
  const height = HEADER_LOGO_WIDTH * (logo.height / logo.width);
  page.drawImage(logo, { x: MARGIN_X - 5, y: PAGE.height - 22 - height, width: HEADER_LOGO_WIDTH, height });
  page.drawLine({ start: { x: MARGIN_X, y: HEADER_LINE_Y }, end: { x: PAGE.width - MARGIN_X, y: HEADER_LINE_Y }, thickness: 0.5, color: LIGHT });
}

export interface FooterInfo {
  /** Tipo e número legível do documento. */
  label: string;
  /** Nome da parte contratante (da contratação, nunca de quem assinou). */
  client: string;
  /** Rótulo da parte (Contratante / Locatário). */
  clientLabel?: string;
  code: string | null;
  /** Texto à direita (padrão "Página X de Y"). */
  pageLabel: string;
}

/** Rodapé documental: tipo e número, contratante e código à esquerda; paginação à direita. */
export function drawDocumentFooter(page: PDFPage, font: PDFFont, info: FooterInfo): void {
  const size = 8;
  page.drawLine({ start: { x: MARGIN_X, y: FOOTER_LINE_Y }, end: { x: PAGE.width - MARGIN_X, y: FOOTER_LINE_Y }, thickness: 0.5, color: LIGHT });
  const rightWidth = font.widthOfTextAtSize(info.pageLabel, size);
  const leftMax = PAGE.width - MARGIN_X * 2 - rightWidth - 16;
  page.drawText(fitText(font, info.label, size, leftMax), { x: MARGIN_X, y: 63, size, font, color: GRAY });
  if (info.client) page.drawText(fitText(font, `${info.clientLabel ?? "Contratante"}: ${info.client}`, size, leftMax), { x: MARGIN_X, y: 53, size, font, color: GRAY });
  page.drawText(
    info.code ? `Cód. Verificação: ${info.code}` : "Sem código de verificação: documento ainda não emitido",
    { x: MARGIN_X, y: info.client ? 43 : 53, size, font, color: GRAY },
  );
  page.drawText(info.pageLabel, { x: PAGE.width - MARGIN_X - rightWidth, y: 63, size, font, color: GRAY });
}

/** Marca d'água do jornal: símbolo grande, centralizado, cinza claro (legível também em preto e branco). */
export async function drawBrandWatermark(pdf: PDFDocument, page: PDFPage): Promise<void> {
  const mark = await brandImage(pdf, "mark");
  const { width, height } = page.getSize();
  const w = width * 0.7;
  const h = w * (mark.height / mark.width);
  page.drawImage(mark, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h, opacity: 0.1 });
}

/** Aplica a marca d'água em TODAS as páginas uma única vez (somente na conclusão do documento assinado). */
export async function applyBrandWatermarkOnce(pdf: PDFDocument): Promise<boolean> {
  const tokens = keywordTokens(pdf);
  if (tokens.includes(WATERMARK_FLAG)) return false;
  for (const page of pdf.getPages()) await drawBrandWatermark(pdf, page);
  setTokens(pdf, [...keywordTokens(pdf), WATERMARK_FLAG]);
  return true;
}

// ------------------------------------------------------------------ células, carimbo técnico, rubricas

export interface DocFonts {
  regular: PDFFont;
  bold: PDFFont;
  serif: PDFFont;
  serifBold: PDFFont;
}

/** Célula: espaço da assinatura, traço, papel (CONTRATADA/CONTRATANTE) e nome da parte, em 12 pt. */
export function drawSignatureCell(page: PDFPage, fonts: DocFonts, cell: CellGeometry, label: string, name: string, variant: "classic" | "stacked" = "classic"): void {
  if (variant === "stacked") {
    // Bloco emoldurado (sem linha de assinatura manuscrita): papel e nome no topo, assinatura e carimbo abaixo.
    page.drawRectangle({ x: cell.x, y: cell.top - STACKED_CELL_HEIGHT + 2, width: cell.width, height: STACKED_CELL_HEIGHT - 6, borderColor: LIGHT, borderWidth: 0.6 });
    drawLeft(page, fitText(fonts.serifBold, label, 12, cell.width - 20), fonts.serifBold, 12, cell.x + STACKED_PAD, cell.labelY);
    if (name) drawLeft(page, fitText(fonts.serif, name, 12, cell.width - 20), fonts.serif, 12, cell.x + STACKED_PAD, cell.nameY);
    return;
  }
  const center = cell.x + cell.width / 2;
  page.drawLine({ start: { x: cell.x + 6, y: cell.lineY }, end: { x: cell.x + cell.width - 6, y: cell.lineY }, thickness: 0.7, color: INK });
  drawCentered(page, fitText(fonts.serifBold, label, 12, cell.width - 8), fonts.serifBold, 12, center, cell.labelY);
  if (name) {
    wrapText(name, fonts.serif, 12, cell.width - 8).slice(0, 2)
      .forEach((line, index) => drawCentered(page, line, fonts.serif, 12, center, cell.nameY - index * 13));
  }
}

export interface EvidenceInput {
  signerName: string;
  /** Função ou condição em que assina (ex.: "Diretor — representante legal", "Testemunha"). */
  condition?: string | null;
  /** Pessoa jurídica (ou física) representada, com o documento DELA (ex.: "Padaria Ltda — CNPJ 12..."). */
  represents?: string | null;
  /** Rótulo da parte representada ("Empresa representada" para CNPJ; "Parte representada" para pessoa física). */
  representsLabel?: string | null;
  /** CPF do próprio signatário, somente quando efetivamente conhecido e válido. */
  cpf?: string | null;
  email?: string | null;
  authId?: string | null;
  ip?: string | null;
  signedAtIso: string;
  code?: string | null;
}

export function formatBrasilia(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }).replace(", ", " ");
}

export function evidenceLines(input: EvidenceInput): string[] {
  // CPF é sempre da PESSOA que assina; CNPJ/CPF da parte só aparece na linha da parte representada.
  // O CPF fica na linha de quem assina (mantém o carimbo em 8 pt); o documento da parte vai na linha da parte.
  const cpf = validCpfText(input.cpf);
  const lines = [`Assinado por: ${input.signerName}${cpf ? ` — CPF ${cpf}` : ""}`];
  if (input.condition) lines.push(`Condição: ${input.condition}`);
  if (input.represents) lines.push(`${input.representsLabel || "Representa"}: ${input.represents}`);
  if (input.email) lines.push(`E-mail: ${input.email}`);
  if (input.authId) lines.push(`ID de autenticação: ${input.authId}`);
  if (input.ip) lines.push(`IP: ${input.ip}`);
  lines.push(`Data e hora: ${formatBrasilia(input.signedAtIso)} (Brasília)`);
  if (input.code) lines.push(`Cód. Verificação: ${input.code}`);
  lines.push(LEGAL_BASIS);
  return lines;
}

/** Carimbo técnico legível (8 pt, quebra de linha), sempre dentro do bloco do próprio signatário. */
export function drawEvidenceBlock(page: PDFPage, fonts: DocFonts, rect: { x: number; y: number; width: number; height: number }, lines: string[]): void {
  page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: WHITE, opacity: 0.8 });
  const padding = 4;
  const maxWidth = rect.width - padding * 2;
  let size = 8;
  let wrapped: Array<{ text: string; bold: boolean }> = [];
  for (; size >= 7; size -= 0.25) {
    wrapped = lines.flatMap((line, index) => wrapText(line, index === 0 ? fonts.bold : fonts.regular, size, maxWidth).map((text) => ({ text, bold: index === 0 })));
    if (wrapped.length * (size + 1.4) <= rect.height - 2) break;
  }
  const step = size + 1.4;
  let y = rect.y + rect.height - size - 1;
  for (const line of wrapped) {
    if (y < rect.y) break; // nunca invade o bloco vizinho
    page.drawText(line.text, { x: rect.x + padding, y, size, font: line.bold ? fonts.bold : fonts.regular, color: line.bold ? INK : GRAY });
    y -= step;
  }
}

export async function drawVerificationQr(pdf: PDFDocument, page: PDFPage, fonts: DocFonts, spot: { x: number; y: number; size: number }, qrPng: Uint8Array): Promise<void> {
  const qr = await pdf.embedPng(qrPng);
  page.drawImage(qr, { x: spot.x, y: spot.y, width: spot.size, height: spot.size });
  drawCentered(page, "verificação", fonts.regular, 5.5, spot.x + spot.size / 2, spot.y - 6, GRAY);
}

/**
 * Rubrica: iniciais do signatário e o papel. NÃO reproduz a assinatura desenhada: indica as páginas abrangidas pelo
 * aceite eletrônico (o signatário confere o documento inteiro antes de aceitar; não rubrica página a página).
 */
export function drawInitialsMark(page: PDFPage, fonts: DocFonts, rect: { x: number; y: number; width: number; height: number }, initials: string, role: string): void {
  page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, borderColor: LIGHT, borderWidth: 0.4 });
  const size = Math.min(9, rect.height * 0.42);
  drawCentered(page, initials, fonts.bold, size, rect.x + rect.width / 2, rect.y + rect.height - size - 2.5, INK);
  drawCentered(page, fitText(fonts.regular, role, 5.2, rect.width - 2), fonts.regular, 5.2, rect.x + rect.width / 2, rect.y + 2.5, GRAY);
}

/** Conclusão: marca d'água em todas as páginas e registro discreto sob as assinaturas. Uma única vez. */
export async function completeDocument(pdf: PDFDocument, fonts: DocFonts, plan: SignaturePlan, completedAtIso: string): Promise<void> {
  if (isCompleted(pdf)) return;
  await applyBrandWatermarkOnce(pdf);
  const page = pdf.getPage(plan.completion.page - 1);
  const lines = wrapText(
    `Documento assinado eletronicamente por todos os signatários previstos; concluído em ${formatBrasilia(completedAtIso)} (Brasília). As rubricas indicam as páginas abrangidas pelo aceite eletrônico de cada signatário.`,
    fonts.regular, 7.5, PAGE.width - MARGIN_X * 2,
  );
  lines.forEach((line, index) => page.drawText(line, { x: MARGIN_X, y: plan.completion.y - index * 9, size: 7.5, font: fonts.regular, color: GRAY }));
  setTokens(pdf, [...keywordTokens(pdf), COMPLETED_FLAG]);
}

// ------------------------------------------------------------------ dados das partes a partir do cabeçalho

/** CPF/CNPJ declarado nas linhas de qualificação já usadas no cabeçalho das partes (nunca inventa). */
export function taxIdFromLines(lines: string[] | undefined): string {
  for (const line of lines ?? []) {
    const match = /^(?:CPF\/CNPJ|CNPJ|CPF)[:\s]+(.+)$/i.exec(line.trim());
    if (match && !/PENDENTE/i.test(match[1])) {
      const chars = match[1].toUpperCase().replace(/[^A-Z0-9]/g, "");
      const digits = match[1].replace(/\D/g, "");
      if (chars.length === 14) return `${chars.slice(0, 2)}.${chars.slice(2, 5)}.${chars.slice(5, 8)}/${chars.slice(8, 12)}-${chars.slice(12)}`;
      if (digits.length === 11 && chars.length === 11) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
      return match[1].trim();
    }
  }
  return "";
}

export function nameFromLines(lines: string[] | undefined): string {
  const first = (lines ?? [])[0]?.trim() ?? "";
  return /PENDENTE/i.test(first) ? "" : first;
}

const formatCpfDigits = (d: string): string => `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
const formatCnpjDigits = (d: string): string => `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;

/** CPF formatado somente se tiver 11 dígitos com dígitos verificadores válidos; senão null (nunca imprime CPF inválido). */
export function validCpfText(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length === 11 && isValidCpf(digits) ? formatCpfDigits(digits) : null;
}

/** Documento da parte já validado: CNPJ (empresa) ou CPF (pessoa física). Inválido/ausente => null. */
export function validPartyDocument(taxId: string | null | undefined): { kind: "CNPJ" | "CPF"; text: string } | null {
  // CNPJ alfanumérico (desde 07/2026): letras são preservadas; CPF continua só com dígitos.
  const chars = (taxId ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (chars.length === 14 && isValidCnpj(chars)) return { kind: "CNPJ", text: formatCnpjDigits(chars) };
  if (/^\d{11}$/.test(chars) && isValidCpf(chars)) return { kind: "CPF", text: formatCpfDigits(chars) };
  return null;
}

/**
 * Representante legal declarado nas linhas de qualificação ("Representante: Nome, CPF ..." do cliente;
 * "Representante legal: Nome, nacionalidade, CPF ..., cargo" da CONTRATADA). CPF só quando válido.
 */
export function representativeFromLines(lines: string[] | undefined): { name: string; cpf: string | null } | null {
  for (const line of lines ?? []) {
    const match = /^Representante(?: legal)?:\s*(.+)$/i.exec(line.trim());
    if (!match || /PENDENTE/i.test(match[1])) continue;
    const name = match[1].split(",")[0].trim();
    const cpf = /CPF\s*([\d.\-\s]{11,18})/i.exec(match[1]);
    return name ? { name, cpf: validCpfText(cpf?.[1]) } : null;
  }
  return null;
}

export const isCompanyTaxId = (taxId: string): boolean => taxId.toUpperCase().replace(/[^A-Z0-9]/g, "").length === 14;
export const normalizePersonName = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
