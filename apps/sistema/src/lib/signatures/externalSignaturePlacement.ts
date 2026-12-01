import "server-only";
import { PDFDocument } from "pdf-lib";
import type { createSupabaseAdminClient } from "../supabase/admin";
import type { PlacedField } from "./signaturePlacement";
import { readAnchor, readPlan, stampedSlots } from "../contracts/contractDocumentStyle";

/**
 * Posição visual de cada signatário EXTERNO.
 *
 * Correção definitiva (03/12/2026): a vaga vem da FUNÇÃO definida no convite antes do início das assinaturas
 * (contratante-N, testemunha-N, na ordem de cadastro dentro da mesma função) — nunca da ordem em que as pessoas
 * assinam. Uma testemunha nunca ocupa o bloco do CONTRATANTE; um segundo contratante não ocupa o do primeiro.
 * Vaga já assinada ou não prevista na preparação => folha complementar com evidências próprias.
 *
 * Documentos antigos (sem âncora do padrão documental) mantêm a regra anterior, restrita à função CONTRATANTE.
 */
export interface ExternalSignatureAppearance {
  fields: PlacedField[];
  hasPlaceholders: boolean;
}

export type ExternalRole = "contratante" | "testemunha";

/** Chave da vaga a partir da função e da posição do participante entre os da MESMA função (1, 2…). */
export function slotKeyFor(role: string | null | undefined, positionInRole: number): string | null {
  if (role !== "contratante" && role !== "testemunha") return null;
  if (!Number.isInteger(positionInRole) || positionInRole < 1 || positionInRole > 10) return null;
  return `${role}-${positionInRole}`;
}

function validFields(value: unknown, slotKey: string): PlacedField[] {
  if (!Array.isArray(value)) throw new Error("Posicionamento da assinatura indisponível.");
  const fields = value.filter((item): item is PlacedField => Boolean(item) && typeof item === "object" && (item as PlacedField).signerKey === slotKey);
  if (fields.length > 400 || fields.some((field) =>
    !["signature", "initials", "datetime"].includes(field.kind) ||
    !Number.isInteger(field.page) || field.page < 1 ||
    [field.x, field.y, field.width, field.height].some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1) ||
    field.x + field.width > 1 || field.y + field.height > 1
  )) throw new Error("Posicionamento da assinatura inválido.");
  return fields;
}

/** Regra anterior (documentos sem âncora): só a 1ª assinatura externa, e somente da função CONTRATANTE. */
export function clientFieldsForBase(
  round: { final_sha256: string; layout_mode: string; layout_fields: unknown },
  baseSha256: string,
): ExternalSignatureAppearance | null {
  if (!/^[0-9a-f]{64}$/.test(baseSha256) || !/^[0-9a-f]{64}$/.test(round.final_sha256)) {
    throw new Error("Hash do documento de assinatura inválido.");
  }
  if (baseSha256 !== round.final_sha256) return null;
  const fields = validFields(round.layout_fields, "contratante-1");
  if (fields.filter((field) => field.kind === "signature").length !== 1) {
    throw new Error("O documento preparado não possui campo único para a assinatura do cliente.");
  }
  return { fields, hasPlaceholders: round.layout_mode === "automatic" };
}

/**
 * Documento no padrão documental: campos da vaga da FUNÇÃO do convite, se prevista no plano gravado no PDF e ainda
 * não assinada. Caso contrário null (folha complementar).
 */
export async function appearanceForSlot(
  round: { layout_mode: string; layout_fields: unknown },
  baseBytes: Uint8Array,
  slotKey: string | null,
): Promise<ExternalSignatureAppearance | null> {
  if (!slotKey) return null;
  const pdf = await PDFDocument.load(baseBytes, { updateMetadata: false });
  const plan = readPlan(pdf);
  if (!readAnchor(pdf) || !plan?.slots.some((slot) => slot.key === slotKey)) return null;
  if (stampedSlots(pdf).includes(slotKey)) return null;
  const fields = validFields(round.layout_fields, slotKey);
  if (fields.filter((field) => field.kind === "signature").length !== 1) return null;
  return { fields, hasPlaceholders: round.layout_mode === "automatic" };
}

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

/** Busca a rodada concluída da empresa (sem expor layouts ao navegador) e resolve a vaga do participante. */
export async function loadExternalAppearance(
  admin: AdminClient,
  input: { modality: "commercial" | "institutional"; documentId: string; baseSha256: string; baseBytes?: Uint8Array; slotKey?: string | null },
): Promise<ExternalSignatureAppearance | null> {
  const column = input.modality === "commercial" ? "commercial_document_id" : "final_document_id";
  const { data, error } = await admin.from("contract_company_signature_rounds")
    .select("final_sha256,layout_mode,layout_fields")
    .eq(column, input.documentId).eq("status", "completed").maybeSingle();
  if (error || !data) throw new Error("Assinatura da empresa não localizada para este documento.");
  const round = data as { final_sha256: string; layout_mode: string; layout_fields: unknown };
  if (input.baseBytes && readAnchor(await PDFDocument.load(input.baseBytes, { updateMetadata: false }))) {
    return appearanceForSlot(round, input.baseBytes, input.slotKey ?? null);
  }
  // Documento anterior ao padrão documental: só a função CONTRATANTE (nunca testemunha) usa a caixa reservada.
  if (input.slotKey && input.slotKey !== "contratante-1") return null;
  return clientFieldsForBase(round, input.baseSha256);
}
