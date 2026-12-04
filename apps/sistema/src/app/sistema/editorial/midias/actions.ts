"use server";

import { revalidatePath } from "next/cache";
import type { MediaAsset } from "@ir/types";
import { getMediaAssetService } from "../../../../composition/editorial";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { registerUploadedMediaAsset, searchMediaAssetsSupabase } from "../../../../providers/supabase/mediaAssetRepository.supabase";
import { InvalidImageUploadError, deleteObjectFromR2, uploadOptimizedImageToR2 } from "../../../../providers/r2/mediaStorage.r2";
import { notifyPortalAfterResponse } from "../../../../lib/portal/portalRevalidation.server";

const LIST_PATH = "/sistema/editorial/midias";

type ActionResult = { error: string } | { ok: true; asset: MediaAsset };
type UploadResult = { error: string } | { ok: true; assets: MediaAsset[]; warnings: string[] };

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Não foi possível salvar a mídia.";
}

export interface MediaAssetPayload {
  name: string;
  url: string;
  altText?: string;
  caption?: string;
  credit?: string;
  capturedAt?: string;
}

function validate(payload: MediaAssetPayload): string | null {
  if (!payload.name.trim()) return "Informe um nome para a mídia.";
  if (!payload.url.trim()) return "Informe a URL da imagem (sem storage real nesta fase).";
  return null;
}

export async function registerMedia(payload: MediaAssetPayload): Promise<ActionResult> {
  const validationError = validate(payload);
  if (validationError) return { error: validationError };
  try {
    const asset = await getMediaAssetService(createSupabaseServerClient()).register(payload);
    revalidatePath(LIST_PATH);
    return { ok: true, asset };
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function updateMedia(id: string, payload: MediaAssetPayload): Promise<ActionResult> {
  const validationError = validate(payload);
  if (validationError) return { error: validationError };
  try {
    const asset = await getMediaAssetService(createSupabaseServerClient()).update(id, payload);
    revalidatePath(LIST_PATH);
    notifyPortalAfterResponse("media");
    return { ok: true, asset };
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}


export async function searchMediaLibrary(query: string): Promise<{ error: string } | { ok: true; assets: MediaAsset[] }> {
  try {
    const assets = await searchMediaAssetsSupabase(createSupabaseServerClient(), query, 60);
    return { ok: true, assets };
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

/**
 * Upload real (Storage) + cadastro automático na biblioteca — usado pelo
 * botão "Enviar fotos" tanto na tela de Mídias quanto no editor de
 * matéria. Cada arquivo é validado (tipo/tamanho) e enviado individualmente;
 * uma falha num arquivo não derruba os demais — o resultado sempre reflete
 * exatamente o que foi (ou não) cadastrado.
 */
export async function uploadMediaAssets(formData: FormData): Promise<UploadResult> {
  const files = formData.getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length === 0) return { error: "Selecione ao menos um arquivo." };

  const client = createSupabaseServerClient();
  const assets: MediaAsset[] = [];
  const errors: string[] = [];

  for (const file of files) {
    let uploaded: Awaited<ReturnType<typeof uploadOptimizedImageToR2>> | null = null;
    try {
      uploaded = await uploadOptimizedImageToR2(file);
      const asset = await registerUploadedMediaAsset(client, {
        title: file.name.replace(/\.[^.]+$/, "") || "Foto",
        storagePath: uploaded.storagePath,
        publicUrl: uploaded.publicUrl,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        width: uploaded.width,
        height: uploaded.height,
      });
      assets.push(asset);
    } catch (error) {
      // Se o objeto já foi criado no R2 mas o cadastro no banco falhou, remove pra não deixar órfão.
      if (uploaded) await deleteObjectFromR2(uploaded.storagePath).catch(() => {});
      const message = error instanceof InvalidImageUploadError ? error.message : toErrorMessage(error);
      errors.push(`${file.name}: ${message}`);
    }
  }

  if (assets.length === 0) {
    return { error: errors.join(" ") || "Não foi possível enviar as fotos." };
  }
  revalidatePath(LIST_PATH);
  return { ok: true, assets, warnings: errors };
}
