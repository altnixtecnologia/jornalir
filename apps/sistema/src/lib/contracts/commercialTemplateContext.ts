import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadContractorProfile } from "./contractorProfileLoader";
import type { ContractorProfile } from "./contractorProfile";
import type { PaymentScheduleRow } from "./commercialTemplateVariables";
import { loadPackageContractTerms } from "./commercialContractTermsStore";
import type { ContractTerms } from "./commercialContractTerms";

/**
 * Dados que o modelo comercial busca sozinho: a CONTRATADA (Configurações → Dados da empresa, com o representante
 * escolhido na contratação, revalidado aqui) e o plano de pagamento já emitido no Financeiro central (títulos da
 * venda, sem os cancelados nem os classificados como teste). Somente leitura; não cria título nem cobrança.
 */
export async function loadCommercialTemplateContext(
  supabase: SupabaseClient,
  sale: { id: string; contractorRepresentativeId?: string },
  packageId?: string,
): Promise<{ contractor: ContractorProfile; schedule: PaymentScheduleRow[]; terms: ContractTerms | null; termsConfirmed: boolean }> {
  const contractor = await loadContractorProfile(supabase, new Date().toISOString().slice(0, 10), sale.contractorRepresentativeId);
  // Representante escolhido: vigência e poderes revalidados; nunca há troca silenciosa pelo padrão.
  if (contractor.preferredInvalid) throw new Error(contractor.preferredInvalid);
  const columns = "installment_number,due_date,original_amount,status";
  type Row = { installment_number: number | null; due_date: string | null; original_amount: number | string };
  const query = (withExclusion: boolean) => {
    let q = supabase.from("receivables").select(withExclusion ? columns + ",report_excluded_at" : columns)
      .eq("commercial_sale_id", sale.id).neq("status", "cancelled");
    if (withExclusion) q = q.is("report_excluded_at", null);
    return q.order("installment_number", { ascending: true }).order("due_date", { ascending: true }).limit(200);
  };
  let result: { data: unknown; error: { code?: string } | null } = await query(true);
  // Sem a migration de classificação de teste (42703) a coluna não existe: segue sem esse filtro.
  if (result.error?.code === "42703") result = await query(false);
  if (result.error) throw new Error("Não foi possível consultar o plano de pagamento no Financeiro.");
  const schedule = ((result.data ?? []) as unknown as Row[])
    .map((row) => ({ installment: row.installment_number, dueDate: row.due_date, amount: Number(row.original_amount) }));
  // Condições ACORDADAS da contratação (snapshot): nunca os padrões atuais, para que mudanças futuras não alterem contratos.
  const agreed = packageId ? await loadPackageContractTerms(supabase, packageId) : null;
  return { contractor, schedule, terms: agreed?.terms ?? null, termsConfirmed: Boolean(agreed?.confirmedAt) };
}
