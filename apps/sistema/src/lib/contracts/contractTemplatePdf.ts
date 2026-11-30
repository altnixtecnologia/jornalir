import "server-only";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  BODY_BOTTOM, BODY_TOP, CELL_HEIGHT, INK, MARGIN_X, PAGE,
  cellGeometry, documentVerificationCode, drawDocumentFooter, drawDocumentHeader, drawSignatureCell,
  nameFromLines, taxIdFromLines, wrapText, writeAnchor, type DocFonts, type DocumentAnchor,
} from "./contractDocumentStyle";

/** Bloco de identificação das partes, desenhado no início da 1ª página (Etapa 2 de Contratos, 08/11/2026). */
export interface ContractPartiesBlock {
  contractor: string[];
  contractee: string[];
  /** Rótulos das colunas (padrão CONTRATADA/CONTRATANTE; locação: LOCADORA/LOCATÁRIO). */
  contractorLabel?: string;
  contracteeLabel?: string;
}

/** Identificação documental (padrão visual de 01/12/2026). Tudo opcional; nada aqui altera o texto jurídico. */
export interface ContractDocumentIdentity {
  /** Tipo e número do documento no rodapé. Padrão: "<título> nº <referência>". */
  label?: string;
  /** Nome do cliente no rodapé. Padrão: 1ª linha da CONTRATANTE no cabeçalho das partes. */
  clientName?: string;
  /**
   * Identificador ESTÁVEL do documento emitido (ex.: id do registro/arquivo). Gera o código de verificação do
   * rodapé e do carimbo. Ausente = prévia/minuta: o rodapé informa que não há código.
   */
  verificationSeed?: string;
  /**
   * Bloco "Assinaturas" na última página (local e data, CONTRATADA/CONTRATANTE e espaço do carimbo técnico).
   * Padrão: ligado quando há cabeçalho das partes.
   */
  signatureSection?: boolean;
}

export interface ContractTemplatePdfInput {
  title: string;
  content: string;
  contractReference: string;
  templateTitle: string;
  templateVersion: number;
  generatedAt: string;
  /** Cabeçalho CONTRATADA / CONTRATANTE (opcional; documentos antigos não passam). */
  parties?: ContractPartiesBlock;
  /**
   * Marca VISÍVEL em TODAS as páginas (tarja diagonal + faixa no topo e no
   * rodapé), ex.: "MINUTA DE TESTE — SEM EFEITO CONTRATUAL". Opcional.
   */
  watermark?: string;
  document?: ContractDocumentIdentity;
}

/** Corpo do contrato com fonte mínima de 12 pontos (revisão jurídica preliminar, 02/12/2026). */
export const BODY_SIZE = 12;
const LINE_HEIGHT = 16;
const TITLE_SIZE = 14;
const CONTENT_WIDTH = PAGE.width - MARGIN_X * 2;

const CHAR_REPLACEMENTS: Record<string, string> = {
  "→": "->", "←": "<-", "↔": "<->", "≥": ">=", "≤": "<=", "≠": "!=", "✓": "v", "✔": "v", "✗": "x", "★": "*",
  " ": " ", " ": " ", " ": " ", "​": "", "﻿": "",
};

/**
 * As fontes padrão do PDF (WinAnsi) não codificam qualquer caractere Unicode
 * (ex.: "→"): desenhar um deles LANÇA erro e derrubaria a geração do
 * documento. Troca por equivalente seguro ("->") ou "?" — nunca falha e
 * nunca altera os acentos do português, que a fonte codifica.
 */
export function winAnsiSafe(text: string, supported: Set<number>): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp === 10 || cp === 13) { out += ch; continue; }
    if (cp === 9) { out += "    "; continue; }
    if (cp < 32) continue;
    if (supported.has(cp)) { out += ch; continue; }
    out += CHAR_REPLACEMENTS[ch] ?? "?";
  }
  return out;
}

const WATERMARK_COLOR = rgb(0.78, 0.1, 0.1);

/** Marca TEXTUAL de minuta/teste: faixa no topo/rodapé e tarja diagonal em cada página. Só texto literal. */
function drawTextWatermark(page: PDFPage, bold: PDFFont, text: string): void {
  const label = text.slice(0, 80);
  page.drawRectangle({ x: 0, y: PAGE.height - 6, width: PAGE.width, height: 6, color: WATERMARK_COLOR });
  const bannerSize = 9;
  const bannerWidth = bold.widthOfTextAtSize(label, bannerSize);
  const x = Math.max(MARGIN_X, (PAGE.width - bannerWidth) / 2);
  page.drawText(label, { x, y: PAGE.height - 18, size: bannerSize, font: bold, color: WATERMARK_COLOR });
  page.drawText(label, { x, y: 14, size: bannerSize, font: bold, color: WATERMARK_COLOR });
  let size = 44;
  while (size > 18 && bold.widthOfTextAtSize(label, size) > 640) size -= 2;
  const width = bold.widthOfTextAtSize(label, size);
  const rad = (45 * Math.PI) / 180;
  page.drawText(label, {
    x: PAGE.width / 2 - (width / 2) * Math.cos(rad), y: PAGE.height / 2 - (width / 2) * Math.sin(rad),
    size, font: bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: degrees(45),
  });
}

