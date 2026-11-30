import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { OWNER_DEFAULT_TERMS, termsFromRow, validateContractTerms, type ContractTerms } from "./commercialContractTerms";

/**
 * Leitura (somente leitura) dos padrões administrativos e das condições acordadas de uma contratação.
 * Sem a migration (função inexistente) os padrões caem nos valores definidos pelo proprietário, marcados como
 * `persisted:false`; as condições acordadas simplesmente não existem (a emissão exige condições confirmadas).
 */
const MISSING = new Set(["42883", "42P01", "PGRST202", "PGRST205"]);

export async function loadDefaultContractTerms(supabase: SupabaseClient): Promise<{ terms: ContractTerms; persisted: boolean }> {
  const { data, error } = await supabase.rpc("get_commercial_contract_default_terms");
  if (error) {
    if (MISSING.has(String(error.code))) return { terms: OWNER_DEFAULT_TERMS, persisted: false };
    throw new Error("Não foi possível consultar as condições contratuais padrão.");
  }
  const terms = termsFromRow(data as Record<string, unknown> | null);
  if (!terms) throw new Error("As condições contratuais padrão estão inválidas; corrija em Configurações.");
  return { terms, persisted: true };
}

export interface PackageTermsState { terms: ContractTerms; confirmedAt: string | null }

export async function loadPackageContractTerms(supabase: SupabaseClient, packageId: string): Promise<PackageTermsState | null> {
  const { data, error } = await supabase.rpc("commercial_get_package_terms", { p_package: packageId });
  if (error) {
    if (MISSING.has(String(error.code))) return null;
    throw new Error("Não foi possível consultar as condições acordadas da contratação.");
  }
  if (!data || typeof data !== "object") return null;
  const raw = data as { terms?: unknown; confirmedAt?: string | null };
  // Leitura do snapshot gravado: sem reaplicar a política atual (nunca invalida retroativamente o que foi acordado).
  const checked = validateContractTerms(raw.terms, undefined, { policy: false });
  if (!checked.ok) throw new Error("As condições acordadas gravadas estão inválidas; reabra a revisão das condições.");
  return { terms: checked.value, confirmedAt: raw.confirmedAt ?? null };
}
