"use client";

// Pré-cadastro (06/12/2026) na ficha do cliente: envio/reenvio do link pela API oficial do WhatsApp (modal único
// com confirmação), revogação, ajuste dos dados provisórios e conferência interna (aprovação ou conclusão manual).
// O ID do cadastro nunca muda. Nada comercial ou financeiro é criado aqui; o banco recusa contratação e cobrança
// enquanto o pré-cadastro estiver aberto.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { lookupMunicipalityIbge } from "../../lib/municipioIbge";
import {
  approvePreRegistrationAction, revokePreRegistrationLinkAction, sendPreRegistrationWhatsappAction, updatePreRegistrationAction,
} from "../../app/sistema/clientes/pre-cadastro/actions";
import { notify } from "../../lib/feedback/notify";
import {
  applyCepResult, maskBrazilPhoneInput, maskCepInput, PRE_REGISTRATION_SEND_LABELS, PRE_REGISTRATION_STAGE_LABELS,
  type PreRegistrationData, type PreRegistrationPayload, type PreRegistrationSendStatus, type PreRegistrationStage,
} from "../../lib/clientes/preRegistration";
import { RelatedPeopleEditor, rowsFromPeople, rowsToPeople, type PersonRow } from "./RelatedPeopleEditor";
import { PreRegistrationSendDialog } from "./PreRegistrationSendDialog";
import { CEP_STATUS_TEXT, useCepAutofill } from "./useCepAutofill";
import type { CepLookupResult } from "../../lib/cep";

export interface ClientPreRegistrationView {
  clientId: string;
  stage: PreRegistrationStage;
  provisionalName: string;
  whatsapp: string | null;
  internalNotes: string | null;
  submittedData: PreRegistrationPayload | null;
  submittedAt: string | null;
  linkExpiresAt: string | null;
  /** Último envio pela API oficial (aceito, falha, incerto ou em andamento). */
  lastSend?: { status: PreRegistrationSendStatus; at: string } | null;
  duplicate: { id: string; label: string } | null;
}

