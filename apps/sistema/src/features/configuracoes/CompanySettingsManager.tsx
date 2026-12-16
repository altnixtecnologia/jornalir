"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  getRepresentativeSignatureUrlAction,
  removeRepresentativeSignatureAction,
  saveCompanyProfileAction,
  saveLegalRepresentativeAction,
  setLegalRepresentativeActiveAction,
  setRepresentativeUserLinkAction,
  uploadRepresentativeSignatureAction,
} from "../../app/sistema/configuracoes/empresa/actions";
import { notify } from "../../lib/feedback/notify";
import { applyCepResult, maskBrazilPhoneInput, maskCepInput } from "../../lib/clientes/preRegistration";
import { maskCnpjInput, maskCpfInput, maskMunicipalRegistrationInput, maskStateRegistrationInput, maskUfInput } from "../../lib/contracts/companyMasks";
import type { CepLookupResult } from "../../lib/cep";
import { CEP_STATUS_TEXT, useCepAutofill } from "../clientes/useCepAutofill";

const COMPANY_LABELS: Record<string, string> = {
  legalName: "Razão social", tradeName: "Nome fantasia", cnpj: "CNPJ", stateRegistration: "Inscrição estadual", municipalRegistration: "Inscrição municipal",
  addressStreet: "Logradouro", addressNumber: "Número", addressComplement: "Complemento", addressDistrict: "Bairro", addressCity: "Cidade",
  addressState: "UF", addressZip: "CEP", email: "E-mail institucional", phone: "Telefone", website: "Site",
};
const REP_LABELS: Record<string, string> = {
  fullName: "Nome completo", cpf: "CPF", roleTitle: "Cargo / qualificação", nationality: "Nacionalidade", email: "E-mail", phone: "Telefone",
  powersDescription: "Poderes de representação", powersEvidenceNote: "Documento que comprova os poderes", powersValidFrom: "Poderes válidos a partir de", powersValidUntil: "Poderes válidos até",
};
/** Diz QUAIS campos precisam de correção (os campos também ficam em vermelho, com a mensagem abaixo de cada um). */
function describeInvalid(fallback: string, errors: Record<string, string> | undefined, labels: Record<string, string>): string {
  const names = Object.keys(errors ?? {}).map((key) => labels[key] ?? key);
  return names.length ? `Corrija: ${names.join(", ")}.` : fallback;
}
/** Leva o foco ao primeiro campo com erro, depois que o React desenhar as mensagens. */
function focusFirstInvalid(): void {
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus({ preventScroll: true });
  }, 50);
}

export interface CompanyProfileRecord {
  legal_name: string;
  trade_name: string | null;
  cnpj: string;
  state_registration: string | null;
  municipal_registration: string | null;
  address_street: string;
  address_number: string | null;
  address_complement: string | null;
  address_district: string | null;
  address_city: string;
  address_state: string;
  address_zip: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
}

export interface LegalRepresentativeRecord {
  id: string;
  full_name: string;
  cpf: string;
  role_title: string;
  nationality: string | null;
  email: string | null;
  phone: string | null;
  representation_rule: "individual" | "joint";
  powers_description: string;
  powers_evidence_note: string | null;
  powers_valid_from: string | null;
  powers_valid_until: string | null;
  active: boolean;
  is_default: boolean;
  signature_sha256: string | null;
  signature_bytes: number | null;
  signature_updated_at: string | null;
  /** Usuário do sistema que é este representante (confirma a assinatura institucional). */
  profile_id?: string | null;
}

interface RepEditor {
  id: string | null;
  fullName: string;
  cpf: string;
  roleTitle: string;
  nationality: string;
  email: string;
  phone: string;
  representationRule: "individual" | "joint";
  powersDescription: string;
  powersEvidenceNote: string;
  powersValidFrom: string;
  powersValidUntil: string;
  isDefault: boolean;
}

const EMPTY_REP: RepEditor = {
  id: null, fullName: "", cpf: "", roleTitle: "", nationality: "Brasileiro(a)", email: "", phone: "",
  representationRule: "individual", powersDescription: "", powersEvidenceNote: "", powersValidFrom: "",
  powersValidUntil: "", isDefault: false,
};

function maskCpf(cpf: string): string {
  return cpf.length === 11 ? `${cpf.slice(0, 3)}.***.***-${cpf.slice(9)}` : cpf;
}

