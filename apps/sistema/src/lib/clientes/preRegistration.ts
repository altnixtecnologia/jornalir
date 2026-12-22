// Pré-cadastro (06/12/2026): regras compartilhadas entre a tela da equipe, a página pública e os testes.
// Migration: supabase/migrations/20261215100000_client_pre_registration.sql (o banco repete todas as validações).
import { isValidCnpj, isValidCpf, normalizeBrazilWhatsappNumber, normalizeCnpj, onlyDigits } from "@ir/core";

export const PRE_REGISTRATION_STAGES = ["pre_cadastro", "aguardando_preenchimento", "aguardando_conferencia", "completo"] as const;
export type PreRegistrationStage = (typeof PRE_REGISTRATION_STAGES)[number];
export const PRE_REGISTRATION_STAGE_LABELS: Record<PreRegistrationStage, string> = {
  pre_cadastro: "Pré-cadastro",
  aguardando_preenchimento: "Aguardando preenchimento",
  aguardando_conferencia: "Aguardando conferência",
  completo: "Cadastro completo",
};
export function isPreRegistrationStage(value: unknown): value is PreRegistrationStage {
  return typeof value === "string" && (PRE_REGISTRATION_STAGES as readonly string[]).includes(value);
}

/** Mesmo domínio já usado no link de complementação (CompletionLinkControl). */
export const PRE_REGISTRATION_PUBLIC_ORIGIN = "https://controle.altnix.com.br";
export const PRE_REGISTRATION_LINK_HOURS = 72;
export function preRegistrationUrl(token: string): string {
  return new URL(`/pre-cadastro/${token}`, PRE_REGISTRATION_PUBLIC_ORIGIN).href;
}

/** Template Meta do pré-cadastro (`pre_cadastro_link_ir`, pt_BR, Utilidade), APROVADO. A prévia do modal usa exatamente este
 * corpo e este rodapé (texto lido pela API da Meta em 13/12/2026). Sem cabeçalho e sem botões; uma variável: {{1}} = link. */
export const PRE_REGISTRATION_TEMPLATE_NAME = "pre_cadastro_link_ir";
export const PRE_REGISTRATION_TEMPLATE_ENV = "WHATSAPP_TEMPLATE_PRE_REGISTRATION";
export const PRE_REGISTRATION_TEMPLATE_FOOTER = "Mensagem automática. Este canal não recebe respostas.";
export function preRegistrationTemplateBody(link: string): string {
  return "Olá! Para dar continuidade ao seu cadastro junto ao Jornal Informativo Regional, solicitamos que preencha seus dados através do link abaixo:\n\n"
    + `${link}\n\n`
    + `O link é individual e válido por ${PRE_REGISTRATION_LINK_HOURS} horas.\n\n`
    + "Após o preenchimento, nossa equipe realizará a conferência dos dados.\n\n"
    + "Agradecemos pela colaboração!";
}

/** WhatsApp exibido no modal: (48) 99999-9999. */
export function formatPreRegistrationWhatsapp(value: string | null | undefined): string | null {
  const national = normalizeBrazilWhatsappNumber(value ?? "");
  if (!national) return null;
  return national.length === 11 ? `(${national.slice(0, 2)}) ${national.slice(2, 7)}-${national.slice(7)}` : `(${national.slice(0, 2)}) ${national.slice(2, 6)}-${national.slice(6)}`;
}

/**
 * Máscara de digitação de telefone/WhatsApp brasileiro: `(XX) XXXXX-XXXX` (celular, 11 dígitos) ou `(XX) XXXX-XXXX`
 * (fixo, 10 dígitos). Aplicada enquanto a pessoa digita ou cola; aceita +55/55 e zero de operadora. É só apresentação:
 * o que vai ao banco continua sendo o número nacional normalizado (`normalizeBrazilWhatsappNumber`).
 */
