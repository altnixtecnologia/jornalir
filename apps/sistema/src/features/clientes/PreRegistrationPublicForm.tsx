"use client";

// Pré-cadastro (06/12/2026) — formulário do próprio cliente. Só dados cadastrais: empresa responsável, planos,
// serviços, valores, descontos, vencimentos e condições comerciais não existem aqui (definidos pela equipe).
import { useRef, useState, useTransition } from "react";
import { submitPreRegistrationAction } from "../../app/pre-cadastro/actions";
import { CEP_STATUS_TEXT, useCepAutofill } from "./useCepAutofill";
import type { CepLookupResult } from "../../lib/cep";
import { applyCepResult, maskBrazilPhoneInput, maskCepInput, validatePreRegistrationData, type PreRegistrationData, type PreRegistrationPayload } from "../../lib/clientes/preRegistration";
import { RelatedPeopleEditor, rowsToPeople, type PersonRow } from "./RelatedPeopleEditor";

type Kind = "individual" | "company";
interface FieldDef { key: keyof PreRegistrationData; label: string; kind?: Kind; required?: boolean; type?: string; inputMode?: "text" | "numeric" | "tel" | "email"; options?: ReadonlyArray<{ value: string; label: string }>; autoComplete?: string; placeholder?: string }

const ICMS_OPTIONS = [
  { value: "contribuinte", label: "Contribuinte" },
  { value: "isento", label: "Contribuinte isento de inscrição estadual" },
  { value: "nao_contribuinte", label: "Não contribuinte" },
  { value: "pendente_conferencia", label: "Não sei informar (a equipe confere)" },
] as const;

const FIELDS: FieldDef[] = [
  { key: "full_name", label: "Nome completo", kind: "individual", required: true, autoComplete: "name" },
  { key: "cpf", label: "CPF", kind: "individual", required: true, inputMode: "numeric", placeholder: "000.000.000-00" },
  { key: "birth_date", label: "Data de nascimento", kind: "individual", type: "date", autoComplete: "bday" },
  { key: "company_name", label: "Razão social", kind: "company", required: true, autoComplete: "organization" },
  { key: "trade_name", label: "Nome fantasia", kind: "company" },
  { key: "cnpj", label: "CNPJ", kind: "company", required: true, placeholder: "00.000.000/0000-00" },
  { key: "founding_date", label: "Data de fundação", kind: "company", type: "date" },
  { key: "responsible_name", label: "Nome do responsável", kind: "company", autoComplete: "name" },
  { key: "email", label: "E-mail", required: true, type: "email", inputMode: "email", autoComplete: "email" },
  { key: "whatsapp", label: "WhatsApp", inputMode: "tel", autoComplete: "tel", placeholder: "(48) 99999-9999" },
  { key: "phone_primary", label: "Outro telefone", inputMode: "tel", autoComplete: "tel", placeholder: "(48) 3333-3333" },
  { key: "address_zip", label: "CEP", inputMode: "numeric", autoComplete: "postal-code", placeholder: "00000-000" },
  { key: "address_street", label: "Rua", autoComplete: "address-line1" },
  { key: "address_number", label: "Número" },
  { key: "address_complement", label: "Complemento", autoComplete: "address-line2" },
  { key: "address_neighborhood", label: "Bairro" },
  { key: "address_city", label: "Cidade", autoComplete: "address-level2" },
  { key: "address_state", label: "UF", autoComplete: "address-level1", placeholder: "SC" },
  { key: "icms_status", label: "Situação perante o ICMS", options: ICMS_OPTIONS },
  { key: "state_registration", label: "Inscrição estadual" },
  { key: "municipal_registration", label: "Inscrição municipal" },
  { key: "fiscal_email", label: "E-mail fiscal (notas fiscais)", type: "email", inputMode: "email", placeholder: "Se vazio, usamos o e-mail acima" },
];

const withoutStateRegistration = (status: string | undefined): boolean => status === "isento" || status === "nao_contribuinte";
const isPhoneField = (key: keyof PreRegistrationData): boolean => key === "whatsapp" || key === "phone_primary";

