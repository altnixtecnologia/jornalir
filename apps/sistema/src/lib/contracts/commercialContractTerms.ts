/**
 * Condições contratuais comerciais (puro, sem I/O).
 *
 * Duas camadas, sem mistura:
 *  1. PADRÕES ADMINISTRATIVOS (Configurações → Condições contratuais): valores que o proprietário definiu e que
 *     usuários autorizados podem alterar. Valem só para contratações FUTURAS.
 *  2. CONDIÇÕES ACORDADAS da contratação (`commercial_contract_package_terms`): cópia (snapshot) gravada na etapa
 *     de revisão. Os documentos usam SOMENTE esta cópia; alterar os padrões depois nunca muda um contrato existente.
 *
 * Nada aqui inventa multa, percentual ou prazo: tudo vem destes valores configuráveis. Multa e juros zerados
 * produzem texto SEM encargo financeiro.
 */

export interface ContractTerms {
  /** Multa por atraso, em % sobre o valor em atraso (0 = sem multa). */
  lateFeePercent: number;
  /** Juros de mora, em % ao mês (0 = sem juros). */
  monthlyInterestPercent: number;
  /** Dias após o vencimento antes de suspender o serviço a que o título se refere (0 a 30). */
  suspensionGraceDays: number;
  /** Aviso prévio, em dias, para cancelamento de serviço recorrente. */
  cancellationNoticeDays: number;
  /** Antecedência, em horas, para entrega do material publicitário. */
  materialLeadHours: number;
  /** Foro eleito. */
  jurisdiction: string;
  /** Renovação automática por prazo indeterminado (padrão desde 16/12/2026). */
  autoRenewal: boolean;
  /** Critério de compensação por indisponibilidade técnica. */
  unavailabilityCompensation: string;
  /** Regra de recálculo em cancelamento parcial de pacote. */
  partialCancellationRule: string;
  /** Somente locação, definidos na contratação (não há padrão). */
  rentalDeposit?: string;
  rentalLateDailyFee?: string;
  rentalLogistics?: string;
}

/**
 * Política conservadora do sistema (revisão jurídica preliminar, 02/12/2026): limites máximos para NOVAS condições.
 * Valem na interface, no servidor e no banco (migration 20261202100000). Snapshots já gravados não são revalidados
 * por esta política (sem efeito retroativo).
 */
export const TERMS_POLICY = { maxLateFeePercent: 2, maxMonthlyInterestPercent: 1 } as const;
/**
 * Renovação automática por prazo INDETERMINADO liberada pelo proprietário em 16/12/2026 (modelo de painel LED v4):
 * após o período inicial o serviço continua até o CONTRATANTE pedir o encerramento, sem fidelidade. Reajuste continua
 * dependendo de acordo escrito. O texto abaixo é só orientação na tela; não bloqueia mais nenhuma gravação.
 */
export const AUTO_RENEWAL_INFO_MESSAGE =
  "Renovação automática por prazo indeterminado: após o período inicial o serviço continua até o CONTRATANTE solicitar o encerramento, sem multa de fidelidade. Qualquer reajuste depende de acordo escrito.";

/** Valores definidos pelo proprietário (30/11/2026). Mesmo conteúdo da migration; usado quando a tabela ainda não existe. */
export const OWNER_DEFAULT_TERMS: ContractTerms = {
  lateFeePercent: 0,
  monthlyInterestPercent: 0,
  // 30/11/2026: tolerância padrão de 3 dias corridos (suspensão automática no 4º dia, só onde ela se aplica).
  suspensionGraceDays: 3,
  // 16/12/2026: aviso prévio de cancelamento de 0 dia (encerramento na data solicitada) e renovação automática por prazo indeterminado.
  cancellationNoticeDays: 0,
  materialLeadHours: 48,
  jurisdiction: "Santa Rosa do Sul – SC",
  autoRenewal: true,
  unavailabilityCompensation:
    "compensação proporcional ao período de indisponibilidade, na forma acordada entre as partes e sem prejuízo dos direitos do CONTRATANTE previstos em lei",
  partialCancellationRule:
    "preservam-se os valores individuais acordados para os serviços mantidos, salvo condição específica expressamente prevista neste contrato",
};

