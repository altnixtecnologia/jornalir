"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { checkModuleAction } from "../../../../../lib/permissions/checkModuleAction";
import { validateExternalContractFile, validateExternalContractInput } from "../../../../../lib/contracts/externalContractInput";

const BUCKET = "contract-documents";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { ok: true; id: string } | { error: string };

/**
 * Registra no Jornal IR um contrato comercial assinado/elaborado FORA do sistema (assinador próprio, Gov.br,
 * cartório ou documento externo). O PDF original vai para o bucket privado existente e o registro é imutável
 * (correção = novo registro que substitui o anterior). Não altera a formalização, não cria cobrança nem serviço.
 */
export async function registerExternalCommercialContractAction(saleId: string, formData: FormData): Promise<Result> {
  if (!uuid.test(saleId)) return { error: "Venda inválida." };
  const denied = await checkModuleAction("publicidade", "contratos_preparar");
  if (denied) return { error: denied };
  const replaces = String(formData.get("replaces") ?? "").trim();
  if (replaces && !uuid.test(replaces)) return { error: "Registro a substituir inválido." };

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const raw: Record<string, string> = {};
  for (const key of ["method", "signedOn", "validFrom", "validUntil", "parties", "notes", "originSystem", "originReference"]) {
    raw[key] = String(formData.get(key) ?? "");
  }
  const parsed = validateExternalContractInput(raw, today);
  if (!parsed.ok) return { error: parsed.error };

  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Selecione o PDF do contrato." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileError = validateExternalContractFile(bytes);
  if (fileError) return { error: fileError };

  const supabase = createSupabaseServerClient();
  const { data: sale, error: saleError } = await supabase.from("commercial_sales").select("id,client_id").eq("id", saleId).maybeSingle();
  if (saleError || !sale) return { error: "Venda não encontrada." };

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const path = "external/" + sale.client_id + "/" + randomUUID() + ".pdf";
  const admin = createSupabaseAdminClient();
  const upload = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upload.error) return { error: "Não foi possível armazenar o PDF." };

  const { data, error } = await supabase.rpc("register_external_contract", {
    p_scope: "commercial", p_client: sale.client_id, p_sale: saleId, p_institutional: null,
    p_method: parsed.value.method, p_signed_on: parsed.value.signedOn,
    p_valid_from: parsed.value.validFrom, p_valid_until: parsed.value.validUntil,
    p_parties: parsed.value.parties, p_path: path, p_sha256: sha256, p_size: bytes.length,
    p_filename: file.name.slice(0, 200) || null, p_origin_system: parsed.value.originSystem,
    p_origin_reference: parsed.value.originReference, p_notes: parsed.value.notes, p_replaces: replaces || null,
  });
  if (error || typeof data !== "string") {
    // Objeto recém-enviado e ainda sem referência: remover não afeta nenhum registro nem outro dispositivo.
    await admin.storage.from(BUCKET).remove([path]);
    return { error: error?.message ?? "Não foi possível registrar o contrato externo." };
  }
  revalidatePath("/sistema/publicidade/vendas/" + saleId);
  return { ok: true, id: data };
}
