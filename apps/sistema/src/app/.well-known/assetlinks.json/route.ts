import { NextResponse } from "next/server";
import { buildAssetLinks } from "../../../lib/deepLinks/irControleLinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Digital Asset Links do IR Controle (Android App Links). Público por definição, sem dados sensíveis.
 * A impressão do certificado vem de IR_CONTROLE_ANDROID_CERT_SHA256; enquanto não configurada responde 404,
 * e o Android simplesmente abre o link no navegador (fallback).
 */
export function GET(): NextResponse {
  const document = buildAssetLinks(process.env.IR_CONTROLE_ANDROID_CERT_SHA256);
  if (!document) return NextResponse.json({ error: "Não configurado." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(document, { headers: { "Cache-Control": "public, max-age=3600" } });
}
