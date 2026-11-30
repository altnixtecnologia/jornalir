"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveCommercialPackageTermsAction } from "../../app/sistema/publicidade/vendas/[id]/commercial-terms-actions";
import {
  AUTO_RENEWAL_BLOCKED_MESSAGE, TERMS_POLICY, lateChargesText, renewalRuleText, validateContractTerms,
  type ContractTerms, type TermsRelevance,
} from "../../lib/contracts/commercialContractTerms";
import { notify } from "../../lib/feedback/notify";

export interface CommercialTermsReviewView {
  terms: ContractTerms; saved: boolean; confirmedAt: string | null; defaultsPersisted: boolean; relevance: TermsRelevance;
  parties: { contractee: string; contractor: string | null };
  services: Array<{ title: string; channel: string; price: string; period: string }>;
  total: string; payment: string | null; installments: string | null; vigencia: string | null; nonMonetary: string | null; warnings: string[];
}
interface PreviewLink { label: string; href: string }

type Form = Record<string, string>;
const toForm = (t: ContractTerms): Form => ({
  lateFeePercent: String(t.lateFeePercent), monthlyInterestPercent: String(t.monthlyInterestPercent),
  suspensionGraceDays: String(t.suspensionGraceDays), cancellationNoticeDays: String(t.cancellationNoticeDays),
  materialLeadHours: String(t.materialLeadHours), jurisdiction: t.jurisdiction, autoRenewal: t.autoRenewal ? "yes" : "no",
  unavailabilityCompensation: t.unavailabilityCompensation, partialCancellationRule: t.partialCancellationRule,
  rentalDeposit: t.rentalDeposit ?? "R$ 0,00", rentalLateDailyFee: t.rentalLateDailyFee ?? "R$ 0,00", rentalLogistics: t.rentalLogistics ?? "",
});
const payload = (f: Form): Record<string, unknown> => ({ ...f, autoRenewal: f.autoRenewal === "yes" });

/**
 * Etapa de revisão da contratação, antes da geração definitiva do contrato. Mostra o que já vem preenchido
 * (partes, serviços, valores, pagamento, vigência) e só os campos pertinentes aos serviços selecionados.
 * "Finalizar" grava as condições EFETIVAMENTE ACORDADAS desta contratação (independentes dos padrões futuros).
 */
