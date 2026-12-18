import {
  CONTRACT_TEMPLATE_TEST_BANNER,
  contractTemplateStage,
  type ContractTemplate,
  type ContractTemplateModality,
} from "@ir/types";
import { ledParameterLines, readLedParameters } from "./ledPanelParameters";

/**
 * Montagem de contratação (Etapa 2 de Contratos, 08/11/2026): vários serviços
 * no MESMO documento, valores negociados por item com preço original e
 * justificativa preservados, cláusulas numeradas 2.1, 2.2… com vigência e
 * valor independentes. Puro (sem rede/banco) e testável; não persiste nada,
 * não assina, não cobra.
 */

export const COMPOSITION_PERIODICITIES = ["single", "monthly", "quarterly", "semiannual", "annual"] as const;
export type CompositionPeriodicity = (typeof COMPOSITION_PERIODICITIES)[number];

export const PERIODICITY_LABELS: Record<CompositionPeriodicity, string> = {
  single: "Pagamento/entrega única",
  monthly: "Mensal",
  quarterly: "Trimestral",
  semiannual: "Semestral",
  annual: "Anual",
};

/** catalog = produto do catálogo comercial (preço de tabela vem do cadastro); subscription = assinatura do jornal; other = serviço avulso. */
export type CompositionServiceKind = "catalog" | "subscription" | "other";

export const SERVICE_KIND_LABELS: Record<CompositionServiceKind, string> = {
  catalog: "Publicidade / produto do catálogo",
  subscription: "Assinatura do jornal",
  other: "Outro serviço",
};

/** Nomes legíveis das modalidades. O código interno do canal (led_panel, newspaper…) NUNCA aparece no documento. */
export const CHANNEL_LABELS: Record<string, string> = {
  newspaper: "Publicidade no jornal impresso",
  website: "Publicidade no site",
  led_panel: "Publicidade em painel LED",
  equipment_rental: "Locação de equipamento",
  social_media: "Publicidade em redes sociais",
  package: "Pacote de serviços",
  other: "Outro serviço",
};

export function channelLabel(channel: string | undefined, fallback = "Outro serviço"): string {
  return channel ? CHANNEL_LABELS[channel.trim().toLowerCase()] ?? fallback : fallback;
}

export interface CompositionServiceInput {
  kind: CompositionServiceKind;
  /** Produto do catálogo (só kind=catalog). */
  productId?: string;
  title: string;
  /** Canal do catálogo (newspaper, led_panel…). */
  channel?: string;
  description?: string;
  quantity: number;
  /** Preço de TABELA no momento da montagem — nunca alterado pelo valor negociado. */
  listUnitPrice: number;
  negotiatedUnitPrice: number;
  /**
   * Total negociado JÁ FIXADO na venda (snapshot). Quando presente, prevalece sobre unitário × quantidade, para a
   * cláusula 2 coincidir exatamente com o Anexo Operacional e com o Financeiro (sem diferença de arredondamento).
   */
  negotiatedTotal?: number;
  /** Obrigatória sempre que o negociado difere do tabelado. USO INTERNO (auditoria/proposta): nunca vai ao contrato. */
  negotiationReason?: string;
  /** yyyy-mm-dd */
  startsOn: string;
  endsOn: string;
  /** Opcional: serviços vindos do snapshot da venda não têm periodicidade e a cláusula omite a linha. */
  periodicity?: CompositionPeriodicity;
  /** Só kind=subscription: impresso ou digital (cadastro de Assinaturas). */
  subscriptionServiceType?: "impresso" | "digital";
  /** Só impresso: exemplares. */
  copies?: number;
  deliveryNote?: string;
  renewalNote?: string;
  terminationNote?: string;
  /** Vindos do snapshot da venda (versões sem Anexo): local e condições adicionais negociadas, em linhas próprias. */
  location?: string;
  additionalConditions?: string;
  /** Linhas estruturadas de veiculação (painel LED), já formatadas; vão logo após a entrega na cláusula 2 e no Anexo. */
  parameterLines?: string[];
  /**
   * Serviço recorrente (renovação automática aplicável). `undefined` = origem sem essa informação (montagem
   * institucional): comportamento anterior. `false` = serviço único/locação: nunca renova automaticamente.
   */
  recurring?: boolean;
  /** Natureza declarada pelo responsável (linha própria na cláusula 2). */
  recurrenceLabel?: string;
}