function when(value: string): string {
  return new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

const REVIEW_ICMS_OPTIONS = [
  { value: "contribuinte", label: "Contribuinte" },
  { value: "isento", label: "Contribuinte isento de IE" },
  { value: "nao_contribuinte", label: "Não contribuinte" },
  { value: "pendente_conferencia", label: "Pendente de conferência" },
] as const;

const REVIEW_FIELDS: Array<{ key: keyof PreRegistrationData; label: string; kind?: "individual" | "company"; type?: string; options?: ReadonlyArray<{ value: string; label: string }> }> = [
  { key: "full_name", label: "Nome completo", kind: "individual" },
  { key: "cpf", label: "CPF", kind: "individual" },
  { key: "birth_date", label: "Data de nascimento", kind: "individual", type: "date" },
  { key: "company_name", label: "Razão social", kind: "company" },
  { key: "trade_name", label: "Nome fantasia", kind: "company" },
  { key: "cnpj", label: "CNPJ", kind: "company" },
  { key: "founding_date", label: "Data de fundação", kind: "company", type: "date" },
  { key: "responsible_name", label: "Responsável", kind: "company" },
  { key: "email", label: "E-mail", type: "email" },
  { key: "fiscal_email", label: "E-mail fiscal (NFS-e)", type: "email" },
  { key: "phone_primary", label: "Telefone" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "address_zip", label: "CEP" },
  { key: "address_street", label: "Logradouro" },
  { key: "address_number", label: "Número" },
  { key: "address_complement", label: "Complemento" },
  { key: "address_neighborhood", label: "Bairro" },
  { key: "address_city", label: "Cidade" },
  { key: "address_state", label: "UF" },
  { key: "address_ibge_code", label: "Código IBGE do município" },
  { key: "icms_status", label: "Situação do ICMS", options: REVIEW_ICMS_OPTIONS },
  { key: "state_registration", label: "Inscrição estadual" },
  { key: "municipal_registration", label: "Inscrição municipal" },
];

export function ClientPreRegistrationPanel({ view, canEdit }: { view: ClientPreRegistrationView; canEdit: boolean }): JSX.Element {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sendOpen, setSendOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [afterUncertain, setAfterUncertain] = useState(view.lastSend?.status === "uncertain" || view.lastSend?.status === "sending");
  const requestId = useRef<string | null>(null);
  const [draft, setDraft] = useState({ name: view.provisionalName, whatsapp: maskBrazilPhoneInput(view.whatsapp), notes: view.internalNotes ?? "" });
  const [reviewOpen, setReviewOpen] = useState(view.stage === "aguardando_conferencia");
  const [review, setReview] = useState<PreRegistrationData>(() => {
    const base: PreRegistrationData = view.submittedData ?? { kind: "individual", full_name: view.provisionalName, whatsapp: view.whatsapp ?? "" };
    return { ...base, ...(base.address_zip ? { address_zip: maskCepInput(base.address_zip) } : {}), ...(base.whatsapp ? { whatsapp: maskBrazilPhoneInput(base.whatsapp) } : {}), ...(base.phone_primary ? { phone_primary: maskBrazilPhoneInput(base.phone_primary) } : {}) };
  });
  const [people, setPeople] = useState<PersonRow[]>(() => rowsFromPeople(view.submittedData?.related_people));
  const [authorized, setAuthorized] = useState(view.submittedData?.related_people_authorization === true);
  const [confirmed, setConfirmed] = useState(false);
  const beforeSubmission = view.stage === "pre_cadastro" || view.stage === "aguardando_preenchimento";
  const linkActive = view.stage === "aguardando_preenchimento" && Boolean(view.linkExpiresAt && Date.parse(view.linkExpiresAt) > Date.now());
  const draftChanged = draft.name !== view.provisionalName || draft.whatsapp !== maskBrazilPhoneInput(view.whatsapp) || draft.notes !== (view.internalNotes ?? "");
  const kind = review.kind === "company" ? "company" : "individual";
  // Conferência: o CEP completa só o que a equipe ainda não editou; dados já enviados pelo cliente não são sobrescritos.
  const touched = useRef<Set<string>>(new Set(Object.entries(view.submittedData ?? {}).filter(([key, value]) => key.startsWith("address_") && value).map(([key]) => key)));
  const lastCep = useRef<CepLookupResult | null>(null);
  const cepStatus = useCepAutofill(reviewOpen ? review.address_zip : undefined, (result) => { const previous = lastCep.current; lastCep.current = result; setReview((current) => applyCepResult(current, result, touched.current, previous)); });

  // Conferência: sem código IBGE no pré-cadastro, identifica o município por nome + UF (a equipe vê e pode ajustar).
  useEffect(() => {
    if (!reviewOpen || review.address_ibge_code || (review.address_city ?? "").trim().length < 2 || (review.address_state ?? "").trim().length !== 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lookupMunicipalityIbge(review.address_city ?? "", review.address_state ?? "", controller.signal).then((code) => {
        if (code && !controller.signal.aborted) setReview((current) => (current.address_ibge_code ? current : { ...current, address_ibge_code: code }));
      });
    }, 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [reviewOpen, review.address_ibge_code, review.address_city, review.address_state]);

  function openSend(): void {
    // Um identificador por abertura do modal: confirmar de novo (ou a rede repetir) não envia outra mensagem.
    requestId.current = crypto.randomUUID();
    setSendOpen(true);
  }

  async function confirmSend(): Promise<void> {
    if (sending || !requestId.current) return;
    setSending(true);
    try {
      const result = await sendPreRegistrationWhatsappAction(view.clientId, draft, requestId.current, afterUncertain);
      if ("error" in result) {
        if (result.code === "uncertain_previous") { setAfterUncertain(true); requestId.current = crypto.randomUUID(); }
        notify.error("Envio não realizado", result.error);
        if (result.code !== "uncertain_previous") setSendOpen(false);
        return;
      }
      setSendOpen(false);
      if (result.status === "accepted") notify.success("Cadastro enviado", result.message);
      else notify.error(PRE_REGISTRATION_SEND_LABELS[result.status], result.message);
      setAfterUncertain(result.status === "uncertain");
      router.refresh();
    } finally {
      setSending(false);
    }
  }

  function revoke(): void {
    start(async () => {
      const result = await revokePreRegistrationLinkAction(view.clientId);
      if ("error" in result) { notify.error("Não foi possível revogar o link", result.error); return; }
      notify.success("Link revogado", "O link enviado deixou de funcionar.");
      router.refresh();
    });
  }

  function saveDraft(): void {
    start(async () => {
      const result = await updatePreRegistrationAction(view.clientId, draft);
      if ("error" in result) { notify.error("Não foi possível salvar", result.error); return; }
      notify.success("Pré-cadastro atualizado", "Dados provisórios salvos.");
      router.refresh();
    });
  }

  function approve(): void {
    const parsed = rowsToPeople(people, kind);
    if ("error" in parsed) { notify.error("Confira as pessoas informadas", parsed.error); return; }
    start(async () => {
      const data: PreRegistrationPayload = { kind };
      for (const field of REVIEW_FIELDS) {
        if (field.kind && field.kind !== kind) continue;
        const value = review[field.key];
        if (value && value.trim()) data[field.key] = value;
      }
      if (parsed.people.length) { data.related_people = parsed.people; data.related_people_authorization = authorized; }
      const result = await approvePreRegistrationAction(view.clientId, data, confirmed);
      if ("error" in result) { notify.error("Não foi possível concluir", result.error); return; }
      notify.success("Cadastro completo", "Dados conferidos e gravados no cadastro oficial (mesmo identificador).");
      router.refresh();
    });
  }

  return (
    <section className="form-section form-section--first pre-registration-panel" aria-labelledby="pre-cadastro-titulo">
      <h2 id="pre-cadastro-titulo">
        Pré-cadastro <span className="status-pill status-pill--draft">{PRE_REGISTRATION_STAGE_LABELS[view.stage]}</span>
      </h2>
      <p className="helper-text">
        Enquanto o cadastro não for concluído, contratação, cobranças, serviços e liberação para outros sistemas ficam bloqueados.
        Nenhuma mensagem é enviada automaticamente.
      </p>

      {view.duplicate ? (
        <p role="alert" className="form-error">
          O CPF/CNPJ informado pelo cliente já existe no cadastro{" "}
          <Link href={`/sistema/clientes/${view.duplicate.id}`}>{view.duplicate.label}</Link>. Confira antes de concluir; nada é mesclado
          automaticamente e os dois registros são preservados.
        </p>
      ) : null}

      {beforeSubmission && canEdit ? (
        <>
          <div className="form-grid pre-registration-fields">
            <label className="form-field">
              <span className="field-label">Nome ou identificação provisória</span>
              <input value={draft.name} maxLength={160} disabled={pending} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="form-field">
              <span className="field-label">WhatsApp</span>
              <input value={draft.whatsapp} inputMode="tel" maxLength={15} placeholder="(48) 99999-9999" disabled={pending}
                onChange={(e) => setDraft({ ...draft, whatsapp: maskBrazilPhoneInput(e.target.value) })} />
            </label>
            <label className="form-field pre-registration-fields__wide">
              <span className="field-label">Observações internas</span>
              <textarea rows={2} maxLength={2000} value={draft.notes} disabled={pending} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
            </label>
          </div>
          <div className="materias-toolbar-actions">
            <button type="button" className="secondary-link" disabled={pending || !draftChanged} onClick={saveDraft}>Salvar alterações</button>
            <button type="button" className="form-action-primary" disabled={pending || sending} onClick={openSend}>
              {linkActive ? "Reenviar link" : "Enviar cadastro"}
            </button>
            {linkActive ? <button type="button" className="secondary-link" disabled={pending} onClick={revoke}>Revogar link</button> : null}
            <button type="button" className="secondary-link" disabled={pending} onClick={() => setReviewOpen(true)}>Completar manualmente</button>
          </div>
          {linkActive && view.linkExpiresAt ? <p className="helper-text">Link ativo até {when(view.linkExpiresAt)}.</p> : null}
          {view.stage === "aguardando_preenchimento" && !linkActive ? <p className="helper-text">O último link venceu. Use “Reenviar link”.</p> : null}
          {view.lastSend ? (
            <p className="helper-text">
              Último envio pelo WhatsApp: <strong>{PRE_REGISTRATION_SEND_LABELS[view.lastSend.status]}</strong> em {when(view.lastSend.at)}.
              {view.lastSend.status === "uncertain" ? " Confira com o cliente antes de reenviar; nada é repetido automaticamente." : ""}
            </p>
          ) : null}
          <PreRegistrationSendDialog open={sendOpen} whatsapp={draft.whatsapp} busy={sending} afterUncertain={afterUncertain}
            onConfirm={() => void confirmSend()} onCancel={() => { if (!sending) setSendOpen(false); }} />
        </>
      ) : null}

      {view.stage === "aguardando_conferencia" && view.submittedAt ? (
        <p className="helper-text">Dados enviados pelo cliente em {when(view.submittedAt)}. Confira cada campo antes de concluir.</p>
      ) : null}

      {canEdit && reviewOpen ? (
        <div className="inline-form">
          <h3>{view.stage === "aguardando_conferencia" ? "Conferência dos dados enviados" : "Completar manualmente"}</h3>
          <div className="cadastro-segmented" role="group" aria-label="Tipo de cadastro">
            <button type="button" className={`cadastro-segmented-btn${kind === "individual" ? " is-active" : ""}`} aria-pressed={kind === "individual"}
              disabled={pending} onClick={() => setReview({ ...review, kind: "individual" })}>Pessoa física</button>
            <button type="button" className={`cadastro-segmented-btn${kind === "company" ? " is-active" : ""}`} aria-pressed={kind === "company"}
              disabled={pending} onClick={() => setReview({ ...review, kind: "company" })}>Pessoa jurídica</button>
          </div>
          <div className="form-grid pre-registration-fields pre-registration-fields--review">
            {REVIEW_FIELDS.filter((field) => !field.kind || field.kind === kind).map((field) => (
              <label key={field.key} className="form-field">
                <span className="field-label">{field.label}</span>
                {field.options ? (
                  <select value={review[field.key] ?? ""} disabled={pending}
                    onChange={(e) => setReview({ ...review, [field.key]: e.target.value })}>
                    <option value="">Não informado</option>
                    {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : (
                <input type={field.type ?? "text"} value={review[field.key] ?? ""} disabled={pending}
                  inputMode={field.key === "whatsapp" || field.key === "phone_primary" ? "tel" : undefined}
                  maxLength={field.key === "whatsapp" || field.key === "phone_primary" ? 15 : undefined}
                  onChange={(e) => {
                    if (field.key.startsWith("address_") && field.key !== "address_zip") { if (e.target.value.trim()) touched.current.add(field.key); else touched.current.delete(field.key); }
                    const raw = e.target.value;
                    setReview({ ...review, [field.key]: field.key === "whatsapp" || field.key === "phone_primary" ? maskBrazilPhoneInput(raw) : field.key === "address_zip" ? maskCepInput(raw) : raw });
                  }} />
                )}
                {field.key === "address_zip" && CEP_STATUS_TEXT[cepStatus] ? <span className="helper-text" role="status">{CEP_STATUS_TEXT[cepStatus]}</span> : null}
              </label>
            ))}
          </div>
          <RelatedPeopleEditor kind={kind} rows={people} authorized={authorized} disabled={pending} staff onRows={setPeople} onAuthorized={setAuthorized} />
          <p className="helper-text">Ao concluir, as pessoas conferidas vão para {kind === "individual" ? "o módulo Aniversariantes (familiares)" : "as pessoas vinculadas e, se maiores de 18 anos, para o módulo Aniversariantes"} deste mesmo cliente, sem publicação e com consentimento pendente; duplicidades são ignoradas.{kind === "company" ? " Menores de 18 anos ficam só em pessoas vinculadas (Aniversariantes exige responsável legal)." : ""}</p>
          <label className="checkbox-field">
            <input type="checkbox" checked={confirmed} disabled={pending} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>Conferi os dados. O cadastro passa a ser completo, com o mesmo identificador. Contratos, serviços e cobranças continuam sendo definidos à parte.</span>
          </label>
          <div className="form-actions">
            {view.stage !== "aguardando_conferencia" ? (
              <button type="button" className="secondary-link" disabled={pending} onClick={() => setReviewOpen(false)}>Fechar</button>
            ) : null}
            <button type="button" className="form-action-primary" disabled={pending || !confirmed} onClick={approve}>Concluir cadastro</button>
          </div>
        </div>
      ) : null}
      {!canEdit ? <p className="helper-text">A conferência do pré-cadastro exige permissão de edição no módulo Clientes.</p> : null}
    </section>
  );
}
