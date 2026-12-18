import { contractTermVariables, renewalRuleText, type ContractTerms } from "./commercialContractTerms";
import {
  buildNumberedServiceClauses, buildServiceAnnex, buildServiceSummaryClauses, formatDateBr, formatMoney, servicesFromSaleSnapshots,
  type SaleServiceSnapshotInput,
} from "./contractComposition";

/**
 * Variáveis AUTOMÁTICAS dos modelos comerciais, a partir do que o sistema já tem (venda, serviços, financeiro).
 * Funções puras: nada é inventado nem digitado de novo. Dado que não existe vira variável AUSENTE (o gerador
 * bloqueia com o nome do campo pendente), nunca um texto presumido.
 *
 * Chaves: pagamento.condicao, pagamento.vencimentos, venda.vigencia, venda.descricao (+ as já existentes:
 * cliente.*, contratada.*, venda.referencia, venda.valor, servicos.resumo e servicos.clausulas).
 */
export interface PaymentScheduleRow { installment: number | null; dueDate: string | null; amount: number }

export type CommercialConditionKind = "cash" | "installments" | "trade" | "bailment" | "courtesy" | "other";
const MONETARY = new Set<string>(["cash", "installments"]);

const NON_MONETARY_LABEL: Record<string, string> = {
  trade: "Contraprestação por permuta (sem pagamento em dinheiro)",
  bailment: "Cessão em comodato (sem pagamento em dinheiro)",
  courtesy: "Cortesia (sem custo para o CONTRATANTE)",
  other: "Condição comercial específica",
};

export function buildCommercialPaymentVariables(input: {
  condition: string; installments: number; amount: number; description: string; schedule: PaymentScheduleRow[];
  /** Documento individual de uma venda com vários serviços: o plano de pagamento é da venda inteira (não se rateia). */
  separateDocument?: boolean;
}): Record<string, string> {
  const variables: Record<string, string> = {};
  const money = formatMoney(input.amount);
  const saleNote = input.separateDocument ? " Este plano refere-se à venda como um todo; o valor deste serviço consta na cláusula 2." : "";
  if (input.condition === "cash") {
    variables["pagamento.condicao"] = `Pagamento à vista, no valor total de ${money}.${saleNote}`;
  } else if (input.condition === "installments") {
    variables["pagamento.condicao"] = `Pagamento parcelado em ${input.installments} parcela${input.installments > 1 ? "s" : ""}, totalizando ${money}.${saleNote}`;
  } else if (NON_MONETARY_LABEL[input.condition]) {
    const detail = input.description.trim();
    if (detail) variables["pagamento.condicao"] = `${NON_MONETARY_LABEL[input.condition]}, conforme: ${detail}.`;
  }
  if (!MONETARY.has(input.condition)) {
    if (NON_MONETARY_LABEL[input.condition]) variables["pagamento.vencimentos"] = "Não se aplica: não há cobrança em dinheiro nesta contratação.";
    return variables;
  }
  // Vencimentos vêm dos títulos já emitidos no Financeiro central. Sem plano completo, o campo fica ausente
  // (bloqueia a minuta/emissão) em vez de presumir datas ou valores.
  const rows = input.schedule.filter((row) => row.dueDate && Number.isFinite(row.amount));
  const expected = input.condition === "cash" ? 1 : input.installments;
  if (rows.length === expected && rows.length === input.schedule.length) {
    const total = Math.round(rows.reduce((sum, row) => sum + Math.round(row.amount * 100), 0)) / 100;
    if (total === Math.round(input.amount * 100) / 100) {
      variables["pagamento.vencimentos"] = rows
        .map((row, index) => `${rows.length > 1 ? `Parcela ${row.installment ?? index + 1}: ` : ""}${formatMoney(row.amount)}, vencimento em ${formatDateBr(row.dueDate as string)}`)
        .join("; ") + ".";
    }
  }
  return variables;
}

export function buildCommercialTermVariables(
  sale: { description: string },
  services: Array<{ starts_on: string | null; ends_on: string | null; service_channel?: string }>,
): Record<string, string> {
  const variables: Record<string, string> = {};
  if (sale.description.trim()) variables["venda.descricao"] = sale.description.trim();
  const starts = services.map((s) => s.starts_on).filter((v): v is string => Boolean(v)).sort();
  const ends = services.map((s) => s.ends_on).filter((v): v is string => Boolean(v)).sort();
  if (services.length && starts.length === services.length && ends.length === services.length) {
    const rental = services.every((s) => s.service_channel?.trim().toLowerCase() === "equipment_rental");
    variables["venda.vigencia"] = `de ${formatDateBr(starts[0])} a ${formatDateBr(ends[ends.length - 1])} (${rental ? "período de cada item" : "vigência de cada serviço"} na cláusula 2)`;
  }
  return variables;
}

