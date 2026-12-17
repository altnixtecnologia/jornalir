import "server-only";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  BODY_BOTTOM, BODY_TOP, COMPLETION_SPACE, INK, MARGIN_X, PAGE, SIGNATURE_FLOOR, STACKED_CELL_HEIGHT,
  stackedCellAt, documentVerificationCode, drawDocumentFooter, drawDocumentHeader, drawSignatureCell,
  nameFromLines, representativeFromLines, taxIdFromLines, wrapText, writeAnchor, type DocFonts,
} from "./contractDocumentStyle";

/** Bloco de identificação das partes, desenhado no início da 1ª página (Etapa 2 de Contratos, 08/11/2026). */
export interface ContractPartiesBlock {
  contractor: string[];
  contractee: string[];
  /** Rótulos das colunas (padrão CONTRATADA/CONTRATANTE; locação: LOCADORA/LOCATÁRIO). */
  contractorLabel?: string;
  contracteeLabel?: string;
}

/** Identificação documental. Tudo opcional; nada aqui altera o texto jurídico. */
export interface ContractDocumentIdentity {
  /** Tipo e número legível do documento no rodapé. Padrão: "<título> nº <referência>". */
  label?: string;
  /** Nome do contratante no rodapé. Padrão: 1ª linha da CONTRATANTE no cabeçalho das partes (da contratação). */
  clientName?: string;
  /**
   * Identificador ESTÁVEL do documento emitido. Gera o código de verificação do rodapé e dos carimbos.
   * Ausente = prévia/minuta: o rodapé informa que não há código.
   */
  verificationSeed?: string;
  /** Bloco "Assinaturas" (local e data, CONTRATADA/CONTRATANTE). Padrão: ligado quando há cabeçalho das partes. */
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
  /** Identificação de MINUTA/teste em todas as páginas (discreta). Opcional. */
  watermark?: string;
  document?: ContractDocumentIdentity;
}

/** Corpo do contrato com fonte mínima de 12 pontos (revisão jurídica preliminar, 02/12/2026). */
export const BODY_SIZE = 12;
const LINE_HEIGHT = 15.5;
const PARAGRAPH_GAP = 7;
const TITLE_SIZE = 14;
const CONTENT_WIDTH = PAGE.width - MARGIN_X * 2;

const CHAR_REPLACEMENTS: Record<string, string> = {
  "→": "->", "←": "<-", "↔": "<->", "≥": ">=", "≤": "<=", "≠": "!=", "✓": "v", "✔": "v", "✗": "x", "★": "*",
  " ": " ", " ": " ", " ": " ", "​": "", "﻿": "",
};

/**
 * As fontes padrão do PDF (WinAnsi) não codificam qualquer caractere Unicode (ex.: "→"): desenhar um deles LANÇA
 * erro. Troca por equivalente seguro ("->") ou "?" — nunca falha e nunca altera os acentos do português.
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

/** Identificação de MINUTA: discreta (faixa pequena no cabeçalho e tarja diagonal cinza clara). Só texto literal. */
function drawTextWatermark(page: PDFPage, bold: PDFFont, text: string): void {
  const label = text.slice(0, 80);
  const color = rgb(0.6, 0.1, 0.1);
  const bannerSize = 7.5;
  const bannerWidth = bold.widthOfTextAtSize(label, bannerSize);
  page.drawText(label, { x: PAGE.width - MARGIN_X - bannerWidth, y: PAGE.height - 40, size: bannerSize, font: bold, color });
  let size = 40;
  while (size > 16 && bold.widthOfTextAtSize(label, size) > 600) size -= 2;
  const width = bold.widthOfTextAtSize(label, size);
  const rad = (45 * Math.PI) / 180;
  page.drawText(label, {
    x: PAGE.width / 2 - (width / 2) * Math.cos(rad), y: PAGE.height / 2 - (width / 2) * Math.sin(rad),
    size, font: bold, color: rgb(0.5, 0.5, 0.5), opacity: 0.1, rotate: degrees(45),
  });
}