/** Chaves de variável que o sistema preenche a partir das condições acordadas (não são pedidas ao operador). */
export const TERM_VARIABLE_KEYS = [
  "encargos_inadimplencia", "tolerancia_inadimplencia_dias", "prazo_cancelamento_dias", "prazo_material_horas",
  "criterio_compensacao", "comarca_foro", "regra_renovacao", "cancelamento_parcial_pacote",
  "valor_caucao", "valor_diaria_atraso", "logistica_retirada_entrega",
  // 01/12/2026 (locação, versões novas): encargos sem referência a suspensão e cláusula da diária por atraso.
  "encargos_atraso_locacao", "clausula_diaria_atraso",
] as const;
const TERM_KEY_SET = new Set<string>(TERM_VARIABLE_KEYS);
export const isTermVariableKey = (key: string): boolean => TERM_KEY_SET.has(key);

/** Quais campos são pertinentes aos serviços da contratação (a tela só mostra o que se aplica). */
export interface TermsRelevance {
  compensation: boolean; material: boolean; rental: boolean; partialCancellation: boolean; recurring: boolean;
}
export function termsRelevance(channels: string[], serviceCount: number): TermsRelevance {
  const set = new Set(channels.map((c) => c.trim().toLowerCase()));
  const nonRental = [...set].filter((c) => c !== "equipment_rental");
  return {
    compensation: [...set].some((c) => !["newspaper", "equipment_rental"].includes(c)),
    material: nonRental.length > 0,
    rental: set.has("equipment_rental"),
    partialCancellation: serviceCount > 1 || set.has("package") || set.has("combined"),
    recurring: serviceCount > 0,
  };
}

type Raw = Record<string, unknown>;
export type TermsValidation =
  | { ok: true; value: ContractTerms }
  | { ok: false; errors: Record<string, string> };

const num = (value: unknown): number => (typeof value === "string" ? Number(value.replace(",", ".")) : Number(value));
const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max + 1) : "");

/**
 * Valida (e normaliza) condições. `relevance` exige caução/diária de locação apenas quando há locação.
 * Texto livre: limites de tamanho; percentuais: 0 a 100 com até 2 casas.
 */
