"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireAdminOrOwner } from "../../../../lib/auth/requireAdminOrOwner";
import { validateContractTerms } from "../../../../lib/contracts/commercialContractTerms";

type Result = { error: string; fieldErrors?: Record<string, string> } | { ok: true };

/**
 * Altera os PADRÕES contratuais (só administrador/proprietário; o banco repete por RLS e audita a mudança).
 * Valem apenas para contratações futuras: contratos existentes usam o snapshot das condições acordadas.
 */
export async function saveDefaultContractTermsAction(input: unknown): Promise<Result> {
  const client = createSupabaseServerClient();
  const guard = await requireAdminOrOwner(client);
  if (!guard.ok) return { error: guard.error };
  const checked = validateContractTerms(input);
  if (!checked.ok) return { error: "Revise os campos destacados.", fieldErrors: checked.errors };
  const v = checked.value;
  const { data, error } = await client.from("commercial_contract_default_terms").update({
    late_fee_percent: v.lateFeePercent, monthly_interest_percent: v.monthlyInterestPercent,
    suspension_grace_days: v.suspensionGraceDays, cancellation_notice_days: v.cancellationNoticeDays,
    material_lead_hours: v.materialLeadHours, jurisdiction: v.jurisdiction, auto_renewal: v.autoRenewal,
    unavailability_compensation: v.unavailabilityCompensation, partial_cancellation_rule: v.partialCancellationRule,
  }).eq("singleton", true).select("singleton");
  if (error || !data?.length) return { error: "Não foi possível salvar os padrões contratuais." };
  revalidatePath("/sistema/configuracoes/condicoes-contratuais");
  return { ok: true };
}