/** O serviço renova automaticamente: recorrente E renovação não desativada para ele. */
export function serviceRenewsAutomatically(
  channel: string | undefined, periodicity: unknown, recurrence: unknown, autoRenewalEnabled: unknown,
): boolean {
  return explicitOrInferredRecurring(channel, periodicity, recurrence) && autoRenewalEnabled !== false;
}

export const NO_AUTO_RENEWAL_TEXT = "Sem renovação automática; depende de novo ajuste entre as partes.";

/**
 * Serviço recorrente: periodicidade mensal/trimestral/semestral/anual no snapshot; sem periodicidade informada, os
 * canais de veiculação contínua (painel LED, redes sociais). Locação, edição única de jornal, site, pacote e "outro"
 * NÃO renovam automaticamente (regra de 17/12/2026: a renovação não se aplica indiscriminadamente).
 */
export function isRecurringService(channel: string | undefined, periodicity?: unknown): boolean {
  return explicitOrInferredRecurring(channel, periodicity, undefined);
}

export type ServiceRecurrence = "recurring" | "single";

/**
 * Classificação EXPLÍCITA por serviço (17/12/2026) prevalece; sem ela (dados antigos), cai na inferência por
 * periodicidade/canal. Locação nunca é recorrente para fins de renovação automática.
 */
export function explicitOrInferredRecurring(channel: string | undefined, periodicity: unknown, recurrence: unknown): boolean {
  if (recurrence === "recurring") return true;
  if (recurrence === "single") return false;
  const ch = (channel ?? "").trim().toLowerCase();
  if (ch === "equipment_rental") return false;
  if (ch === "equipment_rental") return false;
  if (typeof periodicity === "string" && periodicity.trim()) {
    return ["monthly", "quarterly", "semiannual", "annual"].includes(periodicity.trim().toLowerCase());
  }
  return ch === "led_panel" || ch === "social_media";
}

/** Serviço recorrente com renovação automática: o encerramento padrão é a solicitação do CONTRATANTE (sem contradizer a renovação). */
function terminationLine(service: CompositionServiceInput, rental: boolean, defaultRenewal?: string): string {
  if (service.terminationNote) return service.terminationNote;
  if (service.recurring === true && !service.renewalNote && defaultRenewal?.includes("renova-se automaticamente")) {
    return "Mediante solicitação de encerramento do CONTRATANTE, na forma da renovação acima, ou por aditivo escrito entre as partes.";
  }
  return `Ao término do ${rental ? "período de locação" : "período"} acima ou por aditivo escrito entre as partes.`;
}

function renewalLine(service: CompositionServiceInput, defaultRenewal?: string): string {
  if (service.renewalNote) return service.renewalNote;
  if (service.recurring === false) return NO_AUTO_RENEWAL_TEXT;
  return defaultRenewal ?? NO_AUTO_RENEWAL_TEXT;
}

/**
 * Linhas de entrega das versões simplificadas (cláusula 2 compacta e Anexo da combinada, 03/12/2026): o local e as
 * condições adicionais NEGOCIADAS aparecem explicitamente, para que nada se perca com a retirada do Anexo. Serviço sem
 * esses dados (montagem institucional) mantém a linha de entrega de antes.
 */
function deliveryLines(service: CompositionServiceInput, rental: boolean): string[] {
  if (service.location === undefined && service.additionalConditions === undefined) {
    return [rental
      ? `Entrega e uso: ${service.deliveryNote ?? "Conforme as cláusulas de entrega, retirada e logística deste contrato."}`
      : `Entrega/veiculação: ${service.deliveryNote ?? "Conforme especificação deste serviço."}`];
  }
  return [
    rental
      ? `Entrega e uso: ${service.location ? `Local: ${service.location}` : "Conforme as cláusulas de entrega, retirada e logística deste contrato."}`
      : `Entrega/veiculação: ${service.location ? `Local: ${service.location}` : "Conforme especificação deste serviço."}`,
    ...(service.additionalConditions ? [`Condições adicionais negociadas: ${service.additionalConditions}`] : []),
  ];
}