/**
 * Estilo da linha: "**texto**" (linha inteira) = destaque de cláusula limitativa de direitos; título de cláusula
 * numerada em maiúsculas (ex.: "4. INADIMPLÊNCIA, SUSPENSÃO E RESTABELECIMENTO") = negrito. Os asteriscos nunca
 * são impressos.
 */
export function lineStyle(rawLine: string): { text: string; emphasis: boolean } {
  const trimmed = rawLine.trim();
  const marked = /^\*\*(.+)\*\*$/.exec(trimmed);
  if (marked) return { text: marked[1].trim(), emphasis: true };
  const heading = /^\d+(\.\d+)*\.?\s+[A-ZÀ-ÖØ-Þ0-9 ,;:()/–—-]+$/.test(trimmed) && /[A-ZÀ-Þ]{3}/.test(trimmed);
  // Título do instrumento / do Anexo / de cada item do Anexo: linha toda em maiúsculas (sem rótulo "PARTE:").
  const title = isTitleLine(trimmed);
  return { text: rawLine, emphasis: heading || title };
}

function isTitleLine(trimmed: string): boolean {
  return trimmed.length >= 8 && !/[a-zß-ÿ]/.test(trimmed) && /[A-ZÀ-Þ]{3}/.test(trimmed) && !/^[A-ZÀ-Þ]+:/.test(trimmed);
}

const isRule = (line: string): boolean => /^_{8,}$/.test(line.trim());
const isRoleLabel = (line: string | undefined): boolean => Boolean(line && line.trim() && line.trim().length <= 60 && !isRule(line));

/**
 * Localiza as linhas de assinatura em texto ("_____" + papel) — a ÚLTIMA sequência delas no documento — e a frase
 * "Local e data…" que as antecede, e as retira do corpo: o gerador as substitui pelo bloco "Assinaturas" desenhado
 * no FIM do documento (depois do Anexo Operacional, quando houver), de modo que as assinaturas abranjam o
 * instrumento inteiro e fiquem na última página. O texto jurídico não muda: a frase "Local e data" é reimpressa
 * literalmente no bloco; só os traços em texto deixam de ser impressos.
 */
export function splitSignatureTail(content: string): { body: string; localLine: string | null; labels: string[] } {
  const lines = content.split("\n");
  // Última sequência de pares traço+papel (linhas em branco entre os pares são aceitas).
  let groupStart = -1;
  let groupEnd = -1;
  for (let i = lines.length - 2; i >= 0; i -= 1) {
    if (isRule(lines[i]) && isRoleLabel(lines[i + 1])) {
      if (groupEnd < 0) groupEnd = i + 1;
      groupStart = i;
      let j = i - 1;
      while (j >= 0 && !lines[j].trim()) j -= 1;
      if (j >= 1 && isRoleLabel(lines[j]) && isRule(lines[j - 1])) { i = j; continue; }
      break;
    }
  }
  if (groupStart < 0) return { body: content, localLine: null, labels: [] };
  const labels: string[] = [];
  for (let i = groupStart; i < groupEnd; i += 1) if (isRule(lines[i])) labels.push(lines[i + 1].trim());
  let start = groupStart;
  let k = groupStart - 1;
  while (k >= 0 && !lines[k].trim()) k -= 1;
  let localLine: string | null = null;
  if (k >= 0 && /^Local e data\b/i.test(lines[k].trim())) {
    localLine = lines[k].trim();
    start = k;
  }
  const body = [...lines.slice(0, start), ...lines.slice(groupEnd + 1)].join("\n").replace(/\n{3,}/g, "\n\n");
  return { body, localLine, labels };
}

/** O texto já qualifica as duas partes ("CONTRATANTE: …" e "CONTRATADA: …")? Então a caixa das partes seria repetição. */
function textQualifiesParties(content: string, parties: ContractPartiesBlock): boolean {
  const role = (label: string | undefined, fallback: string): RegExp => new RegExp(`^\\s*${(label ?? fallback).replace(/[()]/g, ".")}\\s*(\\(A\\))?:`, "im");
  return role(parties.contractorLabel, "CONTRATADA").test(content) && role(parties.contracteeLabel, "CONTRATANTE").test(content);
}

