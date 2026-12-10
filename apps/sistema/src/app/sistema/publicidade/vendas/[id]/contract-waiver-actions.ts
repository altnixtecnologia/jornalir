"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { checkModuleAction } from "../../../../../lib/permissions/checkModuleAction";
import { getAuditContext } from "../../../../../lib/auth/getAuditContext";
import { recordAuditEventSupabase } from "../../../../../providers/supabase/auditEvents.supabase";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { error: string } | { ok: true; packageId: string };

function requireId(value: string): string {
  if (!uuid.test(value)) throw new Error("Identificador inválido.");
  return value;
}
function toError(error: unknown): string {
  return error instanceof Error ? error.message : "Não foi possível concluir a operação.";
}

/**
 * Dispensa a FORMALIZAÇÃO (documento) da contratação. Não cancela a venda, os serviços nem o financeiro.
 * Exige permissão de revisão, confirmação expressa e justificativa; o banco registra responsável, data/hora e motivo
 * e recusa contratação com documento emitido ou aprovação jurídica ativa. Nenhum documento é gerado ou enviado.
 */
export async function waiveCommercialContractAction(
  packageId: string, saleId: string, reason: string, confirmed: boolean,
): Promise<Result> {
  const denied = await checkModuleAction("publicidade", "contratos_revisar");
  if (denied) return { error: denied };
  if (confirmed !== true) return { error: "Confirme expressamente a dispensa do contrato." };
  const clean = reason.trim();
  if (clean.length < 20 || clean.length > 1000) return { error: "Informe a justificativa da dispensa (20 a 1000 caracteres)." };
  try {
    const supabase = createSupabaseServerClient();
    const actor = await getAuditContext(supabase);
    const sale = requireId(saleId), pkg = requireId(packageId);
    const { error } = await supabase.rpc("commercial_waive_contract", { p_package: pkg, p_reason: clean, p_confirm: true });
    if (error) throw new Error(error.message);
    try {
      await recordAuditEventSupabase(supabase, {
        userId: actor.actorId, entityType: "commercial_contract_package", entityId: pkg,
        action: "waive_contract_formalization", metadata: { saleId: sale, reason: clean },
      });
    } catch (auditError) { console.error("Auditoria complementar indisponível:", toError(auditError)); }
    revalidatePath("/sistema/publicidade/vendas/" + sale);
    return { ok: true, packageId: pkg };
  } catch (error) { return { error: toError(error) }; }
}

/** Volta ao fluxo formal (contrato com documento). Também exige permissão, confirmação e justificativa. */
export async function restoreCommercialContractFormalizationAction(
  packageId: string, saleId: string, reason: string, confirmed: boolean,
): Promise<Result> {
  const denied = await checkModuleAction("publicidade", "contratos_revisar");
  if (denied) return { error: denied };
  if (confirmed !== true) return { error: "Confirme expressamente a restauração do fluxo formal." };
  const clean = reason.trim();
  if (clean.length < 20 || clean.length > 1000) return { error: "Informe a justificativa (20 a 1000 caracteres)." };
  try {
    const supabase = createSupabaseServerClient();
    const actor = await getAuditContext(supabase);
    const sale = requireId(saleId), pkg = requireId(packageId);
    const { error } = await supabase.rpc("commercial_restore_contract_formalization", { p_package: pkg, p_reason: clean, p_confirm: true });
    if (error) throw new Error(error.message);
    try {
      await recordAuditEventSupabase(supabase, {
        userId: actor.actorId, entityType: "commercial_contract_package", entityId: pkg,
        action: "restore_contract_formalization", metadata: { saleId: sale, reason: clean },
      });
    } catch (auditError) { console.error("Auditoria complementar indisponível:", toError(auditError)); }
    revalidatePath("/sistema/publicidade/vendas/" + sale);
    return { ok: true, packageId: pkg };
  } catch (error) { return { error: toError(error) }; }
}

/**
 * "Contrato já existente (antigo)": reconhece contrato assinado anteriormente. Não emite documento nem pede nova
 * assinatura; observações internas opcionais. Venda, serviços e obrigações financeiras continuam iguais (não é
 * comodato, cortesia, permuta nem isenção). Anexar o documento antigo é opcional, pelo registro de contratos externos.
 */
export async function markLegacyContractAction(
  packageId: string, saleId: string, notes: string, confirmed: boolean,
): Promise<Result> {
  const denied = await checkModuleAction("publicidade", "contratos_revisar");
  if (denied) return { error: denied };
  if (confirmed !== true) return { error: "Confirme que o cliente já possui contrato assinado anteriormente." };
  const clean = notes.trim();
  if (clean.length > 1000) return { error: "Observações internas: até 1000 caracteres." };
  try {
    const supabase = createSupabaseServerClient();
    const actor = await getAuditContext(supabase);
    const sale = requireId(saleId), pkg = requireId(packageId);
    const { error } = await supabase.rpc("commercial_mark_legacy_contract", { p_package: pkg, p_notes: clean || null, p_confirm: true });
    if (error) throw new Error(error.code === "42883" ? "Opção ainda não disponível neste ambiente (migration pendente)." : error.message);
    try {
      await recordAuditEventSupabase(supabase, {
        userId: actor.actorId, entityType: "commercial_contract_package", entityId: pkg,
        action: "mark_legacy_contract", metadata: { saleId: sale, hasNotes: Boolean(clean) },
      });
    } catch (auditError) { console.error("Auditoria complementar indisponível:", toError(auditError)); }
    revalidatePath("/sistema/publicidade/vendas/" + sale);
    return { ok: true, packageId: pkg };
  } catch (error) { return { error: toError(error) }; }
}
