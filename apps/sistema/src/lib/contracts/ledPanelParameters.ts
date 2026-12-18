/**
 * Parâmetros estruturados de veiculação de serviços de painel LED (17/12/2026).
 * Ficam em `commercial_contract_services.service_parameters` (jsonb), editáveis só com o pacote em rascunho e
 * congelados junto com o serviço quando ele segue para revisão jurídica. Alimentam automaticamente a cláusula 2.
 * O LOCAL do painel continua em `service_location` (obrigatório para LED); aqui ficam dimensões e demais dados.
 */
export interface LedPanelParameters {
  insertionSeconds: number;
  frequencyCount: number;
  frequencyUnit: "hour" | "day";
  operatingStart: string;
  operatingEnd: string;
  operatingDays: string;
  panelWidthMeters: number;
  panelHeightMeters: number;
  includedArts: number;
  includedChanges: number;
  maxAdvertisers: number;
}

export type LedParametersValidation =
  | { ok: true; value: LedPanelParameters }
  | { ok: false; errors: Record<string, string> };

export const LED_PARAMETER_FIELDS = [
  "insertionSeconds", "frequencyCount", "frequencyUnit", "operatingStart", "operatingEnd", "operatingDays",
  "panelWidthMeters", "panelHeightMeters", "includedArts", "includedChanges", "maxAdvertisers",
] as const;

const toNumber = (value: unknown): number =>
  typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim().replace(",", ".")) : NaN;
const timeOk = (value: unknown): value is string => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const minutes = (value: string): number => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

export function validateLedParameters(raw: unknown): LedParametersValidation {
  const errors: Record<string, string> = {};
  const source = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const integer = (key: string, min: number, max: number, label: string): number => {
    const value = toNumber(source[key]);
    if (!Number.isInteger(value) || value < min || value > max) {
      errors[key] = `${label}: informe um número inteiro de ${min} a ${max}.`;
      return 0;
    }
    return value;
  };
  const meters = (key: string, label: string): number => {
    const value = toNumber(source[key]);
    if (!Number.isFinite(value) || value <= 0 || value > 100) {
      errors[key] = `${label}: informe um valor em metros maior que 0 e até 100.`;
      return 0;
    }
    return Math.round(value * 100) / 100;
  };
  const insertionSeconds = integer("insertionSeconds", 1, 600, "Duração de cada inserção (segundos)");
  const frequencyCount = integer("frequencyCount", 1, 10000, "Frequência de exibição");
  const frequencyUnit = source.frequencyUnit === "hour" || source.frequencyUnit === "day" ? source.frequencyUnit : "hour";
  if (source.frequencyUnit !== "hour" && source.frequencyUnit !== "day") errors.frequencyUnit = "Frequência: escolha por hora ou por dia.";
  if (!timeOk(source.operatingStart)) errors.operatingStart = "Horário de funcionamento: informe o início (HH:MM).";
  if (!timeOk(source.operatingEnd)) errors.operatingEnd = "Horário de funcionamento: informe o término (HH:MM).";
  if (timeOk(source.operatingStart) && timeOk(source.operatingEnd) && source.operatingStart === source.operatingEnd) {
    errors.operatingEnd = "Horário de funcionamento: início e término não podem ser iguais.";
  }
  const operatingDays = typeof source.operatingDays === "string" ? source.operatingDays.trim().slice(0, 120) : "";
  const panelWidthMeters = meters("panelWidthMeters", "Largura do painel");
  const panelHeightMeters = meters("panelHeightMeters", "Altura do painel");
  const includedArts = integer("includedArts", 0, 1000, "Artes incluídas");
  const includedChanges = integer("includedChanges", 0, 1000, "Trocas incluídas");
  const maxAdvertisers = integer("maxAdvertisers", 1, 1000, "Máximo de anunciantes no ciclo");
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      insertionSeconds, frequencyCount, frequencyUnit,
      operatingStart: source.operatingStart as string, operatingEnd: source.operatingEnd as string, operatingDays,
      panelWidthMeters, panelHeightMeters, includedArts, includedChanges, maxAdvertisers,
    },
  };
}

const decimal = (value: number): string => value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** Linhas da cláusula 2 (texto determinístico: o mesmo parâmetro sempre gera o mesmo texto). */
export function ledParameterLines(params: LedPanelParameters, location?: string | null): string[] {
  const window = `${params.operatingStart.replace(":", "h")} às ${params.operatingEnd.replace(":", "h")}`;
  return [
    `Duração de cada inserção: ${plural(params.insertionSeconds, "segundo", "segundos")}`,
    `Frequência de exibição: ${plural(params.frequencyCount, "inserção", "inserções")} por ${params.frequencyUnit === "hour" ? "hora" : "dia"}`,
    `Horário de funcionamento do painel: ${window}${params.operatingDays ? ` (${params.operatingDays})` : ""}`,
    `Dimensões do painel: ${decimal(params.panelWidthMeters)} m (largura) × ${decimal(params.panelHeightMeters)} m (altura)${location?.trim() ? `; localização: ${location.trim()}` : ""}`,
    `Artes incluídas: ${params.includedArts}; trocas de arte incluídas: ${params.includedChanges}`,
    `Máximo de anunciantes no ciclo de exibição: ${params.maxAdvertisers}`,
  ];
}

/** Lê o jsonb do banco; devolve null quando ausente ou inválido (a emissão trata como pendência, nunca inventa dado). */
export function readLedParameters(raw: unknown): LedPanelParameters | null {
  const result = validateLedParameters(raw);
  return result.ok ? result.value : null;
}
