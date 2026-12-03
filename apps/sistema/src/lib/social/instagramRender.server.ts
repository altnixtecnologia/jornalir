import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { DeleteObjectsCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { INSTAGRAM_SIZE, type InstagramSlide } from "./instagramSlides";

/**
 * Quadros do Instagram gerados SOB DEMANDA (só ao compartilhar), a partir das fotos originais — que nunca são alteradas.
 * 1080 × 1350 (4:5), JPEG sRGB. Sem cortes: cada foto é encaixada inteira (fit "contain") sobre fundo branco liso; na
 * colagem dupla, uma acima da outra (1080 × 675 cada). Sem textos, logotipos, filtros ou "melhorias".
 * Arquivos derivados: prefixo temporário social-temp/instagram/<pedido>/ no bucket público já usado pelas mídias (a Meta
 * precisa baixá-los). Nome = hash das fotos do quadro: nova tentativa do mesmo pedido reaproveita o que já foi gerado.
 * Apagados depois da publicação concluída.
 */
const BACKGROUND = { r: 255, g: 255, b: 255, alpha: 1 };
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const JPEG_QUALITY = 88;

export async function fetchSourceImage(url: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  if (!/^https:\/\//i.test(url)) throw new Error("Endereço de imagem inválido.");
  const response = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Imagem indisponível (HTTP ${response.status}).`);
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_SOURCE_BYTES) throw new Error("Imagem original grande demais.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_SOURCE_BYTES) throw new Error("Imagem original grande demais.");
  return buffer;
}

async function fitInside(source: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(source, { failOn: "error" }).rotate() // respeita a orientação EXIF
    .resize(width, height, { fit: "contain", background: BACKGROUND })
    .flatten({ background: BACKGROUND })
    .toColourspace("srgb")
    .png() // intermediário sem perdas
    .toBuffer();
}

/** Gera o quadro (sempre 1080 × 1350 JPEG). */
export async function renderInstagramSlide(slide: InstagramSlide, sources: Buffer[]): Promise<Buffer> {
  const { width, height } = INSTAGRAM_SIZE;
  if (slide.kind === "single") {
    const fitted = await fitInside(sources[0], width, height);
    return sharp(fitted).jpeg({ quality: JPEG_QUALITY, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();
  }
  const half = Math.floor(height / 2); // 675
  const [top, bottom] = await Promise.all([fitInside(sources[0], width, half), fitInside(sources[1], width, height - half)]);
  return sharp({ create: { width, height, channels: 3, background: BACKGROUND } })
    .composite([{ input: top, top: 0, left: 0 }, { input: bottom, top: half, left: 0 }])
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

export function slideKey(publicationId: string, slide: InstagramSlide): string {
  const hash = createHash("sha256").update(INSTAGRAM_SIZE.width + "x" + INSTAGRAM_SIZE.height + ":" + slide.kind + ":" + slide.photos.map((p) => p.mediaId + "@" + p.url).join("|")).digest("hex").slice(0, 24);
  return `social-temp/instagram/${publicationId}/${hash}.jpg`;
}

export interface InstagramTempStorage {
  exists(key: string): Promise<boolean>;
  put(key: string, body: Buffer): Promise<void>;
  publicUrl(key: string): string;
  removePublication(publicationId: string): Promise<void>;
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`);
  return value;
}

/** Mesmo bucket/credenciais das mídias (R2_*); somente o prefixo temporário social-temp/instagram/. */
export function createR2InstagramTempStorage(): InstagramTempStorage {
  const client = new S3Client({
    region: "auto", endpoint: env("R2_ENDPOINT"),
    credentials: { accessKeyId: env("R2_ACCESS_KEY_ID"), secretAccessKey: env("R2_SECRET_ACCESS_KEY") },
  });
  const bucket = env("R2_BUCKET");
  const base = env("R2_PUBLIC_BASE_URL").replace(/\/+$/, "");
  return {
    async exists(key) {
      try { await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); return true; } catch { return false; }
    },
    async put(key, body) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "image/jpeg", CacheControl: "public, max-age=3600" }));
    },
    publicUrl(key) { return `${base}/${key}`; },
    async removePublication(publicationId) {
      if (!/^[0-9a-f-]{36}$/i.test(publicationId)) return;
      const prefix = `social-temp/instagram/${publicationId}/`;
      const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 100 }));
      const keys = (listed.Contents ?? []).map((item) => item.Key).filter((key): key is string => Boolean(key && key.startsWith(prefix)));
      if (keys.length) await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }));
    },
  };
}
