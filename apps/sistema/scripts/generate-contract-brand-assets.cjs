/*
 * Gera src/lib/contracts/contractBrandAssets.generated.ts a partir das MARCAS OFICIAIS
 * (public/brand/logo-escrita.png = cabeçalho; public/brand/logo-ir.png = marca d'água).
 * Os PNGs ficam embutidos no módulo porque o gerador de PDF roda no servidor e não pode
 * depender de ler /public em tempo de execução. Reexecutar só quando a marca oficial mudar:
 *   node scripts/generate-contract-brand-assets.cjs
 */
const { writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const sharp = require("sharp");

async function main() {
  const root = resolve(__dirname, "..");
  // Cabeçalho: logotipo por extenso, reduzido (impressão nítida em ~150 pt de largura).
  const header = await sharp(resolve(root, "public/brand/logo-escrita.png"))
    .resize({ width: 640 })
    .png({ compressionLevel: 9, palette: true, quality: 90 })
    .toBuffer();
  // Marca d'água: símbolo "IR" em tom único azul-acinzentado (discreto, documental), ampliado.
  const mark = await sharp(resolve(root, "public/brand/logo-ir.png"))
    .resize({ width: 552, kernel: "lanczos3" })
    .greyscale()
    .tint({ r: 40, g: 70, b: 120 })
    .png({ compressionLevel: 9 })
    .toBuffer();
  const out = `// ARQUIVO GERADO por scripts/generate-contract-brand-assets.cjs — não editar à mão.
// Fonte: public/brand/logo-escrita.png e public/brand/logo-ir.png (marcas oficiais do Jornal Informativo Regional).
export const IR_HEADER_LOGO_PNG_BASE64 =
  "${header.toString("base64")}";
export const IR_WATERMARK_MARK_PNG_BASE64 =
  "${mark.toString("base64")}";
`;
  writeFileSync(resolve(root, "src/lib/contracts/contractBrandAssets.generated.ts"), out);
  console.log("header", header.length, "bytes; mark", mark.length, "bytes");
}

main().catch((error) => { console.error(error); process.exit(1); });
