"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { checkModuleAction } from "../../../../../lib/permissions/checkModuleAction";
import { validateContractTerms, termsRelevance } from "../../../../../lib/contracts/commercialContractTerms";

type Result = { error: string; fieldErrors?: Record<string, string> } | { ok: true };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Grava as condições ACORDADAS da contratação (snapshot independente dos padrões administrativos).
 * `confirm=true` é o "Finalizar" da etapa de revisão. Só em rascunho; o banco repete as regras e bloqueia depois.
 * Não gera contrato, cobrança, envio nem assinatura.
 */
export async function saveCommercialPackageTermsAction(
  packageId: string, saleId: string, input: unknown, confirm: boolean,
): Promise<Result> {
  const denied = await checkModuleAction("publicidade", "contratos_preparar");
  if (denied) return { error: denied };
  if (!UUID.test(packageId) || !UUID.test(saleId)) return { error: "Identificador inválido." };
  try {
    const client = createSupabaseServerClient();
    const { data: services, error: servicesError } = await client.from("commercial_contract_services")
      .select("service_channel").eq("package_id", packageId);
    if (servicesError) return { error: "Não foi possível consultar os serviços da contratação." };
    const relevance = termsRelevance((services ?? []).map((s) => String(s.service_channel)), (services ?? []).length);
    // Rascunho salvo pode ficar incompleto (caução/diária ainda não definidas); só "Finalizar" exige a locação completa.
    const checked = validateContractTerms(input, confirm ? relevance : undefined);
    if (!checked.ok) return { error: "Revise os campos destacados.", fieldErrors: checked.errors };
    const { error } = await client.rpc("commercial_save_package_terms", {
      p_package: packageId, p_terms: checked.value, p_confirm: confirm === true,
    });
    if (error) return { error: error.message.length < 240 ? error.message : "Não foi possível salvar as condições." };
    revalidatePath("/sistema/publicidade/vendas/" + saleId);
    return { ok: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível salvar as condições." };
  }
}