export interface CompositionServiceTotals {
  listTotal: number;
  negotiatedTotal: number;
  /** Positivo = desconto; negativo = acréscimo sobre a tabela. */
  adjustmentAmount: number;
  adjustmentPercent: number;
  isNegotiated: boolean;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatDateBr(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "PENDENTE";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function computeServiceTotals(service: Pick<CompositionServiceInput, "quantity" | "listUnitPrice" | "negotiatedUnitPrice" | "negotiatedTotal">): CompositionServiceTotals {
  const listTotal = roundMoney(service.listUnitPrice * service.quantity);
  const negotiatedTotal = typeof service.negotiatedTotal === "number" && Number.isFinite(service.negotiatedTotal)
    ? roundMoney(service.negotiatedTotal)
    : roundMoney(service.negotiatedUnitPrice * service.quantity);
  const adjustmentAmount = roundMoney(listTotal - negotiatedTotal);
  return {
    listTotal,
    negotiatedTotal,
    adjustmentAmount,
    adjustmentPercent: listTotal > 0 ? roundMoney((adjustmentAmount / listTotal) * 100) : 0,
    isNegotiated: roundMoney(service.listUnitPrice) !== roundMoney(service.negotiatedUnitPrice),
  };
}

export function compositionTotals(services: CompositionServiceInput[]): { listTotal: number; negotiatedTotal: number; adjustmentAmount: number } {
  const totals = services.map(computeServiceTotals);
  const listTotal = roundMoney(totals.reduce((sum, item) => sum + item.listTotal, 0));
  const negotiatedTotal = roundMoney(totals.reduce((sum, item) => sum + item.negotiatedTotal, 0));
  return { listTotal, negotiatedTotal, adjustmentAmount: roundMoney(listTotal - negotiatedTotal) };
}

const MAX_SERVICES = 30;

export type CompositionValidation =
  | { ok: true; services: CompositionServiceInput[] }
  | { ok: false; errors: string[] };

/** Valida e normaliza (trim). Os erros citam o serviço pelo número, nunca um erro genérico. */
export function validateCompositionServices(input: CompositionServiceInput[]): CompositionValidation {
  const errors: string[] = [];
  if (!Array.isArray(input) || input.length === 0) return { ok: false, errors: ["Inclua pelo menos um serviço."] };
  if (input.length > MAX_SERVICES) return { ok: false, errors: [`No máximo ${MAX_SERVICES} serviços por documento.`] };

  const services = input.map((raw, index): CompositionServiceInput => {
    const n = index + 1;
    const label = `Serviço ${n}`;
    const title = (raw.title ?? "").replace(/\s+/g, " ").trim();
    if (title.length < 3 || title.length > 160) errors.push(`${label}: informe o título (3 a 160 caracteres).`);
    if (!["catalog", "subscription", "other"].includes(raw.kind)) errors.push(`${label}: tipo de serviço inválido.`);
    if (raw.kind === "catalog" && !raw.productId) errors.push(`${label}: selecione o produto do catálogo.`);
    if (!Number.isFinite(raw.quantity) || raw.quantity <= 0 || raw.quantity > 100000) errors.push(`${label}: quantidade inválida.`);
    if (!Number.isFinite(raw.listUnitPrice) || raw.listUnitPrice < 0) errors.push(`${label}: valor de tabela inválido.`);
    if (!Number.isFinite(raw.negotiatedUnitPrice) || raw.negotiatedUnitPrice < 0) errors.push(`${label}: valor negociado inválido.`);
    const reason = (raw.negotiationReason ?? "").replace(/\s+/g, " ").trim();
    if (
      Number.isFinite(raw.listUnitPrice) && Number.isFinite(raw.negotiatedUnitPrice)
      && roundMoney(raw.listUnitPrice) !== roundMoney(raw.negotiatedUnitPrice) && reason.length < 5
    ) {
      errors.push(`${label}: informe a justificativa do valor negociado (mínimo 5 caracteres).`);
    }
    if (!validIsoDate(raw.startsOn)) errors.push(`${label}: data de início inválida.`);
    if (!validIsoDate(raw.endsOn)) errors.push(`${label}: data de término inválida.`);
    if (validIsoDate(raw.startsOn) && validIsoDate(raw.endsOn) && raw.endsOn < raw.startsOn) {
      errors.push(`${label}: o término é anterior ao início.`);
    }
    if (raw.periodicity !== undefined && !COMPOSITION_PERIODICITIES.includes(raw.periodicity)) errors.push(`${label}: periodicidade inválida.`);
    if (raw.kind === "subscription") {
      if (!raw.periodicity || raw.periodicity === "single") errors.push(`${label}: a assinatura precisa de periodicidade mensal, trimestral, semestral ou anual.`);
      if (raw.subscriptionServiceType !== undefined && raw.subscriptionServiceType !== "impresso" && raw.subscriptionServiceType !== "digital") errors.push(`${label}: tipo de assinatura inválido.`);
      if (raw.copies !== undefined && (!Number.isInteger(raw.copies) || raw.copies < 1 || raw.copies > 10000)) errors.push(`${label}: quantidade de exemplares inválida.`);
    }
    const clip = (value: string | undefined, max: number, field: string): string | undefined => {
      const cleaned = (value ?? "").replace(/[ \t]+/g, " ").trim();
      if (cleaned.length > max) errors.push(`${label}: ${field} acima de ${max} caracteres.`);
      return cleaned || undefined;
    };
    return {
      kind: raw.kind,
      productId: raw.productId || undefined,
      title,
      channel: raw.channel?.trim() || undefined,
      description: clip(raw.description, 1000, "descrição"),
      quantity: raw.quantity,
      listUnitPrice: raw.listUnitPrice,
      negotiatedUnitPrice: raw.negotiatedUnitPrice,
      negotiationReason: reason || undefined,
      startsOn: raw.startsOn,
      endsOn: raw.endsOn,
      periodicity: raw.periodicity,
      subscriptionServiceType: raw.kind === "subscription" ? raw.subscriptionServiceType ?? "impresso" : undefined,
      copies: raw.kind === "subscription" ? raw.copies : undefined,
      deliveryNote: clip(raw.deliveryNote, 500, "entrega/veiculação"),
      renewalNote: clip(raw.renewalNote, 500, "renovação"),
      terminationNote: clip(raw.terminationNote, 500, "encerramento"),
    };
  });
  return errors.length ? { ok: false, errors } : { ok: true, services };
}

function quantityText(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toLocaleString("pt-BR");
}

/**
 * "2. SERVIÇOS CONTRATADOS" com uma cláusula por serviço (2.1, 2.2…), cada
 * uma com descrição, quantidade, valor de tabela × negociado, periodicidade,
 * vigência, entrega, renovação e encerramento PRÓPRIOS. Acaba com a cláusula
 * de independência: cancelar/encerrar um serviço não cancela os demais.
 */
function serviceDetailLines(service: CompositionServiceInput, noun: string, rental: boolean, defaultRenewal?: string): string[] {
  const totals = computeServiceTotals(service);
  // O total fixado na venda prevalece; o unitário é informativo quando a divisão não é exata.
  const unitIsExact = roundMoney(service.negotiatedUnitPrice * service.quantity) === totals.negotiatedTotal;
  return [
    ...(service.description ? [`Descrição: ${service.description}`] : []),
    `Quantidade: ${quantityText(service.quantity)}`,
    totals.isNegotiated
      ? `Valor unitário de tabela: ${formatMoney(service.listUnitPrice)} · Valor unitário negociado: ${formatMoney(service.negotiatedUnitPrice)}`
      : `Valor unitário: ${formatMoney(service.negotiatedUnitPrice)}`,
    `Valor total deste ${noun}: ${formatMoney(totals.negotiatedTotal)}${totals.isNegotiated ? ` (valor de tabela ${formatMoney(totals.listTotal)}; ${totals.adjustmentAmount >= 0 ? "desconto" : "acréscimo"} negociado de ${formatMoney(Math.abs(totals.adjustmentAmount))})` : ""}${unitIsExact ? "" : "; o valor total prevalece sobre o unitário arredondado"}`,
    ...(service.periodicity ? [`Periodicidade: ${PERIODICITY_LABELS[service.periodicity]}`] : []),
    `${rental ? "Período de locação" : "Vigência"}: ${formatDateBr(service.startsOn)} a ${formatDateBr(service.endsOn)}`,
    ...deliveryLines(service, rental),
    ...(service.recurrenceLabel ? [service.recurrenceLabel] : []),
    ...(service.parameterLines ?? []),
    `Renovação: ${renewalLine(service, defaultRenewal)}`,
    `Encerramento: ${terminationLine(service, rental, defaultRenewal)}`,
  ];
}

/**
 * Contratação COMBINADA (03/12/2026): cláusula 2 enxuta — uma linha por serviço com modalidade, valor e período — e as
 * condições completas de cada serviço no Anexo Operacional (`buildServiceAnnex`), sem repetir os dados nos dois lugares.
 */
export function buildServiceSummaryClauses(services: CompositionServiceInput[], options?: { rental?: boolean }): string {
  const rental = options?.rental === true;
  const lines = services.map((service, index) => {
    const totals = computeServiceTotals(service);
    const channel = service.channel ? channelLabel(service.channel) : SERVICE_KIND_LABELS[service.kind];
    return `2.${index + 1} ${service.title} (${channel}): valor total ${formatMoney(totals.negotiatedTotal)}; ${rental ? "período de locação" : "vigência"} de ${formatDateBr(service.startsOn)} a ${formatDateBr(service.endsOn)}. Condições completas no item ${index + 1} do Anexo Operacional.`;
  });
  const totals = compositionTotals(services);
  return [
    rental ? "2. EQUIPAMENTOS LOCADOS" : "2. SERVIÇOS CONTRATADOS",
    lines.join("\n"),
    `2.${services.length + 1} Valor total ${rental ? "da locação" : "dos serviços"}: ${formatMoney(totals.negotiatedTotal)}.`,
    `2.${services.length + 2} Cada ${rental ? "item tem período" : "serviço tem vigência"}, valor e encerramento próprios. O ${rental ? "encerramento da locação de um item não encerra a dos demais" : "cancelamento ou o encerramento de um serviço não cancela os demais automaticamente"}; alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.`,
  ].join("\n\n");
}

/** Corpo do Anexo Operacional da contratação combinada: as condições completas de cada serviço, uma única vez. */
export function buildServiceAnnex(services: CompositionServiceInput[], options?: { defaultRenewal?: string; rental?: boolean; reference?: string }): string {
  const rental = options?.rental === true;
  const noun = rental ? "item" : "serviço";
  return [
    ...(options?.reference ? [`Venda nº ${options.reference}`] : []),
    ...services.map((service, index) => {
      const channel = service.channel ? channelLabel(service.channel) : SERVICE_KIND_LABELS[service.kind];
      return [`ITEM ${index + 1} — ${service.title.toUpperCase()}`, `Modalidade: ${channel}`, ...serviceDetailLines(service, noun, rental, options?.defaultRenewal)].join("\n");
    }),
  ].join("\n\n");
}

export function buildNumberedServiceClauses(
  services: CompositionServiceInput[],
  options?: {
    defaultRenewal?: string; /** Locação: vocabulário próprio (item locado, LOCADORA/LOCATÁRIO). */ rental?: boolean;
    /** Modelos sem Anexo: serviço único sem as linhas de total geral e de independência (já constam em outras cláusulas). */
    compactSingle?: boolean;
  },
): string {
  const rental = options?.rental === true;
  const noun = rental ? "item" : "serviço";
  const blocks = services.map((service, index) => {
    const totals = computeServiceTotals(service);
    const channel = service.channel ? channelLabel(service.channel) : SERVICE_KIND_LABELS[service.kind];
    // O total fixado na venda prevalece; o unitário é informativo quando a divisão não é exata.
    const unitIsExact = roundMoney(service.negotiatedUnitPrice * service.quantity) === totals.negotiatedTotal;
    const lines = [
      `2.${index + 1} ${service.title} — ${channel}`,
      ...(service.description ? [`Descrição: ${service.description}`] : []),
      ...(service.kind === "subscription"
        ? [`Tipo de assinatura: ${service.subscriptionServiceType === "digital" ? "Digital" : `Impressa${service.copies ? ` (${service.copies} exemplar${service.copies > 1 ? "es" : ""})` : ""}`}`]
        : []),
      `Quantidade: ${quantityText(service.quantity)}`,
      totals.isNegotiated
        ? `Valor unitário de tabela: ${formatMoney(service.listUnitPrice)} · Valor unitário negociado: ${formatMoney(service.negotiatedUnitPrice)}`
        : `Valor unitário: ${formatMoney(service.negotiatedUnitPrice)}`,
      `Valor total deste ${noun}: ${formatMoney(totals.negotiatedTotal)}${totals.isNegotiated ? ` (valor de tabela ${formatMoney(totals.listTotal)}; ${totals.adjustmentAmount >= 0 ? "desconto" : "acréscimo"} negociado de ${formatMoney(Math.abs(totals.adjustmentAmount))})` : ""}${unitIsExact ? "" : "; o valor total prevalece sobre o unitário arredondado"}`,
      // A justificativa do valor negociado é informação INTERNA (auditoria e notas da proposta): não vai ao contrato.
      ...(service.periodicity ? [`Periodicidade: ${PERIODICITY_LABELS[service.periodicity]}`] : []),
      `${rental ? "Período de locação" : "Vigência"}: ${formatDateBr(service.startsOn)} a ${formatDateBr(service.endsOn)}`,
      // Versões anteriores (v1/v2): mesma linha única de entrega de antes (documentos idênticos aos já emitidos).
      ...(options?.compactSingle
        ? deliveryLines(service, rental)
        : [rental
          ? `Entrega e uso: ${service.deliveryNote ?? "Conforme as cláusulas de entrega, retirada e logística deste contrato."}`
          : `Entrega/veiculação: ${service.deliveryNote ?? "Conforme especificação deste serviço."}`]),
      ...(service.recurrenceLabel ? [service.recurrenceLabel] : []),
      ...(service.parameterLines ?? []),
      `Renovação: ${renewalLine(service, options?.defaultRenewal)}`,
      `Encerramento: ${terminationLine(service, rental, options?.defaultRenewal)}`,
    ];
    return lines.join("\n");
  });
  const totals = compositionTotals(services);
  // Documento de serviço único (modelos sem Anexo, 03/12/2026): o total já está no próprio serviço e na cláusula de
  // preço; a independência entre serviços consta da cláusula de cancelamento. Nada é repetido.
  if (options?.compactSingle && services.length === 1) {
    return [rental ? "2. EQUIPAMENTO LOCADO" : "2. SERVIÇO CONTRATADO", ...blocks].join("\n\n");
  }
  return [
    rental ? "2. EQUIPAMENTOS LOCADOS" : "2. SERVIÇOS CONTRATADOS",
    ...blocks,
    `2.${services.length + 1} Valor total ${rental ? "da locação" : "dos serviços"}: ${formatMoney(totals.negotiatedTotal)}.`,
    rental
      ? `2.${services.length + 2} Cada item acima tem período, valor e encerramento próprios. O encerramento da locação de um item não encerra a dos demais; alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.`
      : `2.${services.length + 2} Cada serviço acima tem vigência, valor e encerramento próprios. O cancelamento ou o encerramento de um serviço não cancela os demais automaticamente; alterações após a assinatura dependem de aditivo escrito e assinado pelas partes.`,
  ].join("\n\n");
}

/** Snapshot de um serviço da venda/contratação (commercial_contract_services) — só os campos usados nas cláusulas. */
export interface SaleServiceSnapshotInput {
  service_title: string;
  service_channel: string;
  source_snapshot: Record<string, unknown>;
  starts_on: string | null;
  ends_on: string | null;
  service_location: string | null;
  service_scope: string | null;
  execution_conditions: string | null;
  /** Parâmetros estruturados (painel LED). Ausente em consultas antigas. */
  service_parameters?: unknown;
  /** Natureza explícita do serviço (obrigatória antes da revisão) e chave de renovação automática do serviço. */
  service_recurrence?: "recurring" | "single" | null;
  auto_renewal_enabled?: boolean | null;
}

/**
 * Converte os serviços já congelados da venda em serviços da composição, para
 * numerar as cláusulas 2.x do documento OFICIAL com os MESMOS valores do
 * snapshot (preço original = unitPrice, negociado = total ÷ quantidade).
 * Nunca recalcula nem altera o snapshot; dado ausente vira texto explícito.
 */
export function servicesFromSaleSnapshots(entries: SaleServiceSnapshotInput[]): CompositionServiceInput[] {
  return entries.map((entry) => {
    const snapshot = entry.source_snapshot ?? {};
    const quantity = typeof snapshot.quantity === "number" && snapshot.quantity > 0 ? snapshot.quantity : 1;
    const unitPrice = typeof snapshot.unitPrice === "number" && Number.isFinite(snapshot.unitPrice) ? snapshot.unitPrice : 0;
    const total = typeof snapshot.totalAmount === "number" && Number.isFinite(snapshot.totalAmount) ? snapshot.totalAmount : unitPrice * quantity;
    const negotiatedUnit = roundMoney(total / quantity);
    // Itens da montagem de contratação guardam a tabela em listUnitPrice (unitPrice = negociado); antigos: unitPrice = tabela.
    const listPrice = typeof snapshot.listUnitPrice === "number" && Number.isFinite(snapshot.listUnitPrice) ? snapshot.listUnitPrice : unitPrice;
    const delivery = [entry.service_location ? `Local: ${entry.service_location}` : "", entry.execution_conditions ?? ""].filter(Boolean).join(". ");
    return {
      kind: "catalog",
      title: entry.service_title,
      channel: entry.service_channel,
      description: entry.service_scope ?? undefined,
      quantity,
      listUnitPrice: listPrice,
      negotiatedUnitPrice: negotiatedUnit,
      negotiatedTotal: roundMoney(total),
      negotiationReason: roundMoney(listPrice) !== negotiatedUnit
        ? (typeof snapshot.negotiationReason === "string" && snapshot.negotiationReason.trim() ? snapshot.negotiationReason.trim() : "Valor conforme proposta aprovada.")
        : undefined,
      startsOn: entry.starts_on ?? "",
      endsOn: entry.ends_on ?? "",
      deliveryNote: delivery || undefined,
      // Usados somente pelas versões simplificadas (linhas próprias); v1/v2 continuam com `deliveryNote`.
      location: entry.service_location?.trim() || "",
      additionalConditions: entry.execution_conditions?.trim() || "",
      ...(entry.service_channel === "led_panel"
        ? (() => {
            const led = readLedParameters(entry.service_parameters);
            // Sem parâmetros válidos: linha explícita de pendência (a emissão já é bloqueada antes); nunca inventa dado.
            return { parameterLines: led ? ledParameterLines(led, entry.service_location) : ["Parâmetros de veiculação do painel: PENDENTE"] };
          })()
        : {}),
      recurring: serviceRenewsAutomatically(entry.service_channel, snapshot.periodicity, entry.service_recurrence, entry.auto_renewal_enabled),
      ...(entry.service_recurrence === "recurring" || entry.service_recurrence === "single"
        ? { recurrenceLabel: entry.service_recurrence === "recurring"
          ? `Natureza do serviço: recorrente${entry.auto_renewal_enabled === false ? " (renovação automática desativada para este serviço)" : ""}`
          : "Natureza do serviço: veiculação única" }
        : {}),
    } satisfies CompositionServiceInput;
  });
}

export interface NegotiationRecordEntry {
  title: string;
  kind: CompositionServiceKind;
  productId?: string;
  quantity: number;
  listUnitPrice: number;
  negotiatedUnitPrice: number;
  adjustmentAmount: number;
  adjustmentPercent: number;
  reason?: string;
}

/** Só os itens com valor diferente da tabela — histórico de negociação (auditoria + notas internas da proposta). */
export function buildNegotiationRecord(services: CompositionServiceInput[]): NegotiationRecordEntry[] {
  return services
    .map((service) => ({ service, totals: computeServiceTotals(service) }))
    .filter(({ totals }) => totals.isNegotiated)
    .map(({ service, totals }) => ({
      title: service.title,
      kind: service.kind,
      productId: service.productId,
      quantity: service.quantity,
      listUnitPrice: service.listUnitPrice,
      negotiatedUnitPrice: service.negotiatedUnitPrice,
      adjustmentAmount: totals.adjustmentAmount,
      adjustmentPercent: totals.adjustmentPercent,
      reason: service.negotiationReason,
    }));
}

export function formatNegotiationNote(entries: NegotiationRecordEntry[], actorName: string, atIso: string): string {
  if (entries.length === 0) return "";
  const at = new Date(atIso).toLocaleString("pt-BR");
  return [
    `Valores negociados na montagem da contratação — por ${actorName} em ${at}:`,
    ...entries.map(
      (entry) =>
        `- ${entry.title}: tabela ${formatMoney(entry.listUnitPrice)} → negociado ${formatMoney(entry.negotiatedUnitPrice)} (x${quantityText(entry.quantity)}; ${entry.adjustmentAmount >= 0 ? "desconto" : "acréscimo"} negociado de ${formatMoney(Math.abs(entry.adjustmentAmount))}, ${Math.abs(entry.adjustmentPercent).toLocaleString("pt-BR")}%). Justificativa: ${entry.reason ?? "—"}`,
    ),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Modelo × marcação visível
// ---------------------------------------------------------------------------

export const CONFERENCE_BANNER = "MINUTA PARA CONFERÊNCIA — NÃO ASSINAR";

export type CompositionTemplateCheck =
  | { ok: true; marking: string; stage: "test" | "production" }
  | { ok: false; reason: string };

/**
 * Quais modelos podem gerar minuta aqui: só de TEXTO (documento fixo não
 * mescla variáveis), da modalidade escolhida e já habilitados para teste ou
 * em produção. Rascunho nunca gera. Minuta de modelo em teste leva a marca
 * "MINUTA DE TESTE — SEM EFEITO CONTRATUAL"; de modelo em produção, "MINUTA
 * PARA CONFERÊNCIA — NÃO ASSINAR". Nenhum modelo é ativado por gerar minuta.
 */
export function checkTemplateForComposition(template: ContractTemplate, modality: ContractTemplateModality): CompositionTemplateCheck {
  if (template.modality !== modality) {
    return { ok: false, reason: template.modality ? "Modalidade diferente da escolhida." : "Modalidade não definida no modelo." };
  }
  if (template.documentMode !== "text") {
    return { ok: false, reason: "Documento fixo em PDF não mescla variáveis — abra o PDF do modelo em Configurações." };
  }
  const stage = contractTemplateStage(template);
  if (stage === "draft") {
    return { ok: false, reason: "Rascunho: habilite o modelo para teste antes de gerar minuta." };
  }
  return { ok: true, stage, marking: stage === "test" ? CONTRACT_TEMPLATE_TEST_BANNER : CONFERENCE_BANNER };
}

// ---------------------------------------------------------------------------
// Renderização segura do modelo
// ---------------------------------------------------------------------------

export interface RenderedComposition {
  text: string;
  /** Campos que ficaram sem valor — aparecem como [PENDENTE: campo] no texto. */
  pendencies: string[];
  /** Avisos não bloqueantes (ex.: cláusulas 2.x acrescentadas ao final). */
  notices: string[];
}

/**
 * Troca literal de `{{chave}}` (nunca avalia expressão). Campo ausente/vazio
 * vira `[PENDENTE: rótulo]` e entra em `pendencies`. Se o modelo não usa
 * `{{servicos.clausulas}}`/`{{servicos.resumo}}`, o bloco 2.x é acrescentado
 * ao final (com aviso) — a minuta sempre discrimina os serviços.
 */
export function renderCompositionContent(input: {
  content: string;
  values: Record<string, string>;
  labels?: Record<string, string>;
  clausesText: string;
}): RenderedComposition {
  const pendencies = new Set<string>();
  const notices: string[] = [];
  const usesClauses = /\{\{\s*servicos\.(clausulas|resumo)\s*\}\}/.test(input.content);
  let content = input.content;
  if (!usesClauses) {
    content = `${content.trimEnd()}\n\n{{servicos.clausulas}}`;
    notices.push('O modelo não usa {{servicos.clausulas}}: o bloco "2. SERVIÇOS CONTRATADOS" foi acrescentado ao final da minuta.');
  }
  const values: Record<string, string> = { ...input.values, "servicos.clausulas": input.clausesText, "servicos.resumo": input.clausesText };
  const rendered = content.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    const value = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : undefined;
    if (typeof value === "string" && value.trim()) return value.trim();
    const label = input.labels?.[key] ?? key;
    pendencies.add(label);
    return `[PENDENTE: ${label}]`;
  });
  if (rendered.includes("{{") || rendered.includes("}}") || rendered.includes("{%") || rendered.includes("%}")) {
    pendencies.add("marcadores inválidos no modelo");
  }
  return { text: rendered, pendencies: [...pendencies], notices };
}

/** Texto do corpo do PDF: avisos de pendência no topo (visíveis) + conteúdo. */
export function composeDocumentText(rendered: RenderedComposition, marking: string): string {
  const header = [marking, "Documento gerado para conferência; não constitui contrato celebrado."];
  if (rendered.pendencies.length > 0) {
    header.push(`PENDÊNCIAS (${rendered.pendencies.length}): ${rendered.pendencies.join("; ")}.`);
  }
  return [header.join("\n"), rendered.text].join("\n\n");
}