/** Cabeçalho das partes em duas colunas (traço fino, sem preenchimento); devolve o novo `y`. */
function drawPartiesBlock(page: PDFPage, fonts: DocFonts, parties: ContractPartiesBlock, startY: number): number {
  const gap = 14;
  const columnWidth = (CONTENT_WIDTH - gap) / 2;
  // A qualificação das partes faz parte do corpo do contrato: mesma fonte mínima de 12 pontos.
  const layout = (lines: string[]): string[] => lines.flatMap((line) => wrapText(line, fonts.serif, BODY_SIZE, columnWidth - 12));
  const left = layout(parties.contractor);
  const right = layout(parties.contractee);
  const rows = Math.max(left.length, right.length, 1);
  const boxHeight = 26 + rows * LINE_HEIGHT + 6;
  const top = startY + 8;
  for (const [index, lines, title] of [
    [0, left, parties.contractorLabel ?? "CONTRATADA"],
    [1, right, parties.contracteeLabel ?? "CONTRATANTE"],
  ] as const) {
    const x = MARGIN_X + index * (columnWidth + gap);
    page.drawRectangle({ x, y: top - boxHeight, width: columnWidth, height: boxHeight, borderColor: rgb(0.75, 0.78, 0.82), borderWidth: 0.5 });
    page.drawText(title, { x: x + 6, y: top - 16, size: BODY_SIZE, font: fonts.serifBold, color: INK });
    lines.forEach((line, lineIndex) => {
      page.drawText(line, { x: x + 6, y: top - 32 - lineIndex * LINE_HEIGHT, size: BODY_SIZE, font: fonts.serif, color: INK });
    });
  }
  return top - boxHeight - LINE_HEIGHT;
}

function defaultLabel(title: string, reference: string): string {
  const ref = reference.trim();
  return ref ? `${title} nº ${ref}` : title;
}

/**
 * Gera o PDF do contrato a partir do conteúdo já resolvido (placeholders substituídos — ver
 * contract-template-merge.ts), no PADRÃO DOCUMENTAL (contractDocumentStyle.ts): A4, logotipo oficial no
 * cabeçalho, título forte, cláusulas numeradas, rodapé "Documento | Cliente / Cód. Verificação / Página X de Y" e,
 * quando há partes, o bloco "Assinaturas" na última página. Única biblioteca de PDF do projeto (pdf-lib); nunca
 * interpreta o conteúdo como HTML/script — só desenha o texto literal, linha a linha.
 */
