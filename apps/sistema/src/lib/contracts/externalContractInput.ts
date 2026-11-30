// Validação pura do registro de contrato externo (comercial ou institucional). Sem I/O.

export const EXTERNAL_SIGNATURE_METHODS = ["own_signer", "govbr", "notary", "external_document"] as const;
export type ExternalSignatureMethod = (typeof EXTERNAL_SIGNATURE_METHODS)[number];
export const EXTERNAL_METHOD_LABELS: Record<ExternalSignatureMethod, string> = {
  own_signer: "Assinador próprio",
  govbr: "Gov.br",
  notary: "Cartório",
  external_document: "Documento elaborado externamente",
};
export const EXTERNAL_CONTRACT_MAX_BYTES = 15 * 1024 * 1024;

export interface ExternalContractParty { name: string; role: string }
export interface ExternalContractInput {
  method: ExternalSignatureMethod; signedOn: string; validFrom: string | null; validUntil: string | null;
  parties: ExternalContractParty[]; notes: string | null; originSystem: "jornalir" | "altnix_platform"; originReference: string | null;
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: string): boolean {
  if (!isoDate.test(value)) return false;
  const date = new Date(value + "T12:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Uma parte por linha: "Nome | papel". Linhas em branco são ignoradas. */
export function parseParties(text: string): ExternalContractParty[] | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 1 || lines.length > 20) return null;
  const parties: ExternalContractParty[] = [];
  for (const line of lines) {
    const [name, role, ...extra] = line.split("|").map((part) => part.trim());
    if (extra.length > 0 || !name || !role || name.length < 2 || name.length > 160 || role.length < 2 || role.length > 60) return null;
    parties.push({ name, role });
  }
  return parties;
}

export function validateExternalContractInput(
  raw: Record<string, string>, today: string,
): { ok: true; value: ExternalContractInput } | { ok: false; error: string } {
  const method = raw.method as ExternalSignatureMethod;
  if (!EXTERNAL_SIGNATURE_METHODS.includes(method)) return { ok: false, error: "Escolha a forma de assinatura." };
  if (!validDate(raw.signedOn ?? "")) return { ok: false, error: "Informe a data de assinatura." };
  if (raw.signedOn > today) return { ok: false, error: "A data de assinatura não pode ser futura." };
  const from = (raw.validFrom ?? "").trim() || null;
  const until = (raw.validUntil ?? "").trim() || null;
  if ((from && !validDate(from)) || (until && !validDate(until))) return { ok: false, error: "Datas de vigência inválidas." };
  if (from && until && until < from) return { ok: false, error: "O fim da vigência não pode ser anterior ao início." };
  const parties = parseParties(raw.parties ?? "");
  if (!parties) return { ok: false, error: "Informe as partes, uma por linha, no formato Nome | papel." };
  const originSystem = raw.originSystem === "altnix_platform" ? "altnix_platform" : "jornalir";
  const originReference = (raw.originReference ?? "").trim() || null;
  if (originSystem === "altnix_platform" && !originReference) return { ok: false, error: "Informe a referência do contrato no Platform." };
  if (originReference && originReference.length > 120) return { ok: false, error: "Referência do Platform muito longa." };
  const notes = (raw.notes ?? "").trim() || null;
  if (notes && notes.length > 1000) return { ok: false, error: "Observações muito longas (máximo 1000 caracteres)." };
  return { ok: true, value: { method, signedOn: raw.signedOn, validFrom: from, validUntil: until, parties, notes, originSystem, originReference } };
}

/** O arquivo precisa ser um PDF íntegro (cabeçalho %PDF-) e caber no limite. */
export function validateExternalContractFile(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return "Selecione o PDF do contrato.";
  if (bytes.length > EXTERNAL_CONTRACT_MAX_BYTES) return "O PDF excede 15 MB.";
  const head = String.fromCharCode(...bytes.slice(0, 5));
  return head === "%PDF-" ? null : "O arquivo não é um PDF válido.";
}
