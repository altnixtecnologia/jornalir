import { ledParameterLines, validateLedParameters } from "./ledPanelParameters";
/** Prévia de conferência comercial: NÃO constitui minuta jurídica final. */
export interface CommercialServiceForPreview {
  item_ordinal: number;
  service_title: string;
  service_channel: string;
  source_snapshot: Record<string, unknown>;
  starts_on: string | null;
  ends_on: string | null;
  service_location: string | null;
  service_scope: string | null;
  execution_conditions: string | null;
  service_parameters?: unknown;
  service_recurrence?: "recurring" | "single" | null;
  auto_renewal_enabled?: boolean | null;
}
export interface CommercialPreviewInput {
  reference: string;
  clientName: string;
  amount: number;
  mode: "combined" | "separate";
  services: CommercialServiceForPreview[];
}
export interface CommercialPreviewDocument {
  title: string;
  text: string;
}
export interface CommercialPreviewResult {
  documents: CommercialPreviewDocument[];
  missing: string[];
}
function normal(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function money(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "NÃO INFORMADO NA VENDA";
}
function date(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "PENDENTE";
  const [year, month, day] = value.split("-");
  return day + "/" + month + "/" + year;
}
/** Rótulos para o cliente (o código interno do canal nunca aparece no documento). */
const CHANNEL_TEXT: Record<string, string> = {
  newspaper: "Publicidade no jornal impresso",
  website: "Publicidade no site",
  led_panel: "Publicidade em painel LED",
  equipment_rental: "Locação de equipamento",
  social_media: "Publicidade em redes sociais",
  package: "Pacote de serviços",
  other: "Outro serviço",
};
const DRAFT_NOTICE =
  "MINUTA DE CONFERÊNCIA — SEM VALIDADE CONTRATUAL. NÃO ASSINAR.\n" +
  "Cláusulas jurídicas, responsabilidades, rescisão, multa, foro e aceite " +
  "devem ser aprovados e inseridos no modelo jurídico versionado antes da emissão.";

export function buildCommercialContractPreview(input: CommercialPreviewInput, options: { forLegalInstrument?: boolean } = {}): CommercialPreviewResult {
  const missing: string[] = [];
  if (!normal(input.reference)) missing.push("Referência da venda");
  if (!normal(input.clientName)) missing.push("Nome do contratante");
  if (!Number.isFinite(input.amount) || input.amount < 0) missing.push("Valor total da venda");
  if (!Array.isArray(input.services) || input.services.length === 0) {
    return { documents: [], missing: ["Serviços contratados"] };
  }
  if (!["combined", "separate"].includes(input.mode)) throw new Error("Modalidade de documento inválida.");
  const ordered = [...(input.services ?? [])].sort((a, b) => a.item_ordinal - b.item_ordinal);
  const sections = ordered.map((service, i) => {
    const rental = service.service_channel === "equipment_rental";
    const label = (rental ? "Item locado " : "Serviço ") + (i + 1) + " (" + (normal(service.service_title) || "sem título") + ")";
    if (!service.starts_on) missing.push(label + ": início");
    if (!service.ends_on) missing.push(label + ": término");
    if (service.starts_on && service.ends_on && service.ends_on < service.starts_on) missing.push(label + ": término anterior ao início");
    if (!normal(service.service_scope)) missing.push(label + ": objeto/entregas");
    if (["led_panel", "equipment_rental"].includes(service.service_channel) && !normal(service.service_location)) {
      missing.push(label + ": local de prestação");
    }
    if (service.service_recurrence === null) missing.push(label + ": defina se o serviço é recorrente ou de veiculação única");
    let ledLines: string[] = [];
    if (service.service_channel === "led_panel") {
      const led = validateLedParameters(service.service_parameters);
      if (!led.ok) Object.values(led.errors).forEach((message) => missing.push(label + ": " + message));
      else ledLines = ledParameterLines(led.value, service.service_location);
    }
    const itemAmount = service.source_snapshot?.totalAmount;
    if (typeof itemAmount !== "number" || !Number.isFinite(itemAmount) || itemAmount < 0) {
      missing.push(label + ": valor negociado");
    }
    const quantity = service.source_snapshot?.quantity;
    const quantityText = typeof quantity === "number" && Number.isFinite(quantity) ? String(quantity) : "CONFERIR";
    // Somente dados do contrato: sem códigos internos, sem referência a proposta externa e com o MESMO valor da cláusula 2.
    return [
      label.toUpperCase(),
      "Modalidade: " + (CHANNEL_TEXT[service.service_channel] ?? "Outro serviço"),
      "Quantidade: " + quantityText,
      "Valor total negociado: " + money(service.source_snapshot?.totalAmount),
      (rental ? "Período de locação: " : "Período: ") + date(service.starts_on) + " a " + date(service.ends_on),
      // Local é obrigatório (e bloqueia a emissão) no LED e na locação; nos demais, ausência = não se aplica.
      (rental ? "Local de uso/entrega: " : "Local: ") + (normal(service.service_location)
        || (["led_panel", "equipment_rental"].includes(service.service_channel) ? "A CONFIRMAR" : "não se aplica")),
      (rental ? "Descrição do equipamento: " : "Objeto e entregas: ") + (normal(service.service_scope) || "PENDENTE"),
      ...ledLines,
      "Condições adicionais: " + (normal(service.execution_conditions) || "não há"),
    ].join("\n");
  });
  const common = [
    ...(options.forLegalInstrument ? [] : [DRAFT_NOTICE]),
    "Venda: " + (normal(input.reference) || "PENDENTE"),
    (ordered.every((s) => s.service_channel === "equipment_rental") ? "Locatário: " : "Contratante: ") + (normal(input.clientName) || "PENDENTE"),
  ].join("\n");
  const documents = input.mode === "combined"
    ? [{
        title: "Conferência — serviços reunidos",
        text: [common, "Valor TOTAL da venda: " + money(input.amount), ...sections].join("\n\n"),
      }]
    : sections.map((section, i) => ({
        title: "Conferência — " + (ordered[i]?.service_title || "Serviço " + (i + 1)),
        text: [common, section].join("\n\n"),
      }));
  return { documents, missing };
}