export function validateContractTerms(
  raw: unknown, relevance?: Partial<TermsRelevance>, options: { policy?: boolean } = {},
): TermsValidation {
  // policy=false só para LER condições já gravadas (sem efeito retroativo); toda gravação nova aplica a política.
  const policy = options.policy !== false;
  const errors: Record<string, string> = {};
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Raw;
  const percent = (key: string, label: string, max: number): number => {
    const n = num(r[key]);
    const limit = policy ? max : 100;
    if (!Number.isFinite(n) || n < 0 || n > limit || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
      errors[key] = `${label}: informe de 0 a ${limit.toLocaleString("pt-BR")}, com até 2 casas decimais.`; return 0;
    }
    return Math.round(n * 100) / 100;
  };
  const integer = (key: string, label: string, min: number, max: number): number => {
    const n = num(r[key]);
    if (!Number.isInteger(n) || n < min || n > max) { errors[key] = `${label}: informe um número inteiro de ${min} a ${max}.`; return min; }
    return n;
  };
  const required = (key: string, label: string, max: number): string => {
    const v = text(r[key], max);
    if (!v) { errors[key] = `${label}: obrigatório.`; return ""; }
    if (v.length > max) { errors[key] = `${label}: máximo de ${max} caracteres.`; return v.slice(0, max); }
    return v;
  };
  const value: ContractTerms = {
    lateFeePercent: percent("lateFeePercent", "Multa por atraso (%)", TERMS_POLICY.maxLateFeePercent),
    monthlyInterestPercent: percent("monthlyInterestPercent", "Juros mensais (% ao mês)", TERMS_POLICY.maxMonthlyInterestPercent),
    suspensionGraceDays: integer("suspensionGraceDays", "Tolerância para suspensão", 0, 30),
    cancellationNoticeDays: integer("cancellationNoticeDays", "Aviso prévio de cancelamento", 0, 365),
    materialLeadHours: integer("materialLeadHours", "Antecedência do material", 0, 720),
    jurisdiction: required("jurisdiction", "Foro", 200),
    autoRenewal: r.autoRenewal === true,
    unavailabilityCompensation: required("unavailabilityCompensation", "Compensação por indisponibilidade", 1000),
    partialCancellationRule: required("partialCancellationRule", "Cancelamento parcial de pacote", 1000),
  };
  for (const [key, label] of [["rentalDeposit", "Caução"], ["rentalLateDailyFee", "Diária de atraso"], ["rentalLogistics", "Logística de retirada e entrega"]] as const) {
    const v = text(r[key], 500);
    if (v.length > 500) errors[key] = `${label}: máximo de 500 caracteres.`;
    else if (v) value[key] = v;
    else if (relevance?.rental) errors[key] = `${label}: defina na contratação (use "Não se aplica" se não houver).`;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/** Converte a linha do banco (snake_case) nos termos camelCase. */
export function termsFromRow(row: Raw | null | undefined): ContractTerms | null {
  if (!row) return null;
  const checked = validateContractTerms({
    lateFeePercent: row.late_fee_percent, monthlyInterestPercent: row.monthly_interest_percent,
    suspensionGraceDays: row.suspension_grace_days, cancellationNoticeDays: row.cancellation_notice_days,
    materialLeadHours: row.material_lead_hours, jurisdiction: row.jurisdiction, autoRenewal: row.auto_renewal,
    unavailabilityCompensation: row.unavailability_compensation, partialCancellationRule: row.partial_cancellation_rule,
    rentalDeposit: row.rental_deposit, rentalLateDailyFee: row.rental_late_daily_fee, rentalLogistics: row.rental_logistics,
  }, undefined, { policy: false });
  return checked.ok ? checked.value : null;
}

const pct = (n: number): string => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/**
 * Texto dos encargos por atraso. Multa e juros zerados NÃO geram encargo financeiro. `withSuspension: false` para
 * cláusulas que não tratam de suspensão (locação): nunca remete a uma suspensão inexistente no contrato.
 */
export function lateChargesText(
  terms: Pick<ContractTerms, "lateFeePercent" | "monthlyInterestPercent">, options: { withSuspension?: boolean } = {},
): string {
  const parts: string[] = [];
  if (terms.lateFeePercent > 0) parts.push(`multa de ${pct(terms.lateFeePercent)} sobre o valor em atraso`);
  if (terms.monthlyInterestPercent > 0) parts.push(`juros de ${pct(terms.monthlyInterestPercent)} ao mês`);
  if (!parts.length) {
    return options.withSuspension === false
      ? "O atraso no pagamento não gera multa nem juros de mora."
      : "O atraso no pagamento não gera multa nem juros de mora, sem prejuízo da suspensão prevista nesta cláusula.";
  }
  return `O atraso no pagamento de qualquer vencimento sujeita o devedor a ${parts.join(" e ")}, respeitada a legislação aplicável.`;
}

export function renewalRuleText(terms: Pick<ContractTerms, "autoRenewal" | "cancellationNoticeDays">): string {
  if (!terms.autoRenewal) return "Não há renovação automática; qualquer renovação ou prorrogação depende de novo ajuste escrito entre as partes.";
  const effect = terms.cancellationNoticeDays === 0
    ? "que produzirá efeitos na data solicitada"
    : `observado o aviso prévio de ${terms.cancellationNoticeDays} dias corridos`;
  return `Ao término do período inicial, a vigência de cada serviço renova-se automaticamente, por prazo indeterminado, até que o CONTRATANTE solicite o encerramento, ${effect}.`;
}

/**
 * Regra de renovação do DOCUMENTO conforme os serviços incluídos (17/12/2026): a renovação automática só vale para
 * serviços recorrentes. Todos recorrentes => regra integral; nenhum => sem renovação; misto => a regra limitada aos
 * serviços identificados como recorrentes na cláusula 2, e os demais sem renovação automática.
 */
export function renewalRuleForServices(
  terms: Pick<ContractTerms, "autoRenewal" | "cancellationNoticeDays">, recurringFlags: boolean[],
): string {
  if (!terms.autoRenewal || recurringFlags.length === 0 || recurringFlags.every((flag) => !flag)) {
    return renewalRuleText({ ...terms, autoRenewal: false });
  }
  if (recurringFlags.every(Boolean)) return renewalRuleText(terms);
  const effect = terms.cancellationNoticeDays === 0
    ? "que produzirá efeitos na data solicitada"
    : `observado o aviso prévio de ${terms.cancellationNoticeDays} dias corridos`;
  return `A renovação automática aplica-se somente aos serviços recorrentes cuja cláusula 2 indica a renovação: ao término do período inicial, a vigência de cada um deles renova-se automaticamente, por prazo indeterminado, até que o CONTRATANTE solicite o encerramento, ${effect}. Os demais serviços não se renovam automaticamente e qualquer renovação depende de novo ajuste escrito entre as partes.`;
}

/** Variáveis dos modelos a partir das condições ACORDADAS. Sem condições => nenhuma variável (a minuta bloqueia). */
export function contractTermVariables(
  terms: ContractTerms | null | undefined, recurringFlags?: boolean[],
): Record<string, string> {
  if (!terms) return {};
  const variables: Record<string, string> = {
    encargos_inadimplencia: lateChargesText(terms),
    tolerancia_inadimplencia_dias: String(terms.suspensionGraceDays),
    prazo_cancelamento_dias: String(terms.cancellationNoticeDays),
    prazo_material_horas: String(terms.materialLeadHours),
    criterio_compensacao: terms.unavailabilityCompensation,
    comarca_foro: terms.jurisdiction,
    regra_renovacao: recurringFlags ? renewalRuleForServices(terms, recurringFlags) : renewalRuleText(terms),
    cancelamento_parcial_pacote: terms.partialCancellationRule,
  };
  if (terms.rentalDeposit) variables.valor_caucao = terms.rentalDeposit;
  if (terms.rentalLateDailyFee) {
    variables.valor_diaria_atraso = terms.rentalLateDailyFee;
    variables.clausula_diaria_atraso = lateReturnClauseText(terms.rentalLateDailyFee);
  }
  if (terms.rentalLogistics) variables.logistica_retirada_entrega = terms.rentalLogistics;
  variables.encargos_atraso_locacao = lateChargesText(terms, { withSuspension: false });
  return variables;
}

/** Valor "sem cobrança": vazio de valor (R$ 0,00, 0) ou declarado como não aplicável. */
export function isNoChargeText(value: string): boolean {
  const text = value.trim().toLowerCase();
  if (!text) return true;
  if (/^(n[ãa]o se aplica|n[ãa]o h[áa]|sem\b|isento|nenhum|nenhuma|inexistente)/.test(text)) return true;
  const digits = text.replace(/[^\d]/g, "");
  return /^(r\$\s*)?[\d.,\s]+$/.test(text) && digits.length > 0 && /^0+$/.test(digits);
}

/**
 * Cláusula da devolução fora do prazo (locação). Sem diária acordada, informa expressamente que NÃO há essa cobrança
 * (nunca "R$ 0,00 por dia"); o dever de restituir e as medidas da cláusula seguinte permanecem.
 */
export function lateReturnClauseText(fee: string): string {
  return isNoChargeText(fee)
    ? "Não há cobrança de diária por atraso na devolução dos equipamentos; aplica-se o disposto na cláusula 10.3."
    : `A devolução fora do prazo gera a cobrança de ${fee.trim()} por dia de atraso, até a efetiva devolução (art. 575 do Código Civil).`;
}
