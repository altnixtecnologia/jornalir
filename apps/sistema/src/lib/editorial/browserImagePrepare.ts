/**
 * Preparo das fotos NO NAVEGADOR antes do envio (04/12/2026).
 *
 * Antes: o navegador gerava JPEG (recorte) ou mandava o original, e o servidor (Vercel + sharp) convertia de novo para
 * WebP, sem limite de resolução. Agora o navegador redimensiona (lado maior até BROWSER_IMAGE_MAX_SIDE) e gera WebP; o
 * servidor recebe WebP e só valida (assinatura binária, tamanho, tipo) — não recomprime WebP.
 *
 * - Orientação: createImageBitmap com imageOrientation "from-image" aplica o EXIF; o WebP sai sem EXIF, já na posição.
 * - Transparência: WebP no canvas preserva o canal alfa (PNG transparente continua transparente).
 * - Memória: uma foto por vez (o envio já é sequencial), bitmap fechado e canvas zerado logo após o uso; fotos acima de
 *   BROWSER_MAX_DECODE_PIXELS não são decodificadas aqui.
 * - Plano B seguro: GIF (animação), formato desconhecido, navegador sem WebP no canvas (Safari antigo), falha de
 *   decodificação ou resultado sem ganho ⇒ envia o ORIGINAL e o servidor faz exatamente o que fazia antes.
 * - Não reprocessa nada que já está no acervo: só age sobre arquivos escolhidos agora.
 */

export const BROWSER_IMAGE_MAX_SIDE = 2560;
/** Equivalente à qualidade 78 usada pelo servidor para fotos (libwebp do navegador, escala 0–1). */
export const BROWSER_WEBP_QUALITY = 0.8;
/**
 * PNG costuma ser gráfico, logotipo ou imagem com transparência: o servidor usava qualidade 90–92 nesses casos
 * (chooseProfile). Mesma faixa aqui para não perder nitidez de traços e textos (medido em 04/12/2026).
 */
export const BROWSER_WEBP_QUALITY_GRAPHIC = 0.92;
/** Recortes saem uma única vez do canvas: qualidade um pouco maior para não somar perdas. */
export const BROWSER_CROP_WEBP_QUALITY = 0.86;
/** ~60 MP: acima disso a decodificação no celular pode esgotar memória; vai o original. */
export const BROWSER_MAX_DECODE_PIXELS = 60_000_000;
/** Mesma regra do servidor (MIN_SAVING_PCT = 5): sem redução e sem ganho de 5%, mantém o original. */
export const BROWSER_MIN_SAVING_RATIO = 0.95;

const CONVERTIBLE = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

export interface TargetSize { width: number; height: number; scaled: boolean }

/** Dimensões finais preservando a proporção; nunca amplia. */
export function targetSize(width: number, height: number, maxSide = BROWSER_IMAGE_MAX_SIDE): TargetSize {
  const longest = Math.max(width, height);
  if (!(longest > maxSide)) return { width, height, scaled: false };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scaled: true };
}

/** Só estes tipos são convertidos; GIF (pode ser animado) e desconhecidos seguem como estão. */
export function isBrowserConvertible(type: string): boolean {
  return CONVERTIBLE.has(type);
}

/** Decide se o WebP gerado substitui o original. */
export function keepConverted(originalBytes: number, convertedBytes: number, scaled: boolean, convertedType: string): boolean {
  if (convertedType !== "image/webp" || convertedBytes <= 0) return false;
  if (scaled) return true;
  return convertedBytes <= originalBytes * BROWSER_MIN_SAVING_RATIO;
}

export function webpFileName(name: string, suffix = ""): string {
  const base = name.replace(/\.[^.]+$/, "") || "foto";
  return base + suffix + ".webp";
}

/** Qualidade do WebP conforme a origem: fotos 0,80 (≈ q78 do servidor); PNG 0,92 (≈ perfil de gráficos do servidor). */
export function webpQualityFor(type: string): number {
  return type === "image/png" ? BROWSER_WEBP_QUALITY_GRAPHIC : BROWSER_WEBP_QUALITY;
}

export interface PreparedImage { file: File; converted: boolean; reason: string }

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Gera o blob no formato pedido. O navegador pode ignorar o tipo (ex.: devolve PNG): quem chama confere blob.type. */
export async function canvasToBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob | null> {
  if ("convertToBlob" in canvas) {
    try { return await canvas.convertToBlob({ type, quality }); } catch { return null; }
  }
  return await new Promise<Blob | null>((resolve) => (canvas as HTMLCanvasElement).toBlob(resolve, type, quality));
}

function release(canvas: AnyCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Converte uma foto escolhida pelo usuário. Nunca lança erro: em qualquer falha devolve o original (o servidor continua
 * validando e, se preciso, convertendo como antes).
 */
export async function prepareImageForUpload(file: File): Promise<PreparedImage> {
  if (!isBrowserConvertible(file.type)) return { file, converted: false, reason: "tipo-mantido" };
  if (typeof createImageBitmap !== "function") return { file, converted: false, reason: "sem-createImageBitmap" };
  let bitmap: ImageBitmap | null = null;
  let canvas: AnyCanvas | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    if (bitmap.width * bitmap.height > BROWSER_MAX_DECODE_PIXELS) return { file, converted: false, reason: "grande-demais" };
    const size = targetSize(bitmap.width, bitmap.height);
    if (file.type === "image/webp" && !size.scaled) return { file, converted: false, reason: "webp-no-limite" };
    canvas = makeCanvas(size.width, size.height);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return { file, converted: false, reason: "sem-canvas" };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    bitmap = null;
    const blob = await canvasToBlob(canvas, "image/webp", webpQualityFor(file.type));
    if (!blob || !keepConverted(file.size, blob.size, size.scaled, blob.type)) {
      return { file, converted: false, reason: blob?.type === "image/webp" ? "sem-ganho" : "sem-webp" };
    }
    return { file: new File([blob], webpFileName(file.name), { type: "image/webp" }), converted: true, reason: size.scaled ? "reduzida" : "convertida" };
  } catch {
    return { file, converted: false, reason: "falha-decodificacao" };
  } finally {
    bitmap?.close();
    if (canvas) release(canvas);
  }
}

/**
 * Saída única dos editores de recorte: WebP; se o navegador não gerar WebP, PNG quando a origem pode ter transparência
 * e JPEG 0,9 nos demais casos (comportamento anterior — o servidor converte).
 */
export async function canvasToUploadFile(canvas: HTMLCanvasElement, name: string, suffix: string, sourceType: string): Promise<File> {
  const webp = await canvasToBlob(canvas, "image/webp", BROWSER_CROP_WEBP_QUALITY);
  const base = name.replace(/\.[^.]+$/, "") || "foto";
  if (webp && webp.type === "image/webp") return new File([webp], base + suffix + ".webp", { type: "image/webp" });
  const alpha = sourceType === "image/png" || sourceType === "image/webp" || sourceType === "image/avif" || sourceType === "image/gif";
  const type = alpha ? "image/png" : "image/jpeg";
  const blob = await canvasToBlob(canvas, type, alpha ? undefined : 0.9);
  if (!blob) throw new Error("Não foi possível gerar a imagem.");
  return new File([blob], base + suffix + (alpha ? ".png" : ".jpg"), { type: blob.type || type });
}
