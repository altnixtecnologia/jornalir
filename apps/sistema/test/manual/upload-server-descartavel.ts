/**
 * Teste MANUAL do caminho do servidor (uploadOptimizedImageToR2) contra um R2/S3 DESCARTÁVEL em memória (04/12/2026).
 * Nunca usa o R2 oficial: R2_ENDPOINT e R2_PUBLIC_BASE_URL apontam para 127.0.0.1.
 * Uso: NODE_OPTIONS=--conditions=react-server tsx test/manual/upload-server-descartavel.ts <pasta-com-arquivos>
 */
import http from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

async function main(): Promise<void> {
  const dir = process.argv[2];
  const store = new Map<string, { body: Buffer; type: string }>();
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const key = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname).replace(/^\/(teste-bucket\/)?/, "");
      if (req.method === "PUT") { store.set(key, { body: Buffer.concat(chunks), type: String(req.headers["content-type"] ?? "") }); res.writeHead(200, { ETag: '"x"' }); res.end(); return; }
      if (req.method === "DELETE") { store.delete(key); res.writeHead(204); res.end(); return; }
      const obj = store.get(key);
      if (!obj) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": obj.type, "Content-Length": obj.body.length }); res.end(obj.body);
    });
  });
  await new Promise<void>((r) => server.listen(54393, "127.0.0.1", () => r()));
  Object.assign(process.env, {
    R2_ENDPOINT: "http://127.0.0.1:54393", R2_ACCESS_KEY_ID: "local", R2_SECRET_ACCESS_KEY: "local", R2_BUCKET: "teste-bucket",
    R2_PUBLIC_BASE_URL: "http://127.0.0.1:54393/teste-bucket",
  });
  const { uploadOptimizedImageToR2 } = await import("../../src/providers/r2/mediaStorage.r2");

  const cases: Array<{ name: string; type: string; buf: Buffer }> = [];
  for (const f of readdirSync(join(dir, "saida-desktop"))) cases.push({ name: "navegador/" + f, type: "image/webp", buf: readFileSync(join(dir, "saida-desktop", f)) });
  for (const f of readdirSync(dir).filter((f) => /^TESTE-CONVERSAO-0[1-5].*\.(jpg|png)$/.test(f))) cases.push({ name: "original/" + f, type: f.endsWith(".png") ? "image/png" : "image/jpeg", buf: readFileSync(join(dir, f)) });
  cases.push({ name: "gif-1px.gif", type: "image/gif", buf: Buffer.from("R0lGODlhAQABAAAAACw=", "base64") });
  cases.push({ name: "disfarcado.jpg (texto)", type: "image/jpeg", buf: Buffer.from("isto não é uma imagem") });
  cases.push({ name: "foto.heic", type: "image/heic", buf: Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]) });

  for (const c of cases) {
    try {
      const r = await uploadOptimizedImageToR2(new File([new Uint8Array(c.buf)], c.name.split("/").pop()!, { type: c.type }));
      const stored = store.get(r.storagePath)!;
      const meta = await sharp(stored.body).metadata().catch(() => ({ width: undefined, height: undefined }));
      const same = Buffer.compare(stored.body, c.buf) === 0;
      console.log(`OK   ${c.name}: ${r.mimeType} ${meta.width}x${meta.height} ${Math.round(stored.body.length / 1024)} KB${same ? " (bytes idênticos: sem recompressão)" : ""}`);
    } catch (error) {
      console.log(`RECUSADO ${c.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.log(`objetos no R2 descartável: ${store.size} (em memória, descartados ao sair)`);
  server.close(); process.exit(0);
}

void main();