export function CommercialTermsReview({
  saleId, packageId, view, editable, previewLinks, onBack,
}: {
  saleId: string; packageId: string; view: CommercialTermsReviewView; editable: boolean;
  /** Minutas de conferência (PDF, não assinável); o link só funciona com modelo escolhido. */
  previewLinks: PreviewLink[]; onBack: () => void;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState<Form>(() => toForm(view.terms));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [previewReady, setPreviewReady] = useState(false);
  const r = view.relevance;
  const set = (key: string, value: string): void => { setForm((old) => ({ ...old, [key]: value })); setPreviewReady(false); };
  const disabled = !editable || pending;
  const n = (v: string): number => Number(v.replace(",", "."));
  const current = {
    lateFeePercent: n(form.lateFeePercent), monthlyInterestPercent: n(form.monthlyInterestPercent),
    autoRenewal: form.autoRenewal === "yes", cancellationNoticeDays: n(form.cancellationNoticeDays),
  };
  const charges = Number.isFinite(current.lateFeePercent) && Number.isFinite(current.monthlyInterestPercent)
    ? lateChargesText(current) : "Informe multa e juros.";

  function run(confirm: boolean, then?: () => void): void {
    // Mesma validação do servidor e do banco, antes de enviar.
    const local = validateContractTerms(payload(form), confirm ? r : undefined);
    if (!local.ok) { setErrors(local.errors); notify.error("Condições não salvas", "Corrija os campos destacados."); return; }
    startTransition(async () => {
      try {
        const result = await saveCommercialPackageTermsAction(packageId, saleId, payload(form), confirm);
        if ("error" in result) { setErrors(result.fieldErrors ?? {}); notify.error("Condições não salvas", result.error); return; }
        setErrors({});
        if (confirm) notify.success("Condições finalizadas", "As condições ficaram gravadas nesta contratação.");
        then?.();
        router.refresh();
      } catch (reason) {
        notify.error("Condições não salvas", reason instanceof Error ? reason.message : "Não foi possível salvar.");
      }
    });
  }

  const field = (key: string, label: string, props: { numeric?: boolean; suffix?: string; wide?: boolean; area?: boolean } = {}): JSX.Element => (
    <label className="form-field" style={props.wide ? { gridColumn: "1 / -1" } : undefined}>
      <span className="field-label">{label}{props.suffix ? " (" + props.suffix + ")" : ""}</span>
      {props.area
        ? <textarea rows={2} maxLength={1000} disabled={disabled} value={form[key]} onChange={(e) => set(key, e.target.value)} />
        : <input type="text" inputMode={props.numeric ? "decimal" : undefined} maxLength={props.numeric ? 8 : 500}
            disabled={disabled} value={form[key]} onChange={(e) => set(key, e.target.value)} />}
      {errors[key] ? <span role="alert" className="form-error">{errors[key]}</span> : null}
    </label>
  );

  return (
    <div className="form-section" aria-labelledby="revisao-condicoes">
      <h3 id="revisao-condicoes">Revisão da contratação</h3>
      {view.warnings.map((w, i) => <p key={i} role="status" className="helper-text"><strong>Atenção:</strong> {w}</p>)}
      <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.5rem 1.25rem", margin: 0 }}>
        <div><dt className="field-label">Contratante</dt><dd style={{ margin: 0 }}>{view.parties.contractee}</dd></div>
        <div><dt className="field-label">Contratada</dt><dd style={{ margin: 0 }}>{view.parties.contractor ?? "Não cadastrada (Configurações → Dados da empresa)"}</dd></div>
        <div><dt className="field-label">Valor total</dt><dd style={{ margin: 0 }}>{view.total}</dd></div>
        <div><dt className="field-label">Vigência</dt><dd style={{ margin: 0 }}>{view.vigencia ?? "A definir nos serviços"}</dd></div>
        <div style={{ gridColumn: "1 / -1" }}><dt className="field-label">Pagamento</dt>
          <dd style={{ margin: 0 }}>{view.payment ?? "A definir na venda"}{view.installments ? " " + view.installments : ""}</dd></div>
        {view.nonMonetary ? (
          <div style={{ gridColumn: "1 / -1" }}><dt className="field-label">Condições da permuta, comodato ou cortesia (descrição da venda)</dt>
            <dd style={{ margin: 0 }}>{view.nonMonetary}</dd></div>
        ) : null}
      </dl>
      <ul className="helper-text" style={{ margin: "0.5rem 0" }}>
        {view.services.map((s, i) => <li key={i}>{s.title} · {s.price} · {s.period}</li>)}
      </ul>
      {!view.saved && editable ? (
        <p className="helper-text">Preenchido com os padrões atuais. Ao finalizar, estes valores ficam gravados nesta contratação e não mudam
          se os padrões forem alterados depois.{view.defaultsPersisted ? "" : " (Padrões ainda não cadastrados no banco: valores definidos pelo proprietário.)"}</p>
      ) : null}
      <div className="form-grid">
        {field("lateFeePercent", "Multa por atraso", { numeric: true, suffix: `%, máximo ${TERMS_POLICY.maxLateFeePercent}` })}
        {field("monthlyInterestPercent", "Juros mensais", { numeric: true, suffix: `% ao mês, máximo ${TERMS_POLICY.maxMonthlyInterestPercent}` })}
        {field("suspensionGraceDays", "Tolerância para suspensão por inadimplência", { numeric: true, suffix: "dias" })}
        {r.recurring ? field("cancellationNoticeDays", "Aviso prévio para cancelamento", { numeric: true, suffix: "dias" }) : null}
        {r.material ? field("materialLeadHours", "Entrega do material publicitário", { numeric: true, suffix: "horas de antecedência" }) : null}
        <label className="form-field">
          <span className="field-label">Renovação automática</span>
          <select disabled={disabled} value={form.autoRenewal} onChange={(e) => set("autoRenewal", e.target.value)}>
            <option value="no">Desativada</option><option value="yes" disabled>Ativada (indisponível)</option>
          </select>
          <span className="helper-text">{AUTO_RENEWAL_BLOCKED_MESSAGE}</span>
          {errors.autoRenewal ? <span role="alert" className="form-error">{errors.autoRenewal}</span> : null}
        </label>
        {field("jurisdiction", "Foro")}
        {r.compensation ? field("unavailabilityCompensation", "Compensação por indisponibilidade técnica", { area: true, wide: true }) : null}
        {r.partialCancellation ? field("partialCancellationRule", "Cancelamento parcial de pacote", { area: true, wide: true }) : null}
        {r.rental ? (
          <>
            {field("rentalDeposit", "Caução (locação)")}
            {field("rentalLateDailyFee", "Diária de atraso (locação)")}
            {field("rentalLogistics", "Retirada e entrega (locação)")}
          </>
        ) : null}
      </div>
      <p className="helper-text"><strong>Encargos:</strong> {charges} <strong>Renovação:</strong> {renewalRuleText(current)}</p>
      <p className="helper-text">Suspensão e restabelecimento: por serviço, após a tolerância acima e somente por cobrança vencida do próprio
        serviço; regularizado o pagamento, o serviço é restabelecido. O contrato permanente do Informativo Regional não é suspenso.</p>
      {previewReady && previewLinks.length > 0 ? (
        <ul className="helper-text">
          {previewLinks.map((l) => (
            <li key={l.href}><a href={l.href} target="_blank" rel="noreferrer">{l.label} (PDF de conferência, não assinável)</a></li>
          ))}
        </ul>
      ) : previewReady ? <p className="helper-text">Escolha o modelo jurídico de cada documento para abrir a prévia do contrato.</p> : null}
      <div className="form-actions">
        <button type="button" onClick={onBack} disabled={pending}>Voltar</button>
        {editable ? (
          <>
            <button type="button" disabled={pending} onClick={() => run(false, () => setPreviewReady(true))}>Prévia do contrato</button>
            <button type="button" disabled={pending} onClick={() => run(true, onBack)}>Finalizar</button>
          </>
        ) : null}
      </div>
    </div>
  );
}