/**
 * Estilo da linha: "**texto**" (linha inteira) = destaque de cláusula limitativa de direitos; título de cláusula
 * numerada em maiúsculas = negrito. Os asteriscos nunca são impressos.
 */
export function lineStyle(rawLine: string): { text: string; emphasis: boolean } {
  const trimmed = rawLine.trim();
  const marked = /^\*\*(.+)\*\*$/.exec(trimmed);
  if (marked) return { text: marked[1].trim(), emphasis: true };
  return { text: rawLine, emphasis: isClauseHeading(trimmed) || isTitleLine(trimmed) };
}

function isClauseHeading(trimmed: string): boolean {
  return /^\d+(\.\d+)*\.?\s+[A-ZÀ-ÖØ-Þ0-9 ,;:()/–—-]+$/.test(trimmed) && /[A-ZÀ-Þ]{3}/.test(trimmed);
}

function isTitleLine(trimmed: string): boolean {
  return trimmed.length >= 8 && !/[a-zß-ÿ]/.test(trimmed) && /[A-ZÀ-Þ]{3}/.test(trimmed) && !/^[A-ZÀ-Þ]+:/.test(trimmed);
}

const isRule = (line: string): boolean => /^_{8,}$/.test(line.trim());
const isRoleLabel = (line: string | undefined): boolean => Boolean(line && line.trim() && line.trim().length <= 60 && !isRule(line));

/**
 * Localiza as linhas de assinatura em texto ("_____" + papel) — a ÚLTIMA sequência delas — e a frase "Local e
 * data…" que as antecede, e as retira do corpo: o gerador as substitui pelo bloco "Assinaturas" no FIM do documento
 * (depois do Anexo, quando houver). O texto jurídico não muda: a frase "Local e data" é reimpressa literalmente.
 */
export function splitSignatureTail(content: string): { body: string; localLine: string | null; labels: string[] } {
  const lines = content.split("\n");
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

/** Caixa das partes em duas colunas; devolve a altura usada. */
function drawPartiesBlock(page: PDFPage, fonts: DocFonts, parties: ContractPartiesBlock, top: number): number {
  const gap = 14;
  const columnWidth = (CONTENT_WIDTH - gap) / 2;
  const layout = (lines: string[]): string[] => lines.flatMap((line) => wrapText(line, fonts.serif, BODY_SIZE, columnWidth - 12));
  const left = layout(parties.contractor);
  const right = layout(parties.contractee);
  const boxHeight = 26 + Math.max(left.length, right.length, 1) * LINE_HEIGHT + 6;
  for (const [index, lines, title] of [[0, left, parties.contractorLabel ?? "CONTRATADA"], [1, right, parties.contracteeLabel ?? "CONTRATANTE"]] as const) {
    const x = MARGIN_X + index * (columnWidth + gap);
    page.drawRectangle({ x, y: top - boxHeight, width: columnWidth, height: boxHeight, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.5 });
    page.drawText(title, { x: x + 6, y: top - 16, size: BODY_SIZE, font: fonts.serifBold, color: INK });
    lines.forEach((line, lineIndex) => page.drawText(line, { x: x + 6, y: top - 32 - lineIndex * LINE_HEIGHT, size: BODY_SIZE, font: fonts.serif, color: INK }));
  }
  return boxHeight;
}

function partiesBlockHeight(fonts: DocFonts, parties: ContractPartiesBlock): number {
  const columnWidth = (CONTENT_WIDTH - 14) / 2;
  const count = (lines: string[]): number => lines.flatMap((line) => wrapText(line, fonts.serif, BODY_SIZE, columnWidth - 12)).length;
  return 26 + Math.max(count(parties.contractor), count(parties.contractee), 1) * LINE_HEIGHT + 6;
}

interface RichSegment { text: string; bold: boolean }
interface Paragraph { lines: Array<{ text: string; bold: boolean; rich?: RichSegment[] }>; heading: boolean }

/** Divide "texto **negrito** texto" em trechos; sem marcação devolve null (linha comum). Os asteriscos nunca são impressos. */
export function inlineSegments(line: string): RichSegment[] | null {
  if (!/\*\*.+?\*\*/.test(line)) return null;
  const out: RichSegment[] = [];
  let last = 0;
  for (const match of line.matchAll(/\*\*(.+?)\*\*/g)) {
    if (match.index! > last) out.push({ text: line.slice(last, match.index), bold: false });
    out.push({ text: match[1], bold: true });
    last = match.index! + match[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last), bold: false });
  return out.filter((segment) => segment.text.length > 0);
}