export function maskBrazilPhoneInput(value: string | null | undefined): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "").slice(0, 11);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/** Máscara de digitação do CEP: 00000-000 (só apresentação; o banco recebe 8 dígitos). */
export function maskCepInput(value: string | null | undefined): string {
  const digits = String(value ?? "").replace(/\D/g, "").slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

/**
 * Aplica o resultado do CEP nos campos de endereço (logradouro, bairro, cidade, UF); número e complemento nunca são tocados.
 * Um campo só é preenchido se NÃO foi editado/enviado pela pessoa (`touched`) e se está vazio ou ainda guarda o valor que
 * a consulta anterior (`previous`) preencheu: trocar o CEP atualiza o endereço sem perder correções manuais.
 * Função pura (o React pode executá-la duas vezes): não altera nenhum de seus argumentos.
 */
type CepAddress = { street: string; neighborhood: string; city: string; state: string; ibgeCode?: string };
export function applyCepResult(
  current: PreRegistrationData, result: CepAddress, touched: ReadonlySet<string>, previous: CepAddress | null = null,
): PreRegistrationData {
  const next: PreRegistrationData = { ...current };
  const before: Partial<Record<PreRegistrationField, string>> = previous
    ? { address_street: previous.street, address_neighborhood: previous.neighborhood, address_city: previous.city, address_state: previous.state.toUpperCase(), address_ibge_code: previous.ibgeCode ?? "" }
    : {};
  const fill = (key: PreRegistrationField, value: string) => {
    if (!value || touched.has(key)) return;
    const now = next[key] ?? "";
    if (now === "" || now === before[key]) next[key] = value;
  };
  fill("address_street", result.street);
  fill("address_neighborhood", result.neighborhood);
  fill("address_city", result.city);
  fill("address_state", result.state.toUpperCase());
  fill("address_ibge_code", (result.ibgeCode ?? "").replace(/\D/g, ""));
  return next;
}
/** Exibição de contato salvo (dígitos ou já formatado). Valor fora do padrão é mostrado como veio. */
export function formatBrazilPhoneDisplay(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const national = normalizeBrazilWhatsappNumber(raw);
  return national ? maskBrazilPhoneInput(national) : raw;
}

export type PreRegistrationSendStatus ="accepted" | "failed" | "uncertain" | "sending";
export const PRE_REGISTRATION_SEND_LABELS: Record<PreRegistrationSendStatus, string> = {
  accepted: "Enviado (aceito pela Meta)",
  failed: "Falhou (mensagem recusada)",
  uncertain: "Resultado incerto",
  sending: "Envio em andamento",
};

/** Campos que o cliente pode informar. Nada comercial: empresa responsável, planos, serviços, valores,
 * descontos, vencimentos e condições comerciais ficam exclusivamente com a equipe interna. */
export const PRE_REGISTRATION_FIELDS = [
  "kind", "full_name", "company_name", "trade_name", "cpf", "cnpj", "birth_date", "founding_date", "responsible_name",
  "email", "phone_primary", "whatsapp", "address_zip", "address_street", "address_number", "address_complement",
  "address_neighborhood", "address_city", "address_state",
  "state_registration", "municipal_registration", "fiscal_email", "icms_status", "address_ibge_code",
] as const;
export type PreRegistrationField = (typeof PRE_REGISTRATION_FIELDS)[number];
export type PreRegistrationData = Partial<Record<PreRegistrationField, string>>;

/**
 * Familiares e pessoas vinculadas (opcional). Reaproveita o cadastro convencional: pessoa física → familiares do módulo
 * Aniversariantes (`birthday_entries`, origem "familiar"); empresa → pessoas vinculadas (`client_related_persons`).
 * Nada é publicado: o consentimento editorial nasce pendente. O banco repete todas as regras (migration 20261215130000).
 */
export const PRE_REGISTRATION_MAX_PEOPLE = 20;
export const FAMILY_RELATIONSHIPS = [
  { code: "conjuge", label: "Cônjuge ou companheiro(a)" },
  { code: "filho", label: "Filho(a)" },
  { code: "pai", label: "Pai" },
  { code: "mae", label: "Mãe" },
  { code: "irmao", label: "Irmão(ã)" },
  { code: "avo", label: "Avô ou avó" },
  { code: "neto", label: "Neto(a)" },
  { code: "outro_familiar", label: "Outro familiar" },
] as const;
export const COMPANY_RELATIONSHIPS = [
  { code: "responsavel", label: "Responsável" },
  { code: "socio", label: "Sócio(a)" },
  { code: "colaborador", label: "Colaborador(a)" },
  { code: "outro", label: "Outro" },
] as const;
export type PreRegistrationKind = "individual" | "company";
export function relationshipOptions(kind: PreRegistrationKind): ReadonlyArray<{ code: string; label: string }> {
  return kind === "company" ? COMPANY_RELATIONSHIPS : FAMILY_RELATIONSHIPS;
}
export function relationshipLabel(kind: PreRegistrationKind, code: string): string {
  return relationshipOptions(kind).find((option) => option.code === code)?.label ?? code;
}
/** `birth_date` em ISO (AAAA-MM-DD); a tela usa DD/MM/AAAA. */
export type PreRegistrationPerson = { name: string; relationship: string; birth_date: string };
export type PreRegistrationPayload = PreRegistrationData & { related_people?: PreRegistrationPerson[]; related_people_authorization?: boolean };

/** Máscara de digitação DD/MM/AAAA (só apresentação). */
export function maskBirthDateInput(value: string | null | undefined): string {
  const digits = String(value ?? "").replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}
/** DD/MM/AAAA → AAAA-MM-DD, ou null se a data não existir, for futura ou anterior a 1900. */
export function brDateToIso(value: string | null | undefined, today: Date = new Date()): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((value ?? "").trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  if (Number(year) < 1900 || date.getTime() > today.getTime()) return null;
  return iso;
}
export function isoToBrDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? "").trim());
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}
/** Menor de 18 anos na data de referência (decide o responsável e o cuidado com os dados; o ano não é guardado). */
export function personIsMinor(isoBirthDate: string, today: Date = new Date()): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoBirthDate);
  if (!match) return false;
  let age = today.getUTCFullYear() - Number(match[1]);
  const before = today.getUTCMonth() + 1 < Number(match[2]) || (today.getUTCMonth() + 1 === Number(match[2]) && today.getUTCDate() < Number(match[3]));
  if (before) age -= 1;
  return age < 18;
}

