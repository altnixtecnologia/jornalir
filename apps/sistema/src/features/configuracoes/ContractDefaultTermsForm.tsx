"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDefaultContractTermsAction } from "../../app/sistema/configuracoes/condicoes-contratuais/actions";
import {
  AUTO_RENEWAL_BLOCKED_MESSAGE, TERMS_POLICY, lateChargesText, renewalRuleText, validateContractTerms, type ContractTerms,
} from "../../lib/contracts/commercialContractTerms";
import { notify } from "../../lib/feedback/notify";

type Form = Record<string, string>;

export function ContractDefaultTermsForm({ initial, persisted }: { initial: ContractTerms; persisted: boolean }): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState<Form>({
    lateFeePercent: String(initial.lateFeePercent), monthlyInterestPercent: String(initial.monthlyInterestPercent),
    suspensionGraceDays: String(initial.suspensionGraceDays), cancellationNoticeDays: String(initial.cancellationNoticeDays),
    materialLeadHours: String(initial.materialLeadHours), jurisdiction: initial.jurisdiction,
    autoRenewal: initial.autoRenewal ? "yes" : "no",
    unavailabilityCompensation: initial.unavailabilityCompensation, partialCancellationRule: initial.partialCancellationRule,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: string, value: string): void => setForm((old) => ({ ...old, [key]: value }));
  const n = (v: string): number => Number(v.replace(",", "."));
  const preview = Number.isFinite(n(form.lateFeePercent)) && Number.isFinite(n(form.monthlyInterestPercent))
    ? lateChargesText({ lateFeePercent: n(form.lateFeePercent), monthlyInterestPercent: n(form.monthlyInterestPercent) })
    : "Informe multa e juros.";

  function save(): void {
    // Mesma validação do servidor e do banco (limites de multa/juros e renovação automática bloqueada).
    const local = validateContractTerms({ ...form, autoRenewal: form.autoRenewal === "yes" });
    if (!local.ok) { setErrors(local.errors); notify.error("Padrões não salvos", "Corrija os campos destacados."); return; }
    startTransition(async () => {
      try {
        const result = await saveDefaultContractTermsAction({ ...form, autoRenewal: form.autoRenewal === "yes" });
        if ("error" in result) { setErrors(result.fieldErrors ?? {}); notify.error("Padrões não salvos", result.error); return; }
        setErrors({});
        notify.success("Padrões salvos", "Valem para novas contratações; contratos existentes não mudam.");
        router.refresh();
      } catch (reason) {
        notify.error("Padrões não salvos", reason instanceof Error ? reason.message : "Não foi possível salvar.");
      }
    });
  }

  const input = (key: string, label: string, numeric = false): JSX.Element => (
    <label className="form-field">
      <span className="field-label">{label}</span>
      <input type="text" inputMode={numeric ? "decimal" : undefined} maxLength={numeric ? 8 : 200} disabled={pending}
        value={form[key]} onChange={(e) => set(key, e.target.value)} />
      {errors[key] ? <span role="alert" className="form-error">{errors[key]}</span> : null}
    </label>
  );
  const area = (key: string, label: string): JSX.Element => (
    <label className="form-field" style={{ gridColumn: "1 / -1" }}>
      <span className="field-label">{label}</span>
      <textarea rows={2} maxLength={1000} disabled={pending} value={form[key]} onChange={(e) => set(key, e.target.value)} />
      {errors[key] ? <span role="alert" className="form-error">{errors[key]}</span> : null}
    </label>
  );

  return (
    <section className="form-section form-section--first">
      {!persisted ? (
        <p role="status" className="helper-text">Os padrões ainda não existem no banco (migration pendente). Exibindo os valores definidos
          pelo proprietário; salvar só será possível depois da migration.</p>
      ) : null}
      <div className="form-grid">
        {input("lateFeePercent", `Multa por atraso (%, máximo ${TERMS_POLICY.maxLateFeePercent})`, true)}
        {input("monthlyInterestPercent", `Juros mensais (% ao mês, máximo ${TERMS_POLICY.maxMonthlyInterestPercent})`, true)}
        {input("suspensionGraceDays", "Tolerância para suspensão por inadimplência (dias, 0 a 30)", true)}
        {input("cancellationNoticeDays", "Aviso prévio para cancelamento de serviços recorrentes (dias)", true)}
        {input("materialLeadHours", "Antecedência para entrega de material publicitário (horas)", true)}
        {input("jurisdiction", "Foro")}
        <label className="form-field">
          <span className="field-label">Renovação automática</span>
          <select disabled={pending} value={form.autoRenewal} onChange={(e) => set("autoRenewal", e.target.value)}>
            <option value="no">Desativada</option><option value="yes" disabled>Ativada (indisponível)</option>
          </select>
          <span className="helper-text">{AUTO_RENEWAL_BLOCKED_MESSAGE}</span>
          {errors.autoRenewal ? <span role="alert" className="form-error">{errors.autoRenewal}</span> : null}
        </label>
        {area("unavailabilityCompensation", "Indisponibilidade técnica — compensação")}
        {area("partialCancellationRule", "Cancelamento parcial de pacote")}
      </div>
      <p className="helper-text"><strong>Encargos no contrato:</strong> {preview} <strong>Renovação:</strong>{" "}
        {renewalRuleText({ autoRenewal: form.autoRenewal === "yes", cancellationNoticeDays: n(form.cancellationNoticeDays) })}</p>
      <p className="helper-text">Locação: caução e diária de atraso são definidas em cada contratação. Permuta, comodato e cortesia usam as
        modalidades já existentes da venda. Multa e juros em 0% não geram encargo financeiro. A tolerância aqui é a condição contratual; a
        suspensão automática segue a política operacional já existente (opt-in, por serviço) e não é ativada por esta tela.</p>
      <div className="form-actions">
        <button type="button" disabled={pending || !persisted} onClick={save}>{pending ? "Salvando…" : "Salvar padrões"}</button>
      </div>
    </section>
  );
}