/** Cláusula 2 numerada: documento único recebe todos os serviços; documento individual, apenas o seu. */
export function commercialNumberedClauses(
  mode: "combined" | "separate", entries: SaleServiceSnapshotInput[], docIndex: number, terms?: ContractTerms | null,
): string | undefined {
  const scoped = mode === "combined" ? entries : [entries[docIndex]];
  if (scoped.some((item) => !item)) return undefined;
  // Renovação padrão do serviço segue as condições acordadas (renovação automática desativada por padrão).
  // Documento só de locação usa o vocabulário da locação (item locado, período de locação).
  const rental = isRentalOnly(scoped);
  return buildNumberedServiceClauses(servicesFromSaleSnapshots(scoped), {
    ...(terms ? { defaultRenewal: renewalRuleText(terms) } : {}),
    rental,
  });
}

/**
 * Cláusula 2 e Anexo Operacional conforme o TEXTO do modelo (03/12/2026), sem alterar documentos de versões anteriores:
 *  - modelo que não cita o Anexo Operacional (v3 de serviço único): cláusula 2 completa e SEM anexo;
 *  - modelo combinado que remete os detalhes ao Anexo ("detalhados no Anexo Operacional"): cláusula 2 resumida e
 *    Anexo com as condições completas de cada serviço, uma única vez;
 *  - demais (versões anteriores): exatamente o comportamento anterior (cláusula 2 completa + anexo de conferência).
 * `annex`: null = sem anexo; undefined = anexo anterior (gerado pela prévia); texto = anexo detalhado.
 */
export function commercialDocumentSections(
  templateText: string, mode: "combined" | "separate", entries: SaleServiceSnapshotInput[], docIndex: number,
  terms?: ContractTerms | null, reference?: string,
): { numberedClauses: string | undefined; annex: string | null | undefined } {
  const scoped = mode === "combined" ? entries : [entries[docIndex]];
  if (scoped.some((item) => !item)) return { numberedClauses: undefined, annex: undefined };
  const rental = isRentalOnly(scoped);
  const defaultRenewal = terms ? renewalRuleText(terms) : undefined;
  const services = servicesFromSaleSnapshots(scoped);
  if (!/Anexo Operacional/i.test(templateText)) {
    return { numberedClauses: buildNumberedServiceClauses(services, { defaultRenewal, rental, compactSingle: true }), annex: null };
  }
  if (/detalhados no Anexo Operacional/i.test(templateText)) {
    return {
      numberedClauses: buildServiceSummaryClauses(services, { rental }),
      annex: buildServiceAnnex(services, { defaultRenewal, rental, reference }),
    };
  }
  return { numberedClauses: commercialNumberedClauses(mode, entries, docIndex, terms), annex: undefined };
}

/** Todos os serviços do documento são locação de equipamentos (LOCADORA/LOCATÁRIO). */
export function isRentalOnly(entries: Array<{ service_channel: string }>): boolean {
  return entries.length > 0 && entries.every((entry) => entry.service_channel.trim().toLowerCase() === "equipment_rental");
}

/**
 * Mapa ÚNICO de variáveis pré-definidas de um documento comercial (cadastro do cliente + dados da empresa
 * contratada + venda + financeiro). Usado pela verificação antes da revisão, pelo PDF de conferência e pela
 * emissão, para os três enxergarem exatamente os mesmos campos (nada é digitado de novo).
 */
export function commercialPredefinedVariables(input: {
  qualification: Record<string, string>;
  contractor: { configured: boolean; variables: Record<string, string> };
  sale: { description: string; commercialCondition: string; installmentsCount: number; amount: number };
  schedule: PaymentScheduleRow[];
  mode: "combined" | "separate";
  entries: Array<SaleServiceSnapshotInput>;
  docIndex: number;
  /** Condições ACORDADAS da contratação (snapshot). Ausentes => as variáveis de condições ficam pendentes. */
  terms?: ContractTerms | null;
}): Record<string, string> {
  const scoped = input.mode === "combined" ? input.entries : [input.entries[input.docIndex]].filter(Boolean);
  return {
    ...input.qualification,
    ...buildCommercialPaymentVariables({
      condition: input.sale.commercialCondition, installments: input.sale.installmentsCount, amount: input.sale.amount,
      description: input.sale.description, schedule: input.schedule,
      separateDocument: input.mode === "separate" && input.entries.length > 1,
    }),
    ...buildCommercialTermVariables(input.sale, scoped),
    ...contractTermVariables(input.terms, servicesFromSaleSnapshots(scoped).map((service) => service.recurring === true)),
    ...(input.contractor.configured ? input.contractor.variables : {}),
  };
}
