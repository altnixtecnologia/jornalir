import type { ClientKind, NfseDraft, NfseFiscalSnapshot, NfseTomadorSnapshot } from "@ir/types";
import { isValidCnpj, isValidCpf } from "../clientes/client-validation";
import { DraftValidationError, type DraftChanges, type DraftListQuery, type DraftRepository, type NewDraftRecord } from "./draft-repository";

export class DraftNotFoundError extends Error {
  constructor(id: string) {
    super(`Rascunho de NFS-e não encontrado: ${id}`);
  }
}

export interface DraftInput {
  clientId: string;
  tomador: NfseTomadorSnapshot;
  serviceProfileId?: string;
  fiscal: NfseFiscalSnapshot;
  competencyDate: string;
  serviceValue: number;
  serviceDescription: string;
  fiscalObservation?: string;
  purchaseOrderNumber?: string;
  notes?: string;
  /** Preenchidos só quando o rascunho nasce de uma origem externa (ex.: venda comercial) — ver NfseDraftOrigin. */
  originSystem?: string;
  originType?: string;
  originRecordId?: string;
  commercialSaleId?: string;
}

/** Já existe um rascunho para esta origem — nunca dois pra MESMA origem sem confirmação explícita (índice único parcial em origin_system+origin_type+origin_record_id). */
export class DraftDuplicateOriginError extends Error {
  constructor() {
    super("Já existe um rascunho de NFS-e para esta origem.");
  }
}

export interface DraftValidationResult {
  readyForFutureTransmission: boolean;
  missingFields: string[];
  /** Avisos que NÃO bloqueiam a emissão (ex.: código IBGE do município do tomador ausente). */
  warnings?: string[];
}

/** IM do tomador na DPS: letras/dígitos sem pontuação, 1 a 15 caracteres (TSInscMun). `undefined` = sem IM. */
export function normalizeTomadorMunicipalRegistration(value: string | undefined | null): string | undefined {
  const core = (value ?? "").replace(/[^0-9A-Za-z]/g, "");
  return core ? core.toUpperCase() : undefined;
}