export async function buildContractTemplatePdf(rawInput: ContractTemplatePdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts: DocFonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    serif: await pdf.embedFont(StandardFonts.TimesRoman),
    serifBold: await pdf.embedFont(StandardFonts.TimesRomanBold),
  };
  const supported = new Set<number>(fonts.serif.getCharacterSet());
  const safe = (text: string): string => winAnsiSafe(text, supported);
  const parties = rawInput.parties
    ? {
        contractor: rawInput.parties.contractor.map(safe), contractee: rawInput.parties.contractee.map(safe),
        contractorLabel: rawInput.parties.contractorLabel ? safe(rawInput.parties.contractorLabel) : undefined,
        contracteeLabel: rawInput.parties.contracteeLabel ? safe(rawInput.parties.contracteeLabel) : undefined,
      }
    : undefined;
  const identity = rawInput.document ?? {};
  const withSignatures = identity.signatureSection ?? Boolean(parties);
  const title = safe(rawInput.title);
  const reference = safe(rawInput.contractReference);
  const watermark = rawInput.watermark ? safe(rawInput.watermark) : undefined;

  // Título forte no topo: a 1ª linha do texto, quando é o título do instrumento (maiúsculas); senão o título do modelo.
  let content = safe(rawInput.content);
  let mainTitle = title;
  const firstLine = content.split("\n").find((line) => line.trim()) ?? "";
  if (isTitleLine(firstLine.trim()) && firstLine.trim().length <= 140) {
    mainTitle = firstLine.trim();
    content = content.slice(content.indexOf(firstLine) + firstLine.length);
  }
  const tail = withSignatures ? splitSignatureTail(content) : { body: content, localLine: null, labels: [] as string[] };

  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = BODY_TOP;
  const newPage = (): void => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = BODY_TOP;
  };

  for (const line of wrapText(mainTitle, fonts.serifBold, TITLE_SIZE, CONTENT_WIDTH)) {
    page.drawText(line, { x: (PAGE.width - fonts.serifBold.widthOfTextAtSize(line, TITLE_SIZE)) / 2, y, size: TITLE_SIZE, font: fonts.serifBold, color: INK });
    y -= TITLE_SIZE + 5;
  }
  y -= 10;
  // Caixa das partes só quando o texto NÃO traz a qualificação (evita repetir as mesmas informações).
  if (parties && !textQualifiesParties(content, parties)) y = drawPartiesBlock(page, fonts, parties, y);

  const paragraphs = tail.body.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 0);
  for (const paragraph of paragraphs) {
    for (const rawLine of paragraph.split("\n")) {
      // Destaque: título de cláusula, ou linha marcada **assim** (cláusula limitativa de direitos), sai em negrito.
      const { text, emphasis } = lineStyle(rawLine);
      const face = emphasis ? fonts.serifBold : fonts.serif;
      const wrapped = text.trim() ? wrapText(text, face, BODY_SIZE, CONTENT_WIDTH) : [""];
      for (const line of wrapped) {
        if (y < BODY_BOTTOM) newPage();
        page.drawText(line, { x: MARGIN_X, y, size: BODY_SIZE, font: face, color: INK });
        y -= LINE_HEIGHT;
      }
    }
    y -= LINE_HEIGHT * 0.6; // espaço entre parágrafos
    if (y < BODY_BOTTOM) newPage();
  }

  // Bloco "Assinaturas" na última página: local e data (frase do próprio modelo), título e as células das partes.
  let signatureArea: DocumentAnchor["signature"] | null = null;
  const contractorLabel = parties?.contractorLabel ?? (tail.labels.find((l) => /CONTRATADA|LOCADORA/i.test(l)) ?? "CONTRATADA");
  const contracteeLabel = parties?.contracteeLabel ?? (tail.labels.find((l) => /CONTRATANTE|LOCAT/i.test(l)) ?? "CONTRATANTE");
  if (withSignatures) {
    const localLines = tail.localLine ? wrapText(tail.localLine, fonts.serif, BODY_SIZE, CONTENT_WIDTH) : [];
    const needed = localLines.length * LINE_HEIGHT + 10 + LINE_HEIGHT + 14 + CELL_HEIGHT;
    if (y - needed < BODY_BOTTOM - 12) newPage();
    for (const line of localLines) {
      page.drawText(line, { x: MARGIN_X, y, size: BODY_SIZE, font: fonts.serif, color: INK });
      y -= LINE_HEIGHT;
    }
    if (localLines.length) y -= 10;
    const heading = "ASSINATURAS";
    page.drawText(heading, { x: (PAGE.width - fonts.serifBold.widthOfTextAtSize(heading, BODY_SIZE)) / 2, y, size: BODY_SIZE, font: fonts.serifBold, color: INK });
    y -= 14;
    const areaTop = y;
    drawSignatureCell(page, fonts, cellGeometry(areaTop, 0), contractorLabel, nameFromLines(parties?.contractor), false);
    drawSignatureCell(page, fonts, cellGeometry(areaTop, 1), contracteeLabel, nameFromLines(parties?.contractee), false);
    signatureArea = { page: pdf.getPageCount(), top: areaTop, floor: BODY_BOTTOM - 12 };
  }

  // Cabeçalho/rodapé desenhados DEPOIS de montar todas as páginas — só assim "Página X de Y" sabe o total real.
  // Rodapé entregue ao cliente: sem versão de software. A versão EXATA do modelo fica registrada no sistema
  // (commercial_contract_documents / contract_documents: template_id + template_version).
  const code = identity.verificationSeed ? documentVerificationCode(identity.verificationSeed) : null;
  const label = safe(identity.label ?? defaultLabel(title, reference));
  const client = safe(identity.clientName ?? nameFromLines(parties?.contractee));
  const pages = pdf.getPages();
  for (const [index, p] of pages.entries()) {
    await drawDocumentHeader(pdf, p);
    drawDocumentFooter(p, fonts.regular, { label, client, code, pageLabel: `Página ${index + 1} de ${pages.length}` });
    if (watermark) drawTextWatermark(p, fonts.bold, watermark);
  }

  if (signatureArea) {
    writeAnchor(pdf, {
      v: 1, code, label, client,
      contractor: { label: contractorLabel, name: nameFromLines(parties?.contractor), taxId: taxIdFromLines(parties?.contractor) },
      contractee: { label: contracteeLabel, name: nameFromLines(parties?.contractee), taxId: taxIdFromLines(parties?.contractee) },
      signature: signatureArea,
      pages: pages.length,
    });
  }
  pdf.setTitle(title.slice(0, 180));
  pdf.setSubject(label.slice(0, 180));
  const generated = new Date(rawInput.generatedAt);
  if (!Number.isNaN(generated.getTime())) {
    pdf.setCreationDate(generated);
    pdf.setModificationDate(generated);
  }
  return pdf.save({ useObjectStreams: false });
}