export function CompanySettingsManager({
  company,
  representatives,
  users = [],
}: {
  company: CompanyProfileRecord | null;
  representatives: LegalRepresentativeRecord[];
  users?: Array<{ id: string; name: string }>;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    legalName: company?.legal_name ?? "",
    tradeName: company?.trade_name ?? "",
    cnpj: maskCnpjInput(company?.cnpj),
    stateRegistration: maskStateRegistrationInput(company?.state_registration, company?.address_state),
    municipalRegistration: maskMunicipalRegistrationInput(company?.municipal_registration),
    addressStreet: company?.address_street ?? "",
    addressNumber: company?.address_number ?? "",
    addressComplement: company?.address_complement ?? "",
    addressDistrict: company?.address_district ?? "",
    addressCity: company?.address_city ?? "",
    addressState: company?.address_state ?? "",
    addressZip: maskCepInput(company?.address_zip),
    email: company?.email ?? "",
    phone: maskBrazilPhoneInput(company?.phone),
    website: company?.website ?? "",
  });
  const [rep, setRep] = useState<RepEditor | null>(null);
  const [repErrors, setRepErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Endereço pelo CEP (mesma consulta e regra do cadastro de clientes): só preenche o que está vazio ou ainda tem o valor da
  // consulta anterior; campos que a pessoa editou, número e complemento nunca são tocados.
  const touchedAddress = useRef<Set<string>>(new Set());
  const lastCep = useRef<CepLookupResult | null>(null);
  const cepStatus = useCepAutofill(form.addressZip, (result) => {
    const previous = lastCep.current; lastCep.current = result;
    setForm((current) => {
      const filled = applyCepResult({ address_street: current.addressStreet, address_neighborhood: current.addressDistrict, address_city: current.addressCity, address_state: current.addressState }, result, touchedAddress.current, previous);
      return { ...current, addressStreet: filled.address_street ?? "", addressDistrict: filled.address_neighborhood ?? "", addressCity: filled.address_city ?? "", addressState: filled.address_state ?? "" };
    });
  });

  function applyMask(name: keyof typeof form, raw: string, current: typeof form): typeof form {
    switch (name) {
      case "cnpj": return { ...current, cnpj: maskCnpjInput(raw) };
      case "phone": return { ...current, phone: maskBrazilPhoneInput(raw) };
      case "addressZip": return { ...current, addressZip: maskCepInput(raw) };
      case "municipalRegistration": return { ...current, municipalRegistration: maskMunicipalRegistrationInput(raw) };
      case "stateRegistration": return { ...current, stateRegistration: maskStateRegistrationInput(raw, current.addressState) };
      // Trocar a UF reaplica o formato da inscrição estadual.
      case "addressState": { const uf = maskUfInput(raw); return { ...current, addressState: uf, stateRegistration: maskStateRegistrationInput(current.stateRegistration, uf) }; }
      default: return { ...current, [name]: raw };
    }
  }
  const MASK_HINTS: Partial<Record<keyof typeof form, { placeholder: string; inputMode?: "numeric" | "tel"; maxLength: number }>> = {
    cnpj: { placeholder: "00.000.000/0000-00", inputMode: "numeric", maxLength: 18 },
    phone: { placeholder: "(48) 3333-3333", inputMode: "tel", maxLength: 15 },
    addressZip: { placeholder: "00000-000", inputMode: "numeric", maxLength: 9 },
    addressState: { placeholder: "SC", maxLength: 2 },
  };

  function field(name: keyof typeof form, label: string, extra?: { span?: 2; placeholder?: string }): JSX.Element {
    return (
      <label className={`form-field${extra?.span === 2 ? " form-field--span2" : ""}`}>
        <span className="field-label">{label}</span>
        <input value={form[name]} placeholder={extra?.placeholder ?? MASK_HINTS[name]?.placeholder} inputMode={MASK_HINTS[name]?.inputMode} maxLength={MASK_HINTS[name]?.maxLength}
          aria-invalid={errors[name] ? true : undefined}
          onChange={(e) => {
            const raw = e.target.value;
            if (name === "addressStreet" || name === "addressDistrict" || name === "addressCity" || name === "addressState") {
              const key = name === "addressStreet" ? "address_street" : name === "addressDistrict" ? "address_neighborhood" : name === "addressCity" ? "address_city" : "address_state";
              if (raw.trim()) touchedAddress.current.add(key); else touchedAddress.current.delete(key);
            }
            setForm((current) => applyMask(name, raw, current));
          }} />
        {name === "addressZip" && CEP_STATUS_TEXT[cepStatus] ? <span className="helper-text" role="status">{CEP_STATUS_TEXT[cepStatus]}</span> : null}
        {errors[name] ? <span className="field-error" role="alert">{errors[name]}</span> : null}
      </label>
    );
  }

  function saveCompany(): void {
    startTransition(async () => {
      const result = await saveCompanyProfileAction(form);
      if ("error" in result) {
        setErrors(result.fieldErrors ?? {});
        notify.error("Não foi possível salvar os dados da empresa", describeInvalid(result.error, result.fieldErrors, COMPANY_LABELS));
        focusFirstInvalid();
        return;
      }
      setErrors({});
      notify.success("Dados da empresa salvos", "As alterações foram registradas na auditoria.");
      router.refresh();
    });
  }

  function saveRep(): void {
    if (!rep) return;
    const { id, ...input } = rep;
    startTransition(async () => {
      const result = await saveLegalRepresentativeAction(id, input);
      if ("error" in result) {
        setRepErrors(result.fieldErrors ?? {});
        notify.error("Não foi possível salvar o representante", describeInvalid(result.error, result.fieldErrors, REP_LABELS));
        focusFirstInvalid();
        return;
      }
      setRep(null);
      setRepErrors({});
      notify.success("Representante salvo", "Os poderes de representação foram registrados.");
      router.refresh();
    });
  }

  function linkUser(item: LegalRepresentativeRecord, profileId: string): void {
    startTransition(async () => {
      const result = await setRepresentativeUserLinkAction(item.id, profileId || null);
      if ("error" in result) { notify.error("Não foi possível vincular o usuário", result.error); return; }
      notify.success(profileId ? "Usuário vinculado" : "Vínculo removido", "Só o usuário vinculado, autenticado, confirma a assinatura deste representante.");
      router.refresh();
    });
  }

  function toggleActive(item: LegalRepresentativeRecord): void {
    startTransition(async () => {
      const result = await setLegalRepresentativeActiveAction(item.id, !item.active);
      if ("error" in result) { notify.error("Não foi possível alterar o representante", result.error); return; }
      notify.success(item.active ? "Representante desativado" : "Representante reativado", "A alteração foi registrada na auditoria.");
      router.refresh();
    });
  }

  function upload(item: LegalRepresentativeRecord, file: File | undefined): void {
    if (!file) return;
    const data = new FormData();
    data.set("representativeId", item.id);
    data.set("file", file);
    startTransition(async () => {
      const result = await uploadRepresentativeSignatureAction(data);
      if (fileRefs.current[item.id]) fileRefs.current[item.id]!.value = "";
      if ("error" in result) { notify.error("Não foi possível enviar a assinatura", result.error); return; }
      setPreview(null);
      notify.success("Assinatura gráfica salva", "Armazenada em área privada. Ela é só a imagem — a assinatura exige confirmação explícita.");
      router.refresh();
    });
  }

  function viewSignature(item: LegalRepresentativeRecord): void {
    startTransition(async () => {
      const result = await getRepresentativeSignatureUrlAction(item.id);
      if ("error" in result) { notify.error("Não foi possível exibir a assinatura", result.error); return; }
      setPreview({ id: item.id, url: result.url });
    });
  }

  function removeSignature(item: LegalRepresentativeRecord): void {
    startTransition(async () => {
      const result = await removeRepresentativeSignatureAction(item.id);
      if ("error" in result) { notify.error("Não foi possível remover a assinatura", result.error); return; }
      setPreview(null);
      notify.success("Assinatura removida", "O vínculo foi removido e o evento registrado na auditoria.");
      router.refresh();
    });
  }

  function repField(name: keyof Omit<RepEditor, "id" | "isDefault" | "representationRule" | "powersDescription">, label: string, type = "text", span?: 2): JSX.Element {
    return (
      <label className={`form-field${span === 2 ? " form-field--span2" : ""}`}>
        <span className="field-label">{label}</span>
        <input type={type} value={rep?.[name] ?? ""} aria-invalid={repErrors[name] ? true : undefined} inputMode={name === "cpf" ? "numeric" : name === "phone" ? "tel" : undefined} placeholder={name === "cpf" ? "000.000.000-00" : name === "phone" ? "(48) 99999-9999" : undefined}
          maxLength={name === "cpf" ? 14 : name === "phone" ? 15 : undefined}
          onChange={(e) => { const raw = e.target.value; const value = name === "cpf" ? maskCpfInput(raw) : name === "phone" ? maskBrazilPhoneInput(raw) : raw; setRep((current) => current && ({ ...current, [name]: value })); }} />
        {repErrors[name] ? <span className="field-error" role="alert">{repErrors[name]}</span> : null}
      </label>
    );
  }

  return (
    <>
      <section className="form-section form-section--first">
        <h2>Dados da empresa (CONTRATADA)</h2>
        <p className="helper-text">
          Estes dados alimentam o cabeçalho dos contratos. São independentes do emissor fiscal da NFS-e.
        </p>
        <div className="form-grid form-grid--4">
          {field("legalName", "Razão social", { span: 2 })}
          {field("tradeName", "Nome fantasia")}
          {field("cnpj", "CNPJ", { placeholder: "00.000.000/0000-00" })}
          {field("stateRegistration", "Inscrição estadual")}
          {field("municipalRegistration", "Inscrição municipal")}
          {field("email", "E-mail institucional")}
          {field("phone", "Telefone")}
          {field("addressStreet", "Logradouro", { span: 2 })}
          {field("addressNumber", "Número")}
          {field("addressComplement", "Complemento")}
          {field("addressDistrict", "Bairro")}
          {field("addressCity", "Cidade")}
          {field("addressState", "UF")}
          {field("addressZip", "CEP")}
          {field("website", "Site", { span: 2 })}
        </div>
        <div className="form-actions">
          <button type="button" className="form-action-primary" disabled={pending} onClick={saveCompany}>
            {pending ? "Salvando…" : "Salvar dados da empresa"}
          </button>
        </div>
      </section>

      <section className="form-section">
        <h2>Representante(s) legal(is)</h2>
        <p className="helper-text">
          Quem pode assinar pela empresa em contratos <strong>institucionais</strong>. O PNG é apenas a imagem da assinatura:
          nenhuma assinatura é aplicada sem confirmação explícita do representante (etapa futura). A imagem fica em
          armazenamento privado e só aparece para administradores.
        </p>
        <div className="form-actions">
          <button type="button" className="form-action-primary" disabled={pending} onClick={() => { setRepErrors({}); setRep({ ...EMPTY_REP }); }}>
            + Novo representante
          </button>
        </div>

        {representatives.length === 0 ? (
          <p className="helper-text" style={{ marginTop: 12 }}>Nenhum representante cadastrado.</p>
        ) : (
          <ul className="destaques-list" style={{ marginTop: 12 }}>
            {representatives.map((item) => (
              <li className="destaques-item" key={item.id}>
                <div className="destaques-item-body">
                  <span className="materia-title">
                    {item.full_name} — {item.role_title}
                    {item.is_default ? " · padrão" : ""}
                    {item.active ? "" : " · inativo"}
                  </span>
                  <span className="helper-text">
                    CPF {maskCpf(item.cpf)} · {item.representation_rule === "individual" ? "assina isoladamente" : "assina em conjunto"}
                    {item.powers_valid_until ? ` · poderes até ${item.powers_valid_until.split("-").reverse().join("/")}` : ""}
                    {" · "}
                    {item.signature_sha256
                      ? `PNG cadastrado (${Math.round((item.signature_bytes ?? 0) / 1024)} KB, hash ${item.signature_sha256.slice(0, 8)}…)`
                      : "sem PNG de assinatura"}
                  </span>
                  <span className="helper-text">{item.powers_description}</span>
                  <label className="helper-text" style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                    Usuário que confirma a assinatura:
                    <select value={item.profile_id ?? ""} disabled={pending} onChange={(e) => linkUser(item, e.target.value)} aria-label={`Usuário vinculado a ${item.full_name}`}>
                      <option value="">— não vinculado (não poderá assinar) —</option>
                      {users.map((user) => (<option key={user.id} value={user.id}>{user.name}</option>))}
                    </select>
                  </label>
                  {preview?.id === item.id ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview.url} alt={`Assinatura gráfica de ${item.full_name}`} style={{ maxWidth: 320, maxHeight: 120, background: "#fff", border: "1px solid #ddd", marginTop: 6 }} />
                  ) : null}
                </div>
                <div className="form-actions">
                  <button type="button" disabled={pending} onClick={() => {
                    setRepErrors({});
                    setRep({
                      id: item.id, fullName: item.full_name, cpf: maskCpfInput(item.cpf), roleTitle: item.role_title,
                      nationality: item.nationality ?? "", email: item.email ?? "", phone: maskBrazilPhoneInput(item.phone),
                      representationRule: item.representation_rule, powersDescription: item.powers_description,
                      powersEvidenceNote: item.powers_evidence_note ?? "", powersValidFrom: item.powers_valid_from ?? "",
                      powersValidUntil: item.powers_valid_until ?? "", isDefault: item.is_default,
                    });
                  }}>Editar</button>
                  <button type="button" disabled={pending} onClick={() => toggleActive(item)}>{item.active ? "Desativar" : "Reativar"}</button>
                  <button type="button" disabled={pending} onClick={() => fileRefs.current[item.id]?.click()}>
                    {item.signature_sha256 ? "Trocar PNG" : "Enviar PNG"}
                  </button>
                  <input
                    ref={(node) => { fileRefs.current[item.id] = node; }}
                    type="file"
                    accept="image/png"
                    style={{ display: "none" }}
                    aria-label={`Enviar PNG da assinatura de ${item.full_name}`}
                    onChange={(e) => upload(item, e.target.files?.[0])}
                  />
                  {item.signature_sha256 ? (
                    <>
                      <button type="button" disabled={pending} onClick={() => viewSignature(item)}>Ver assinatura</button>
                      <button type="button" disabled={pending} onClick={() => removeSignature(item)}>Remover PNG</button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {rep ? (
        <section className="form-section">
          <h2>{rep.id ? "Editar representante" : "Novo representante"}</h2>
          <div className="form-grid form-grid--4">
            {repField("fullName", "Nome completo", "text", 2)}
            {repField("cpf", "CPF")}
            {repField("nationality", "Nacionalidade")}
            {repField("roleTitle", "Cargo / qualificação", "text", 2)}
            {repField("email", "E-mail", "email")}
            {repField("phone", "Telefone")}
            <label className="form-field">
              <span className="field-label">Regra de representação</span>
              <select value={rep.representationRule} onChange={(e) => setRep({ ...rep, representationRule: e.target.value as "individual" | "joint" })}>
                <option value="individual">Assina isoladamente</option>
                <option value="joint">Assina em conjunto com outro(s)</option>
              </select>
            </label>
            {repField("powersValidFrom", "Poderes válidos a partir de", "date")}
            {repField("powersValidUntil", "Poderes válidos até", "date")}
            <label className="form-field form-field--check">
              <input type="checkbox" checked={rep.isDefault} onChange={(e) => setRep({ ...rep, isDefault: e.target.checked })} />
              Representante padrão dos contratos institucionais
            </label>
            <label className="form-field form-field--wide">
              <span className="field-label">Poderes de representação (ex.: contrato social, cláusula, alcance)</span>
              <textarea rows={3} aria-invalid={repErrors.powersDescription ? true : undefined} value={rep.powersDescription} onChange={(e) => setRep({ ...rep, powersDescription: e.target.value })} />
              {repErrors.powersDescription ? <span className="field-error" role="alert">{repErrors.powersDescription}</span> : null}
            </label>
            <label className="form-field form-field--wide">
              <span className="field-label">Documento que comprova os poderes (referência: ata, procuração, contrato social)</span>
              <input value={rep.powersEvidenceNote} onChange={(e) => setRep({ ...rep, powersEvidenceNote: e.target.value })} />
            </label>
          </div>
          <div className="form-actions">
            <button type="button" className="form-action-primary" disabled={pending} onClick={saveRep}>
              {pending ? "Salvando…" : "Salvar representante"}
            </button>
            <button type="button" onClick={() => setRep(null)}>Cancelar</button>
          </div>
        </section>
      ) : null}
    </>
  );
}