function trimOrUndefined(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * A NFS-e usa valor com duas casas decimais no XML. Nunca deixar
 * um rascunho com 0,001 virar 0,00 na DPS por arredondamento.
 * O teto técnico evita perder precisão em centavos no Number do JS.
 */
export function isValidNfseServiceValue(value: number): boolean {
  return Number.isFinite(value) &&
    value > 0 &&
    Number.isSafeInteger(Math.round(value * 100)) &&
    Number(value.toFixed(2)) === value;
}

/**
 * Entrada para teclado mobile (pt-BR) e integração interna:
 * 1234,56 / 1234.56 / 1.234,56 / 1234. NÃO aceita valor
 * ambíguo "1.234" (centavos vs. milhar), formato misturado
 * ou mais de duas casas. Falha fechada com NaN.
 */
export function parseNfseServiceValue(raw: string): number {
  if (typeof raw !== "string") return Number.NaN;
  const value = raw.trim();
  const plain = /^\d+(?:[.,]\d{1,2})?$/.test(value);
  const brWithGrouping = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(value);
  if (!plain && !brWithGrouping) return Number.NaN;
  const normalized = brWithGrouping ? value.replace(/\./g, "").replace(",", ".") : value.replace(",", ".");
  const parsed = Number(normalized);
  return isValidNfseServiceValue(parsed) ? parsed : Number.NaN;
}

/** Data civil completa e real (incluindo 29/02 de ano bissexto),
 * sem inventar limite retroativo/futuro que depende do município. */
export function isValidNfseCompetencyDate(value: string | undefined): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

function normalize(input: DraftInput): NewDraftRecord {
  return {
    clientId: input.clientId,
    tomador: { ...input.tomador, name: input.tomador.name.trim() },
    serviceProfileId: trimOrUndefined(input.serviceProfileId),
    fiscal: { ...input.fiscal },
    competencyDate: input.competencyDate,
    serviceValue: input.serviceValue,
    serviceDescription: input.serviceDescription.trim(),
    // String vazia é um snapshot válido: permite remover o padrão no
    // rascunho sem que o repositório ignore o UPDATE e restaure valor antigo.
    fiscalObservation: input.fiscalObservation?.trim() ?? "",
    purchaseOrderNumber: input.purchaseOrderNumber?.trim() ?? "",
    notes: trimOrUndefined(input.notes),
    status: "draft",
    originSystem: trimOrUndefined(input.originSystem),
    originType: trimOrUndefined(input.originType),
    originRecordId: trimOrUndefined(input.originRecordId),
    commercialSaleId: trimOrUndefined(input.commercialSaleId),
  };
}

function assertValid(record: Pick<NewDraftRecord, "clientId" | "competencyDate" | "serviceValue" | "serviceDescription" | "fiscalObservation" | "purchaseOrderNumber">): void {
  if ((record.fiscalObservation?.length ?? 0) > 2000) throw new DraftValidationError("Observações fiscais excedem o limite oficial de 2.000 caracteres.");
  if ((record.purchaseOrderNumber?.length ?? 0) > 60) throw new DraftValidationError("Ordem de compra/pedido excede o limite oficial de 60 caracteres.");
  if (!record.clientId) throw new DraftValidationError("Selecione o cliente/tomador.");
  if (!isValidNfseCompetencyDate(record.competencyDate)) throw new DraftValidationError("Informe uma competência válida no calendário (AAAA-MM-DD).");
  if (!isValidNfseServiceValue(record.serviceValue)) throw new DraftValidationError("Valor do serviço inválido: informe reais e centavos, maior que zero e com no máximo duas casas decimais.");
  if (!record.serviceDescription) throw new DraftValidationError("Informe a descrição do serviço.");
}

/**
 * Validação INTERNA de pré-emissão (Parte 1, item 10) — nunca declara
 * o rascunho "fiscalmente válido perante a Receita/Governo". Só
 * confirma que os dados mínimos pra uma futura transmissão (Parte 2)
 * estão preenchidos. CPF/CNPJ validados com os MESMOS utilitários já
 * usados em Clientes (isValidCpf/isValidCnpj) — nunca reimplementados.
 */
/** Código IBGE da UF (2 primeiros dígitos do código do município). */
const IBGE_UF_CODES: Record<string, string> = {
  RO: "11", AC: "12", AM: "13", RR: "14", PA: "15", AP: "16", TO: "17", MA: "21", PI: "22", CE: "23", RN: "24", PB: "25",
  PE: "26", AL: "27", SE: "28", BA: "29", MG: "31", ES: "32", RJ: "33", SP: "35", PR: "41", SC: "42", RS: "43",
  MS: "50", MT: "51", GO: "52", DF: "53",
};

/** Motivo pelo qual o código IBGE do município do tomador não serve, ou undefined quando está válido. */
export function tomadorIbgeProblem(code: string | undefined, state: string | undefined): string | undefined {
  const value = (code ?? "").trim();
  if (!value) return "ausente";
  if (!/^[0-9]{7}$/.test(value)) return "inválido (deve ter 7 dígitos)";
  const uf = IBGE_UF_CODES[(state ?? "").trim().toUpperCase()];
  if (uf && !value.startsWith(uf)) return "não corresponde à UF do tomador";
  return undefined;
}

export function validateNfseDraft(input: {
  clientId?: string;
  tomadorKind?: ClientKind;
  tomadorName?: string;
  tomadorCpf?: string;
  tomadorCnpj?: string;
  tomadorCity?: string;
  tomadorState?: string;
  tomadorIbgeCode?: string;
  /**
   * true só quando o leiaute em uso exige o IBGE do tomador (ver NFSE_TOMADOR_IBGE_REQUIRED_BY_LAYOUT, hoje false):
   * código ausente ou inválido (7 dígitos, prefixo coerente com a UF) passa a BLOQUEAR. Caso contrário vira só aviso.
   */
  requireTomadorIbge?: boolean;
  tomadorMunicipalRegistration?: string;
  tomadorEmail?: string;
  serviceProfileId?: string;
  cTribNac?: string;
  competencyDate?: string;
  serviceValue?: number;
  serviceDescription?: string;
  issuerConfigured: boolean;
}): DraftValidationResult {
  const missing: string[] = [];

  if (!input.clientId) missing.push("Cliente");
  if (!input.tomadorName || !input.tomadorName.trim()) missing.push("Nome/razão social do tomador");

  if (input.tomadorKind === "individual") {
    if (!isValidCpf(input.tomadorCpf)) missing.push("CPF do tomador válido");
  } else if (input.tomadorKind === "company") {
    if (!isValidCnpj(input.tomadorCnpj)) missing.push("CNPJ do tomador válido");
  } else {
    missing.push("Tipo de tomador (pessoa física/jurídica)");
  }

  if (!input.tomadorCity || !input.tomadorCity.trim()) missing.push("Município do tomador");
  if (!input.tomadorState || !input.tomadorState.trim()) missing.push("UF do tomador");
  // Dados fiscais do cadastro que vão para a DPS: o XSD recusa IM com mais de 15 caracteres e e-mail com mais de 80.
  const im = normalizeTomadorMunicipalRegistration(input.tomadorMunicipalRegistration);
  if (im && im.length > 15) missing.push("Inscrição municipal do tomador (no máximo 15 caracteres)");
  if (input.tomadorEmail && input.tomadorEmail.trim().length > 80) missing.push("E-mail do tomador (no máximo 80 caracteres)");
  const warnings: string[] = [];
  if (input.tomadorIbgeCode !== undefined || input.requireTomadorIbge) {
    const ibgeProblem = tomadorIbgeProblem(input.tomadorIbgeCode, input.tomadorState);
    if (ibgeProblem) {
      if (input.requireTomadorIbge) missing.push(`Código IBGE do município do tomador (${ibgeProblem}); atualize o CEP/município no cadastro do cliente`);
      else warnings.push(`Código IBGE do município do tomador ${ibgeProblem}. Não bloqueia a nota no leiaute atual; o sistema completa o código pelo CEP ou pelo município/UF do cadastro`);
    }
  }
  if (!input.serviceProfileId) missing.push("Perfil de serviço");
  if (!input.cTribNac || !input.cTribNac.trim()) missing.push("Código de tributação nacional (cTribNac)");
  if (!isValidNfseCompetencyDate(input.competencyDate)) missing.push("Competência (data válida)");
  if (input.serviceValue === undefined || !isValidNfseServiceValue(input.serviceValue)) {
    missing.push("Valor do serviço (maior que zero e no máximo duas casas decimais)");
  }
  if (!input.serviceDescription || !input.serviceDescription.trim()) missing.push("Descrição do serviço");
  if (!input.issuerConfigured) missing.push("Configuração fiscal do prestador");

  return { readyForFutureTransmission: missing.length === 0, missingFields: missing, ...(warnings.length ? { warnings } : {}) };
}

/**
 * Rascunhos de NFS-e (Parte 1, item 8/9) — a NFS-e é independente de
 * Contrato/Assinatura/Financeiro (ver docs/NFSE-NACIONAL-ARQUITETURA.md).
 * `tomador`/`fiscal` são sempre SNAPSHOTS (ver buildTomadorSnapshotFromClient/
 * buildFiscalSnapshotFromServiceProfile em @ir/types) — editar um
 * rascunho aqui NUNCA altera o Client/NfseServiceProfile de origem;
 * só uma ação explícita de sincronização (fora deste service, ver
 * composition/actions) escreve de volta no cadastro mestre. Status
 * nesta fase é sempre "draft" — nenhum estado de autorização inventado.
 */
export class DraftService {
  constructor(private readonly drafts: DraftRepository) {}

  list(query?: DraftListQuery): Promise<NfseDraft[]> {
    return this.drafts.list(query);
  }

  async getById(id: string): Promise<NfseDraft> {
    const draft = await this.drafts.getById(id);
    if (!draft) throw new DraftNotFoundError(id);
    return draft;
  }

  /** Rascunho já existente para esta origem, se houver (ex.: tela de detalhe da venda comercial decidindo entre "Criar rascunho" e "Abrir NFS-e"). */
  getByOrigin(originSystem: string, originType: string, originRecordId: string): Promise<NfseDraft | null> {
    return this.drafts.findByOrigin(originSystem, originType, originRecordId);
  }

  register(input: DraftInput): Promise<NfseDraft> {
    const record = normalize(input);
    assertValid(record);
    return this.drafts.create(record);
  }

  /**
   * Criação a partir de uma origem externa (Fase 5 — ex.: "Criar
   * rascunho de NFS-e" na venda comercial) — pré-checa
   * (findByOrigin) ANTES de criar, e o índice único parcial do banco
   * continua sendo a proteção autoritativa mesmo numa corrida rara
   * (mesmo desenho de registerFromSubscription/registerFromCommercialSale).
   */
  async registerFromOrigin(input: DraftInput): Promise<NfseDraft> {
    if (!input.originSystem || !input.originType || !input.originRecordId) {
      throw new DraftValidationError("registerFromOrigin exige originSystem, originType e originRecordId.");
    }
    const existing = await this.drafts.findByOrigin(input.originSystem, input.originType, input.originRecordId);
    if (existing) throw new DraftDuplicateOriginError();

    const record = normalize(input);
    assertValid(record);
    try {
      return await this.drafts.create(record);
    } catch (error) {
      if (error instanceof Error && error.message.includes("nfse_drafts_origin_unique")) throw new DraftDuplicateOriginError();
      throw error;
    }
  }

  async update(id: string, input: DraftInput): Promise<NfseDraft> {
    await this.getById(id);
    const record = normalize(input);
    assertValid(record);
    return this.drafts.update(id, record);
  }

  async validate(id: string, issuerConfigured: boolean): Promise<DraftValidationResult> {
    const draft = await this.getById(id);
    return validateNfseDraft({
      clientId: draft.clientId,
      tomadorKind: draft.tomador.kind,
      tomadorName: draft.tomador.name,
      tomadorCpf: draft.tomador.cpf,
      tomadorCnpj: draft.tomador.cnpj,
      tomadorCity: draft.tomador.city,
      tomadorState: draft.tomador.state,
      tomadorIbgeCode: draft.tomador.ibgeCode ?? "",
      tomadorMunicipalRegistration: draft.tomador.municipalRegistration,
      tomadorEmail: draft.tomador.email,
      serviceProfileId: draft.serviceProfileId,
      cTribNac: draft.fiscal.cTribNac,
      competencyDate: draft.competencyDate,
      serviceValue: draft.serviceValue,
      serviceDescription: draft.serviceDescription,
      issuerConfigured,
    });
  }
}