/** Quebra de linha com trechos em negrito e normal (medida palavra a palavra, cada uma na sua fonte). */
export function wrapRichText(segments: RichSegment[], fonts: DocFonts, size: number, maxWidth: number): RichSegment[][] {
  const words: Array<{ word: string; bold: boolean }> = [];
  for (const segment of segments) for (const word of segment.text.split(/\s+/).filter(Boolean)) words.push({ word, bold: segment.bold });
  const spaceWidth = fonts.serif.widthOfTextAtSize(" ", size);
  const lines: RichSegment[][] = [];
  let current: Array<{ word: string; bold: boolean }> = [];
  let width = 0;
  const flush = (): void => {
    if (!current.length) return;
    const merged: RichSegment[] = [];
    current.forEach((item, index) => {
      const text = (index > 0 ? " " : "") + item.word;
      const previous = merged[merged.length - 1];
      if (previous && previous.bold === item.bold) previous.text += text;
      else if (index > 0 && previous) { previous.text += " "; merged.push({ text: item.word, bold: item.bold }); }
      else merged.push({ text: item.word, bold: item.bold });
    });
    lines.push(merged);
    current = [];
    width = 0;
  };
  for (const item of words) {
    const w = (item.bold ? fonts.serifBold : fonts.serif).widthOfTextAtSize(item.word, size);
    const needed = current.length ? width + spaceWidth + w : w;
    if (current.length && needed > maxWidth) flush();
    width = current.length ? width + spaceWidth + w : w;
    current.push(item);
  }
  flush();
  return lines.length ? lines : [[{ text: "", bold: false }]];
}

type Op = (page: PDFPage) => void;

interface Layout { pages: Op[][]; signature: { page: number; top: number } | null; signatureAlone: boolean }

function titleCase(label: string): string {
  return label.charAt(0) + label.slice(1).toLowerCase();
}

