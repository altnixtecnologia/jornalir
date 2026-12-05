import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BROWSER_IMAGE_MAX_SIDE, isBrowserConvertible, keepConverted, prepareImageForUpload, targetSize, webpFileName, webpQualityFor,
} from "../src/lib/editorial/browserImagePrepare";

/** Conversão das fotos no navegador (04/12/2026): lógica pura, plano B e ligação nos pontos de envio. */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("tamanho final: limita o lado maior a 2560, preserva proporção e nunca amplia", () => {
  assert.deepEqual(targetSize(4000, 3000), { width: 2560, height: 1920, scaled: true });
  assert.deepEqual(targetSize(3000, 4000), { width: 1920, height: 2560, scaled: true });
  assert.deepEqual(targetSize(9000, 1000), { width: 2560, height: 284, scaled: true });
  assert.deepEqual(targetSize(2560, 1440), { width: 2560, height: 1440, scaled: false });
  assert.deepEqual(targetSize(800, 600), { width: 800, height: 600, scaled: false });
  assert.equal(BROWSER_IMAGE_MAX_SIDE, 2560);
});

test("qualidade: fotos 0,80 e PNG (gráficos/transparência) 0,92, como os perfis do servidor", () => {
  assert.equal(webpQualityFor("image/jpeg"), 0.8);
  assert.equal(webpQualityFor("image/png"), 0.92);
  assert.equal(webpQualityFor("image/avif"), 0.8);
});

test("tipos: GIF (animação) e desconhecidos não são convertidos", () => {
  for (const t of ["image/jpeg", "image/png", "image/webp", "image/avif"]) assert.ok(isBrowserConvertible(t), t);
  for (const t of ["image/gif", "image/heic", "application/pdf", ""]) assert.ok(!isBrowserConvertible(t), t);
});

test("aceita o WebP só quando reduziu ou economizou 5%; navegador sem WebP mantém o original", () => {
  assert.equal(keepConverted(1000, 2000, true, "image/webp"), true, "redução de resolução sempre vale");
  assert.equal(keepConverted(1000, 950, false, "image/webp"), true);
  assert.equal(keepConverted(1000, 960, false, "image/webp"), false);
  assert.equal(keepConverted(1000, 100, true, "image/png"), false, "Safari antigo devolve PNG: plano B");
  assert.equal(keepConverted(1000, 0, true, "image/webp"), false);
  assert.equal(webpFileName("Foto Final.JPEG"), "Foto Final.webp");
  assert.equal(webpFileName(".jpg", "-recortada"), "foto-recortada.webp");
});

test("plano B: sem APIs do navegador (ou GIF) devolve o próprio arquivo, sem lançar erro", async () => {
  const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff])], "a.jpg", { type: "image/jpeg" });
  const gif = new File([new Uint8Array([0x47, 0x49, 0x46])], "a.gif", { type: "image/gif" });
  const a = await prepareImageForUpload(jpeg);
  assert.equal(a.file, jpeg); assert.equal(a.converted, false);
  const b = await prepareImageForUpload(gif);
  assert.equal(b.file, gif); assert.equal(b.reason, "tipo-mantido");
});

test("orientação e memória: EXIF aplicado, bitmap fechado e canvas liberado", () => {
  const src = read("../src/lib/editorial/browserImagePrepare.ts");
  assert.match(src, /createImageBitmap\(file, \{ imageOrientation: "from-image" \}\)/);
  assert.match(src, /bitmap\?\.close\(\)/);
  assert.match(src, /canvas\.width = 0;/);
  assert.match(src, /BROWSER_MAX_DECODE_PIXELS/);
});

test("todos os envios de fotos do editor passam pelo preparo; recortes saem em WebP com limite", () => {
  const picker = read("../src/features/editorial/ArticleMediaPicker.tsx");
  assert.equal((picker.match(/prepareImageForUpload\(/g) ?? []).length, 3, "envio, substituição e recorte salvo");
  const modal = read("../src/features/editorial/ArticleImageEditorModal.tsx");
  assert.match(modal, /prepareImageForUpload\(new File\(\[blob\]/);
  for (const file of ["PreUploadImageCrop.tsx", "DesktopArticleImageCrop.tsx"]) {
    const crop = read("../src/features/editorial/" + file);
    assert.match(crop, /canvasToUploadFile\(canvas,file\.name,"-recortada",file\.type\)/, file);
    assert.match(crop, /BROWSER_IMAGE_MAX_SIDE\/Math\.max/, file);
    assert.doesNotMatch(crop, /"image\/jpeg",\s*\.?0?\.9/, file + " não gera mais JPEG direto");
  }
});

test("servidor mantém as validações e não recomprime WebP", () => {
  const server = read("../src/providers/r2/mediaStorage.r2.ts");
  assert.match(server, /detectActualFormat\(orig\)/);
  assert.match(server, /file\.size > MAX_UPLOAD_BYTES/);
  assert.match(server, /realFormat === "image\/gif" \|\| realFormat === "image\/webp"/);
  // Plano B: orientação EXIF aplicada também na conversão do servidor.
  assert.match(server, /\.autoOrient\(\)\s*\.webp\(/);
  assert.match(server, /webpMeta\.width === oriented\.width && webpMeta\.height === oriented\.height/);
});
