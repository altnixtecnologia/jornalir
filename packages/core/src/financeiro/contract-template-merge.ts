import type { Client, ClientAddress, ContractTemplateVariable, InstitutionalContract } from "@ir/types";
import { clientDisplayName } from "@ir/types";
export { CONTRACT_TEMPLATE_AUTO_FIELDS } from "@ir/types";

/**
 * Preenchimento automático dos dados do contrato (Item 5, Lote 3,
 * Tarefa 2) — resolve os placeholders "{{chave}}" do modelo a partir
 * do cadastro de clientes e do contrato JÁ EXISTENTES (nunca cria um
 * cadastro paralelo, nunca inventa valor/data/cláusula). Campos
 * variáveis que o modelo exige e que não existem em nenhuma das duas
 * estruturas (ex.: "forma de pagamento") precisam vir de
 * `customValues`, preenchidos pelo operador antes de gerar — se
 * faltar algum obrigatório, `missingRequired` lista exatamente quais,
 * nunca um erro genérico.
 *
 * Substituição é SEMPRE troca literal de texto (`split/join`), nunca
 * `eval`/interpretação de expressão — um modelo nunca pode executar
 * código a partir do seu próprio conteúdo.
 */

function digitsOnly(value: string | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function formatCpf(value: string | undefined): string {
  const digits = digitsOnly(value);
  if (digits.length !== 11) return value?.trim() || "";
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function formatCnpj(value: string | undefined): string {
  const digits = digitsOnly(value);
  if (digits.length !== 14) return value?.trim() || "";
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function formatAddress(address: ClientAddress | undefined): string {
  if (!address) return "";
  const line1 = [address.street, address.number].filter(Boolean).join(", ");
  const line2 = [address.neighborhood, address.city, address.state].filter(Boolean).join(" - ");
  // CEP com máscara no texto do contrato (00000-000), como na qualificação comercial; outro formato segue como cadastrado.
  const digits = (address.zip ?? "").replace(/\D/g, "");
  const zip = address.zip ? `CEP ${digits.length === 8 ? digits.slice(0, 5) + "-" + digits.slice(5) : address.zip}` : "";
  return [line1, address.complement, line2, zip].filter(Boolean).join(", ");
}

function formatCurrency(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(iso: string | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("pt-BR");
}

export interface ResolveTemplateInput {
  content: string;
  variables: ContractTemplateVariable[];
  client: Pick<Client, "kind" | "fullName" | "companyName" | "tradeName" | "cpf" | "cnpj" | "responsibleName" | "phonePrimary" | "whatsapp" | "email" | "address"> & { responsibleCpf?: string };
  contract: Pick<InstitutionalContract, "contractNumber" | "reference" | "object" | "contractedAmount" | "startsAt" | "endsAt">;
  customValues: Record<string, string>;
  generatedAt: Date;
}

export interface ResolveTemplateResult {
  missingRequired: ContractTemplateVariable[];
  resolvedContent: string;
  fieldValues: Record<string, string>;
}

/**
 * Qualificação COMPLETA do contratante (nome, documento, endereço e, se pessoa jurídica, representante legal com
 * CPF). Faltando qualquer dado essencial devolve "" — e o modelo que usa {{cliente.qualificacao}} fica bloqueado
 * (ver `QUALIFICATION_KEY` em resolveTemplateVariables), nunca um contrato com parte incompleta.
 */
export function buildClientQualification(client: ResolveTemplateInput["client"]): string {
  const name = clientDisplayName(client).trim();
  const document = client.kind === "company" ? formatCnpj(client.cnpj) : formatCpf(client.cpf);
  const address = formatAddress(client.address);
  const a = client.address;
  if (!name || !document || !a?.street || !a?.number || !a?.city || !a?.state) return "";
  const parts = [name, `${client.kind === "company" ? "CNPJ" : "CPF"} ${document}`, address];
  if (client.kind === "company") {
    const representative = (client.responsibleName ?? "").trim();
    const representativeCpf = formatCpf(client.responsibleCpf);
    if (!representative || digitsOnly(client.responsibleCpf).length !== 11) return "";
    parts.push(`neste ato representada por ${representative}, CPF ${representativeCpf}`);
  }
  return parts.join(" — ");
}

const QUALIFICATION_KEY = "cliente.qualificacao";

function buildAutoFieldValues(client: ResolveTemplateInput["client"], contract: ResolveTemplateInput["contract"], generatedAt: Date): Record<string, string> {
  const contact = [client.phonePrimary || client.whatsapp, client.email].filter(Boolean).join(" · ");
  return {
    [QUALIFICATION_KEY]: buildClientQualification(client),
    "cliente.representante_cpf": client.kind === "company" ? formatCpf(client.responsibleCpf) : "",
    "cliente.nome": clientDisplayName(client),
    "cliente.cpf_cnpj": client.kind === "company" ? formatCnpj(client.cnpj) : formatCpf(client.cpf),
    "cliente.endereco": formatAddress(client.address),
    "cliente.representante": client.kind === "company" ? (client.responsibleName ?? "") : "",
    "cliente.contato": contact,
    "contrato.numero": contract.contractNumber ?? "",
    "contrato.referencia": contract.reference ?? "",
    "contrato.objeto": contract.object ?? "",
    "contrato.valor": formatCurrency(contract.contractedAmount),
    "contrato.vigencia_inicio": formatDate(contract.startsAt),
    "contrato.vigencia_fim": formatDate(contract.endsAt),
    "data.hoje": generatedAt.toLocaleDateString("pt-BR"),
  };
}

export function resolveTemplateVariables(input: ResolveTemplateInput): ResolveTemplateResult {
  const autoValues = buildAutoFieldValues(input.client, input.contract, input.generatedAt);
  const missingRequired: ContractTemplateVariable[] = [];
  const fieldValues: Record<string, string> = { ...autoValues };

  for (const variable of input.variables) {
    const value = (input.customValues[variable.key] ?? "").trim();
    if (variable.required && !value) {
      missingRequired.push(variable);
      continue;
    }
    fieldValues[variable.key] = value;
  }
  // Modelo que exige a qualificação completa não segue com parte incompleta (aditivo: só afeta quem usa a chave).
  if (input.content.includes(`{{${QUALIFICATION_KEY}}}`) && !fieldValues[QUALIFICATION_KEY]) {
    missingRequired.push({
      key: QUALIFICATION_KEY,
      label: "Qualificação completa do contratante no cadastro (documento, endereço e, se empresa, representante legal com CPF)",
      required: true,
    });
  }

  if (missingRequired.length > 0) {
    return { missingRequired, resolvedContent: input.content, fieldValues };
  }

  let resolvedContent = input.content;
  for (const [key, value] of Object.entries(fieldValues)) {
    resolvedContent = resolvedContent.split(`{{${key}}}`).join(value);
  }

  return { missingRequired: [], resolvedContent, fieldValues };
}