/**
 * Gera o PDF do contrato a partir do conteúdo já resolvido, no PADRÃO DOCUMENTAL (contractDocumentStyle.ts).
 * Paginação: título de cláusula nunca isolado no fim da página (segue com pelo menos duas linhas), parágrafo não deixa
 * uma única linha numa página, a última página de conteúdo é aproveitada para as assinaturas e, quando o bloco de
 * assinaturas ficaria sozinho, o último parágrafo o acompanha. A fonte nunca é reduzida para caber.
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

  // Título forte no topo: a 1ª linha em maiúsculas do texto (avisos de minuta não são título); senão o título do modelo.
  let content = safe(rawInput.content);
  let mainTitle = title;
  const lines = content.split("\n");
  const titleIndex = lines.findIndex((line) => line.trim() && !/^(MINUTA|DOCUMENTO NÃO EMITIDO)/i.test(line.trim()));
  if (titleIndex >= 0 && isTitleLine(lines[titleIndex].trim()) && lines[titleIndex].trim().length <= 140) {
    mainTitle = lines[titleIndex].trim();
    lines.splice(titleIndex, 1);
    content = lines.join("\n");
  }
  const tail = withSignatures ? splitSignatureTail(content) : { body: content, localLine: null, labels: [] as string[] };
  const contractorLabel = parties?.contractorLabel ?? (tail.labels.find((l) => /CONTRATADA|LOCADORA/i.test(l)) ?? "CONTRATADA");
  const contracteeLabel = parties?.contracteeLabel ?? (tail.labels.find((l) => /CONTRATANTE|LOCAT/i.test(l)) ?? "CONTRATANTE");
  const showPartiesBox = Boolean(parties && !textQualifiesParties(content, parties));

  const paragraphs: Paragraph[] = tail.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((paragraph) => {
    const rawLines = paragraph.split("\n");
    return {
      heading: isClauseHeading(rawLines[0].trim()) || isTitleLine(rawLines[0].trim()),
      lines: rawLines.flatMap((rawLine) => {
        const { text, emphasis } = lineStyle(rawLine);
        const rich = emphasis ? null : inlineSegments(text);
        if (rich) {
          return wrapRichText(rich, fonts, BODY_SIZE, CONTENT_WIDTH).map((segments) => ({ text: segments.map((segment) => segment.text).join(""), bold: false, rich: segments }));
        }
        const face = emphasis ? fonts.serifBold : fonts.serif;
        return (text.trim() ? wrapText(text, face, BODY_SIZE, CONTENT_WIDTH) : [""]).map((line) => ({ text: line, bold: emphasis }));
      }),
    };
  });
  const localLines = tail.localLine ? wrapText(tail.localLine, fonts.serif, BODY_SIZE, CONTENT_WIDTH) : [];
  const signatureNeeds = localLines.length * LINE_HEIGHT + (localLines.length ? 8 : 0) + LINE_HEIGHT + 8 + STACKED_CELL_HEIGHT * 2 + COMPLETION_SPACE;

  const plan = (breakBefore: number | null): Layout => {
    const pages: Op[][] = [[]];
    let y = BODY_TOP;
    const push = (op: Op): void => { pages[pages.length - 1].push(op); };
    const newPage = (): void => { pages.push([]); y = BODY_TOP; };
    const fits = (): number => (y < BODY_BOTTOM ? 0 : Math.floor((y - BODY_BOTTOM) / LINE_HEIGHT) + 1);

    for (const line of wrapText(mainTitle, fonts.serifBold, TITLE_SIZE, CONTENT_WIDTH)) {
      const at = y;
      push((page) => page.drawText(line, { x: (PAGE.width - fonts.serifBold.widthOfTextAtSize(line, TITLE_SIZE)) / 2, y: at, size: TITLE_SIZE, font: fonts.serifBold, color: INK }));
      y -= TITLE_SIZE + 5;
    }
    y -= 8;
    if (showPartiesBox && parties) {
      const top = y + 8;
      push((page) => { drawPartiesBlock(page, fonts, parties, top); });
      y = top - partiesBlockHeight(fonts, parties) - LINE_HEIGHT;
    }

    paragraphs.forEach((paragraph, index) => {
      if (breakBefore !== null && index === breakBefore && pages[pages.length - 1].length > 0) newPage();
      let remaining = paragraph.lines.slice();
      let first = true;
      while (remaining.length > 0) {
        // Título de cláusula segue com pelo menos duas linhas; nenhum trecho começa com uma linha isolada.
        const minFirst = Math.min(paragraph.heading && first ? 3 : 2, remaining.length);
        first = false;
        let avail = fits();
        if (avail < minFirst) { newPage(); avail = fits(); }
        let take = Math.min(avail, remaining.length);
        // Viúva: nunca deixar só uma linha do parágrafo na página seguinte.
        if (take < remaining.length && remaining.length - take === 1 && take - 1 >= minFirst) take -= 1;
        for (const line of remaining.slice(0, take)) {
          const at = y;
          push((page) => {
            if (!line.rich) { page.drawText(line.text, { x: MARGIN_X, y: at, size: BODY_SIZE, font: line.bold ? fonts.serifBold : fonts.serif, color: INK }); return; }
            let x = MARGIN_X;
            for (const segment of line.rich) {
              const face = segment.bold ? fonts.serifBold : fonts.serif;
              page.drawText(segment.text, { x, y: at, size: BODY_SIZE, font: face, color: INK });
              x += face.widthOfTextAtSize(segment.text, BODY_SIZE);
            }
          });
          y -= LINE_HEIGHT;
        }
        remaining = remaining.slice(take);
        if (remaining.length > 0) newPage();
      }
      y -= PARAGRAPH_GAP;
    });

    if (!withSignatures) return { pages, signature: null, signatureAlone: false };
    let signatureAlone = false;
    if (y - signatureNeeds < SIGNATURE_FLOOR) {
      newPage();
      signatureAlone = true;
    } else if (pages[pages.length - 1].length === 0) {
      signatureAlone = true;
    }
    for (const line of localLines) {
      const at = y;
      push((page) => page.drawText(line, { x: MARGIN_X, y: at, size: BODY_SIZE, font: fonts.serif, color: INK }));
      y -= LINE_HEIGHT;
    }
    if (localLines.length) y -= 8;
    const headingY = y;
    push((page) => page.drawText("ASSINATURAS", { x: (PAGE.width - fonts.serifBold.widthOfTextAtSize("ASSINATURAS", BODY_SIZE)) / 2, y: headingY, size: BODY_SIZE, font: fonts.serifBold, color: INK }));
    y -= 8;
    const areaTop = y;
    push((page) => {
      // Dois blocos verticais em largura total: CONTRATADA e, abaixo, CONTRATANTE (sem testemunhas nem linhas manuscritas).
      drawSignatureCell(page, fonts, stackedCellAt(areaTop), contractorLabel, nameFromLines(parties?.contractor), "stacked");
      drawSignatureCell(page, fonts, stackedCellAt(areaTop - STACKED_CELL_HEIGHT), contracteeLabel, nameFromLines(parties?.contractee), "stacked");
    });
    return { pages, signature: { page: pages.length, top: areaTop }, signatureAlone };
  };

  // 1ª tentativa; se as assinaturas ficariam sozinhas numa página nova, levar junto o(s) último(s) parágrafo(s).
  let layout = plan(null);
  for (let k = 1; layout.signatureAlone && k <= 2 && paragraphs.length - k >= 0; k += 1) {
    const retry = plan(paragraphs.length - k);
    if (!retry.signatureAlone && retry.pages.length <= layout.pages.length) { layout = retry; break; }
  }

  const pages = layout.pages.map(() => pdf.addPage([PAGE.width, PAGE.height]));
  layout.pages.forEach((ops, index) => ops.forEach((op) => op(pages[index])));

  // Rodapé: tipo e número legível, contratante (da contratação) e código; versão do modelo fica só no sistema.
  const code = identity.verificationSeed ? documentVerificationCode(identity.verificationSeed) : null;
  const label = safe(identity.label ?? (reference ? `${title} nº ${reference}` : title));
  const client = safe(identity.clientName ?? nameFromLines(parties?.contractee));
  const clientLabel = titleCase(contracteeLabel);
  for (const [index, p] of pages.entries()) {
    await drawDocumentHeader(pdf, p);
    drawDocumentFooter(p, fonts.regular, { label, client, clientLabel, code, pageLabel: `Página ${index + 1} de ${pages.length}` });
    if (watermark) drawTextWatermark(p, fonts.bold, watermark);
  }

  if (layout.signature) {
    writeAnchor(pdf, {
      v: 1, code, label, client,
      contractor: { label: contractorLabel, name: nameFromLines(parties?.contractor), taxId: taxIdFromLines(parties?.contractor), representative: representativeFromLines(parties?.contractor) },
      contractee: { label: contracteeLabel, name: nameFromLines(parties?.contractee), taxId: taxIdFromLines(parties?.contractee), representative: representativeFromLines(parties?.contractee) },
      signature: { page: layout.signature.page, top: layout.signature.top, floor: SIGNATURE_FLOOR },
      pages: pages.length,
      layout: "stacked",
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
