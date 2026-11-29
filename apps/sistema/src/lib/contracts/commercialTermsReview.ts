import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCommercialTemplateContext } from "./commercialTemplateContext";
import { loadDefaultContractTerms, loadPackageContractTerms } from "./commercialContractTermsStore";
import { buildCommercialPaymentVariables, buildCommercialTermVariables } from "./commercialTemplateVariables";
import { termsRelevance, type ContractTerms, type TermsRelevance } from "./commercialContractTerms";
import { formatMoney } from "./contractComposition";

/** Dados somente leitura da etapa "Revisão das condições da contratação". Nada é gravado aqui. */
export interface CommercialTermsReviewData {
  /** Condições efetivas: as acordadas (se já salvas) ou os padrões atuais (apenas pré-preenchimento). */
  terms: ContractTerms;
  /** Já existe snapshot acordado gravado para esta contratação. */
  saved: boolean;
  confirmedAt: string | null;
  defaultsPersisted: boolean;
  relevance: TermsRelevance;
  parties: { contractee: string; contractor: string | null };
  services: Array<{ title: string; channel: string; price: string; period: string }>;
  total: string;
  payment: string | null;
  installments: string | null;
  vigencia: string | null;
  /** Permuta, comodato, cortesia ou outra: descrição da venda (editável na própria venda). */
  nonMonetary: string | null;
  /** Pontos que impedem a conferência (ex.: contratada não cadastrada, representante inválido). */
  warnings: string[];
}

type ServiceRow = { service_title: string; service_channel: string; source_snapshot: Record<string, unknown>; starts_on: string | null; ends_on: string | null };

export async function loadCommercialTermsReview(
  supabase: SupabaseClient,
  input: {
    packageId: string; mode: "combined" | "separate";
    sale: { id: string; contractorRepresentativeId?: string; description: string; commercialCondition: string; installmentsCount: number; amount: number };
    clientName: string; services: ServiceRow[];
  },
): Promise<CommercialTermsReviewData> {
  const warnings: string[] = [];
  const [defaults, agreed] = await Promise.all([loadDefaultContractTerms(supabase), loadPackageContractTerms(supabase, input.packageId)]);
  let contractor: string | null = null;
  let schedule: Awaited<ReturnType<typeof loadCommercialTemplateContext>>["schedule"] = [];
  try {
    const ctx = await loadCommercialTemplateContext(supabase, input.sale);
    schedule = ctx.schedule;
    if (ctx.contractor.configured) contractor = ctx.contractor.headerLines.filter(Boolean).slice(0, 2).join(" — ");
    else warnings.push("Dados da empresa (CONTRATADA) não cadastrados em Configurações.");
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : "Não foi possível consultar a CONTRATADA.");
  }
  const channels = input.services.map((s) => s.service_channel);
  const pay = buildCommercialPaymentVariables({
    condition: input.sale.commercialCondition, installments: input.sale.installmentsCount, amount: input.sale.amount,
    description: input.sale.description, schedule, separateDocument: false,
  });
  const term = buildCommercialTermVariables({ description: input.sale.description }, input.services);
  const monetary = ["cash", "installments"].includes(input.sale.commercialCondition);
  if (monetary && !pay["pagamento.vencimentos"]) warnings.push("Plano de cobrança incompleto no Financeiro: emita os títulos da venda antes de gerar a minuta.");
  const date = (v: string | null): string => (v ? v.split("-").reverse().join("/") : "a definir");
  return {
    terms: agreed?.terms ?? defaults.terms,
    saved: Boolean(agreed),
    confirmedAt: agreed?.confirmedAt ?? null,
    defaultsPersisted: defaults.persisted,
    relevance: termsRelevance(channels, input.services.length),
    parties: { contractee: input.clientName, contractor },
    services: input.services.map((s) => ({
      title: s.service_title, channel: s.service_channel,
      price: typeof s.source_snapshot.totalAmount === "number" ? formatMoney(s.source_snapshot.totalAmount) : "valor não registrado",
      period: `${date(s.starts_on)} a ${date(s.ends_on)}`,
    })),
    total: formatMoney(input.sale.amount),
    payment: pay["pagamento.condicao"] ?? null,
    installments: pay["pagamento.vencimentos"] ?? null,
    vigencia: term["venda.vigencia"] ?? null,
    nonMonetary: monetary ? null : (input.sale.description.trim() || null),
    warnings,
  };
}