/** Valida e normaliza a lista (nome 2–160, vínculo da lista do tipo de cadastro, data real, máximo 20, autorização). */
export function validateRelatedPeople(kind: PreRegistrationKind, rawPeople: unknown, authorization: unknown):
  { people: PreRegistrationPerson[]; authorized: boolean } | { error: string } {
  if (rawPeople === undefined || rawPeople === null) return { people: [], authorized: false };
  if (!Array.isArray(rawPeople)) return { error: "Lista de pessoas inválida." };
  if (rawPeople.length === 0) return { people: [], authorized: false };
  if (rawPeople.length > PRE_REGISTRATION_MAX_PEOPLE) return { error: `Informe no máximo ${PRE_REGISTRATION_MAX_PEOPLE} pessoas.` };
  const allowed = new Set(relationshipOptions(kind).map((option) => option.code));
  const people: PreRegistrationPerson[] = [];
  const seen = new Set<string>();
  for (const item of rawPeople) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { error: "Pessoa informada inválida." };
    const entry = item as Record<string, unknown>;
    if (Object.keys(entry).some((key) => !["name", "relationship", "birth_date"].includes(key))) return { error: "Pessoa informada inválida." };
    const name = typeof entry.name === "string" ? entry.name.trim().replace(/\s+/g, " ") : "";
    // eslint-disable-next-line no-control-regex
    if (name.length < 2 || name.length > 160 || /[\u0000-\u001f\u007f]/.test(name)) return { error: "Informe o nome completo de cada pessoa (2 a 160 caracteres)." };
    const relationship = typeof entry.relationship === "string" ? entry.relationship : "";
    if (!allowed.has(relationship)) return { error: `Escolha o vínculo de ${name}.` };
    const birth = typeof entry.birth_date === "string" ? entry.birth_date : "";
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(birth) ? brDateToIso(isoToBrDate(birth)) : null;
    if (!iso) return { error: `Data de nascimento inválida para ${name}. Use DD/MM/AAAA.` };
    const key = `${name.toLowerCase()}|${iso}`;
    if (seen.has(key)) return { error: `${name} foi informado mais de uma vez com a mesma data.` };
    seen.add(key);
    people.push({ name, relationship, birth_date: iso });
  }
  if (authorization !== true) return { error: "Confirme a autorização para informar os dados dessas pessoas." };
  return { people, authorized: true };
}

export const PRE_REGISTRATION_ICMS_STATUSES = ["contribuinte", "isento", "nao_contribuinte", "pendente_conferencia"] as const;
export type PreRegistrationIcmsStatus = (typeof PRE_REGISTRATION_ICMS_STATUSES)[number];
const FISCAL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Inscrições: aceita pontos, traços, barras e espaço como máscara; o que importa são 2–20 (IE) ou 1–15 (IM, limite do XSD da NFS-e) letras/dígitos. */
export function normalizeRegistration(value: string, kind: "state" | "municipal"): string | null {
  const clean = value.trim().replace(/\s+/g, " ").toUpperCase();
  if (!/^[0-9A-Z./ -]{1,30}$/.test(clean)) return null;
  const core = clean.replace(/[^0-9A-Z]/g, "");
  if (kind === "state" ? !/^[0-9A-Z]{2,20}$/.test(core) : !/^[0-9A-Z]{1,15}$/.test(core)) return null;
  return clean;
}

const UF = /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/;
const COMPANY_ONLY: PreRegistrationField[] = ["company_name", "trade_name", "cnpj", "founding_date", "responsible_name"];
const INDIVIDUAL_ONLY: PreRegistrationField[] = ["full_name", "cpf", "birth_date"];

function pastDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getTime() <= Date.now();
}