export function PreRegistrationPublicForm({ token }: { token: string }): JSX.Element {
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<Kind>("individual");
  const [values, setValues] = useState<PreRegistrationData>({});
  const [website, setWebsite] = useState("");
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Campos de endereço que a pessoa editou à mão: o CEP nunca os sobrescreve.
  const touched = useRef<Set<string>>(new Set());
  const lastCep = useRef<CepLookupResult | null>(null);
  const cepStatus = useCepAutofill(values.address_zip, (result) => { const previous = lastCep.current; lastCep.current = result; setValues((current) => applyCepResult(current, result, touched.current, previous)); });

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    const data: PreRegistrationPayload = { kind };
    for (const field of FIELDS) {
      if (field.kind && field.kind !== kind) continue;
      const value = values[field.key];
      if (value && value.trim()) data[field.key] = value.trim();
    }
    const parsed = rowsToPeople(people, kind);
    if ("error" in parsed) { setError(parsed.error); return; }
    if (parsed.people.length) { data.related_people = parsed.people; data.related_people_authorization = authorized; }
    const checked = validatePreRegistrationData(data);
    if ("error" in checked) { setError(checked.error); return; }
    setError(null);
    start(async () => {
      const result = await submitPreRegistrationAction(token, { ...checked.data, website });
      if ("error" in result) { setError(result.error); return; }
      setDone(true);
    });
  }

  if (done) {
    return (
      <section className="form-section" role="status">
        <h2>Cadastro enviado</h2>
        <p>Obrigado! A equipe do Informativo Regional vai conferir os dados e entrará em contato se precisar.</p>
      </section>
    );
  }

  return (
    <form className="form-section pre-cadastro-form" onSubmit={submit} noValidate>
      <p className="helper-text">
        Preencha os seus dados cadastrais. Depois do envio, a nossa equipe confere as informações. Este link é individual,
        vale por 72 horas e deixa de funcionar assim que o cadastro for enviado. Enquanto isso não acontece, você pode corrigir e reenviar.
      </p>
      <div className="cadastro-segmented" role="group" aria-label="Tipo de cadastro">
        <button type="button" className={`cadastro-segmented-btn${kind === "individual" ? " is-active" : ""}`} aria-pressed={kind === "individual"}
          disabled={pending} onClick={() => setKind("individual")}>Pessoa física</button>
        <button type="button" className={`cadastro-segmented-btn${kind === "company" ? " is-active" : ""}`} aria-pressed={kind === "company"}
          disabled={pending} onClick={() => setKind("company")}>Empresa</button>
      </div>
      <div className="pre-cadastro-grid">
        {FIELDS.filter((field) => (!field.kind || field.kind === kind) && !(field.key === "state_registration" && withoutStateRegistration(values.icms_status))).map((field) => (
          <label key={field.key} className="form-field">
            <span className="field-label">{field.label}{field.required ? " *" : ""}</span>
            {field.options ? (
              <select disabled={pending} value={values[field.key] ?? ""}
                onChange={(e) => {
                  const next = e.target.value;
                  setValues({ ...values, [field.key]: next, ...(withoutStateRegistration(next) ? { state_registration: "" } : {}) });
                }}>
                <option value="">Não informar</option>
                {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            ) : (
            <input type={field.type ?? "text"} inputMode={field.inputMode} autoComplete={field.autoComplete ?? "off"}
              placeholder={field.placeholder} required={field.required} maxLength={isPhoneField(field.key) ? 15 : field.key === "address_zip" ? 9 : 200} disabled={pending}
              value={values[field.key] ?? ""}
              onChange={(e) => {
                const raw = e.target.value;
                if (field.key.startsWith("address_") && field.key !== "address_zip") { if (e.target.value.trim()) touched.current.add(field.key); else touched.current.delete(field.key); }
                const value = isPhoneField(field.key) ? maskBrazilPhoneInput(raw) : field.key === "address_zip" ? maskCepInput(raw) : raw;
                setValues({ ...values, [field.key]: value });
              }} />
            )}
            {field.key === "address_zip" && CEP_STATUS_TEXT[cepStatus] ? <span className="helper-text" role="status">{CEP_STATUS_TEXT[cepStatus]}</span> : null}
          </label>
        ))}
      </div>
      <RelatedPeopleEditor kind={kind} rows={people} authorized={authorized} disabled={pending} onRows={setPeople} onAuthorized={setAuthorized} />
      {/* Campo-isca: invisível para pessoas, não deve ser preenchido. */}
      <label className="pre-cadastro-hp" aria-hidden="true">
        Site<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </label>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      <div className="form-actions">
        <button type="submit" className="form-action-primary" disabled={pending}>{pending ? "Enviando..." : "Enviar cadastro"}</button>
      </div>
      <p className="helper-text">Os dados são usados somente para o seu cadastro no Informativo Regional.</p>
    </form>
  );
}
