// Máscaras de exibição para Dados da empresa e representante legal. Só apresentação: o banco continua recebendo
// CNPJ/CPF/CEP em dígitos (a validação remove a pontuação) e o telefone como digitado.

function digits(value: string | null | undefined, max: number): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, max);
}
function applyPattern(pattern: string, value: string): string {
  let out = ""; let i = 0;
  for (const ch of pattern) {
    if (i >= value.length) break;
    if (ch === "0") { out += value[i]; i += 1; } else out += ch;
  }
  return out;
}

export function maskCnpjInput(value: string | null | undefined): string {
  return applyPattern("00.000.000/0000-00", digits(value, 14));
}
export function maskCpfInput(value: string | null | undefined): string {
  return applyPattern("000.000.000-00", digits(value, 11));
}

/** Formato da inscrição estadual por UF (padrões usuais); UF sem padrão conhecido fica só com dígitos. */
const IE_PATTERNS: Record<string, string> = {
  SC: "000.000.000", RS: "000/0000000", PR: "000.00000-00", SP: "000.000.000.000", RJ: "00.000.00-0",
  MG: "000.000.000/0000", ES: "000.000.00-0", BA: "000000-00", GO: "00.000.000-0", PE: "0000000-00",
  CE: "00000000-0", DF: "00000000000-00", MT: "0000000000-0", MS: "00.000.000-0",
};
/** Inscrição estadual: formata pela UF; "ISENTO" (ou qualquer texto com letras) é mantido em maiúsculas, sem máscara. */
export function maskStateRegistrationInput(value: string | null | undefined, uf: string | null | undefined): string {
  const raw = String(value ?? "");
  if (/[a-z]/i.test(raw)) return raw.toUpperCase().slice(0, 40);
  const pattern = IE_PATTERNS[String(uf ?? "").toUpperCase()];
  const d = digits(raw, pattern ? (pattern.match(/0/g) ?? []).length : 14);
  return pattern ? applyPattern(pattern, d) : d;
}
/** Inscrição municipal não tem padrão nacional (cada prefeitura define o seu): só dígitos, letras e . - / ; maiúsculas. */
export function maskMunicipalRegistrationInput(value: string | null | undefined): string {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9./-]/g, "").slice(0, 40);
}
export function maskUfInput(value: string | null | undefined): string {
  return String(value ?? "").replace(/[^a-zA-Z]/g, "").toUpperCase().slice(0, 2);
}