/** Normaliza e valida os dados (mesmas regras do banco, mais dígitos verificadores de CPF/CNPJ). */
export function validatePreRegistrationData(raw: unknown): { data: PreRegistrationPayload } | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Dados inválidos." };
  const { related_people: rawPeople, related_people_authorization: rawAuthorization, ...input } = raw as Record<string, unknown>;
  const out: PreRegistrationData = {};
  for (const [key, value] of Object.entries(input)) {
    if (!(PRE_REGISTRATION_FIELDS as readonly string[]).includes(key)) return { error: "Campo não permitido." };
    if (value === null || value === undefined) continue;
    if (typeof value !== "string") return { error: "Campo inválido." };
    const clean = value.trim();
    if (!clean) continue;
    // eslint-disable-next-line no-control-regex
    if (clean.length > 200 || /[\u0000-\u001f\u007f]/.test(clean)) return { error: "Campo inválido." };
    out[key as PreRegistrationField] = clean;
  }
  if (out.kind === "individual") {
    if (COMPANY_ONLY.some((key) => out[key])) return { error: "Pessoa física não possui dados de empresa." };
    if (!out.full_name || out.full_name.length < 3) return { error: "Informe o nome completo." };
    if (!isValidCpf(out.cpf)) return { error: "Informe um CPF válido." };
    out.cpf = onlyDigits(out.cpf);
    if (out.birth_date && !pastDate(out.birth_date)) return { error: "Data de nascimento inválida." };
  } else if (out.kind === "company") {
    if (INDIVIDUAL_ONLY.some((key) => out[key])) return { error: "Empresa não possui dados de pessoa física." };
    if (!out.company_name || out.company_name.length < 2) return { error: "Informe a razão social." };
    if (!isValidCnpj(out.cnpj)) return { error: "Informe um CNPJ válido." };
    out.cnpj = normalizeCnpj(out.cnpj);
    if (out.founding_date && !pastDate(out.founding_date)) return { error: "Data de fundação inválida." };
  } else {
    return { error: "Informe se o cadastro é de pessoa física ou empresa." };
  }
  if (!out.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) return { error: "Informe um e-mail válido." };
  out.email = out.email.toLowerCase();
  for (const key of ["phone_primary", "whatsapp"] as const) {
    if (!out[key]) continue;
    const national = normalizeBrazilWhatsappNumber(out[key]!);
    if (!national) return { error: key === "whatsapp" ? "WhatsApp inválido." : "Telefone inválido." };
    out[key] = national;
  }
  if (out.address_zip) {
    const zip = onlyDigits(out.address_zip);
    if (zip.length !== 8) return { error: "CEP inválido." };
    out.address_zip = zip;
  }
  if (out.address_state) {
    out.address_state = out.address_state.toUpperCase();
    if (!UF.test(out.address_state)) return { error: "UF inválida." };
  }
  if (out.icms_status && !(PRE_REGISTRATION_ICMS_STATUSES as readonly string[]).includes(out.icms_status)) return { error: "Situação perante o ICMS inválida." };
  if (out.state_registration) {
    const ie = normalizeRegistration(out.state_registration, "state");
    if (!ie) return { error: "Inscrição estadual inválida." };
    out.state_registration = ie;
  }
  if (out.municipal_registration) {
    const im = normalizeRegistration(out.municipal_registration, "municipal");
    if (!im) return { error: "Inscrição municipal inválida (no máximo 15 caracteres, sem contar pontos e traços)." };
    out.municipal_registration = im;
  }
  if (out.fiscal_email) {
    if (!FISCAL_EMAIL.test(out.fiscal_email) || out.fiscal_email.length > 80) return { error: "Informe um e-mail fiscal válido (até 80 caracteres)." };
    out.fiscal_email = out.fiscal_email.toLowerCase();
  }
  if (out.address_ibge_code && !/^[0-9]{7}$/.test(out.address_ibge_code)) return { error: "Código IBGE do município inválido (7 dígitos)." };
  if (out.icms_status === "isento" && out.state_registration) {
    return { error: "Contribuinte isento de inscrição estadual não possui inscrição estadual. Remova a inscrição ou ajuste a situação." };
  }
  const people = validateRelatedPeople(out.kind as PreRegistrationKind, rawPeople, rawAuthorization);
  if ("error" in people) return people;
  const data: PreRegistrationPayload = { ...out };
  if (people.people.length > 0) { data.related_people = people.people; data.related_people_authorization = true; }
  return { data };
}

/** Dados do formulário de criação (equipe). */
export function validatePreRegistrationDraft(input: { name: string; whatsapp: string; notes?: string }):
  { name: string; whatsapp: string; notes: string | null } | { error: string } {
  const name = (input.name ?? "").trim();
  if (name.length < 2 || name.length > 160) return { error: "Informe o nome ou uma identificação provisória (2 a 160 caracteres)." };
  const whatsapp = normalizeBrazilWhatsappNumber(input.whatsapp ?? "");
  if (!whatsapp) return { error: "Informe um WhatsApp válido com DDD." };
  const notes = (input.notes ?? "").trim();
  if (notes.length > 2000) return { error: "Observações internas: até 2000 caracteres." };
  return { name, whatsapp, notes: notes || null };
}
