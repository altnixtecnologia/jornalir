"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { registerExternalCommercialContractAction } from "../../app/sistema/publicidade/vendas/[id]/external-contract-actions";
import { EXTERNAL_METHOD_LABELS, EXTERNAL_SIGNATURE_METHODS, type ExternalSignatureMethod } from "../../lib/contracts/externalContractInput";
import { notify } from "../../lib/feedback/notify";

export interface ExternalContractRecordView {
  id: string; signature_method: ExternalSignatureMethod; signed_on: string; valid_from: string | null; valid_until: string | null;
  parties: Array<{ name: string; role: string }>; document_sha256: string; size_bytes: number; original_filename: string | null;
  origin_system: string; origin_reference: string | null; created_at: string; superseded_at: string | null; notes: string | null;
}

const day = (value: string | null): string => (value ? value.slice(8, 10) + "/" + value.slice(5, 7) + "/" + value.slice(0, 4) : "—");

/**
 * Contrato assinado ou elaborado fora do sistema (assinador próprio, Gov.br, cartório, documento externo).
 * O PDF original e os dados ficam centralizados no Jornal IR; o histórico é preservado (correção = novo registro).
 */
export function ExternalContractPanel({ saleId, records, canRegister }: { saleId: string; records: ExternalContractRecordView[]; canRegister: boolean }): JSX.Element {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [replaces, setReplaces] = useState("");
  const [platform, setPlatform] = useState(false);
  const active = records.filter((record) => !record.superseded_at);

  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    if (replaces) data.set("replaces", replaces);
    start(async () => {
      const result = await registerExternalCommercialContractAction(saleId, data);
      if ("error" in result) { notify.error("Contrato externo não registrado", result.error); return; }
      notify.success("Contrato externo registrado", "Documento original e histórico ficaram centralizados no Jornal IR.");
      formRef.current?.reset(); setOpen(false); setReplaces(""); setPlatform(false);
      router.refresh();
    });
  }

  return (
    <section className="form-section" aria-labelledby="contrato-externo">
      <h2 id="contrato-externo">Contrato assinado fora do sistema</h2>
      <p className="helper-text">Use quando o contrato foi elaborado ou assinado externamente (assinador próprio, Gov.br, cartório ou documento externo). O PDF original, a data de assinatura, a vigência e as partes ficam guardados aqui, com histórico; nada é apagado ou sobrescrito.</p>
      {records.length === 0 ? <p className="helper-text">Nenhum contrato externo registrado para esta venda.</p> : (
        <ul style={{ display: "grid", gap: 8, padding: 0, listStyle: "none" }}>
          {records.map((record) => (
            <li key={record.id} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 12, opacity: record.superseded_at ? 0.65 : 1 }}>
              <strong>{EXTERNAL_METHOD_LABELS[record.signature_method]}</strong>
              {record.superseded_at ? <span className="helper-text"> · substituído em {day(record.superseded_at.slice(0, 10))}</span> : <span className="helper-text"> · vigente no cadastro</span>}
              <div className="helper-text">Assinado em {day(record.signed_on)} · Vigência {day(record.valid_from)} a {day(record.valid_until)} · {record.parties.map((p) => p.name + " (" + p.role + ")").join("; ")}</div>
              <div className="helper-text">Arquivo {record.original_filename ?? "PDF"} · {(record.size_bytes / 1024).toFixed(0)} KB · SHA-256 {record.document_sha256.slice(0, 16)}…
                {record.origin_system === "altnix_platform" ? " · vínculo com o Platform: " + record.origin_reference : ""}</div>
              {record.notes ? <div className="helper-text">{record.notes}</div> : null}
              <div className="form-actions">
                <a href={"/sistema/publicidade/vendas/" + saleId + "/contrato-externo/" + record.id} target="_blank" rel="noopener noreferrer">Abrir PDF original</a>
                {canRegister && !record.superseded_at ? <button type="button" onClick={() => { setReplaces(record.id); setOpen(true); }}>Registrar correção</button> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canRegister && !open ? <div className="form-actions"><button type="button" onClick={() => { setReplaces(""); setOpen(true); }}>{active.length ? "Registrar outro contrato externo" : "Registrar contrato externo"}</button></div> : null}
      {canRegister && open ? (
        <form ref={formRef} onSubmit={submit} className="form-grid">
          {replaces ? <p className="helper-text" style={{ gridColumn: "1 / -1" }} role="status">Este registro substituirá o anterior; o anterior continua no histórico.</p> : null}
          <label className="form-field"><span className="field-label">Forma de assinatura</span>
            <select name="method" required defaultValue="">
              <option value="" disabled>Selecione</option>
              {EXTERNAL_SIGNATURE_METHODS.map((method) => <option key={method} value={method}>{EXTERNAL_METHOD_LABELS[method]}</option>)}
            </select></label>
          <label className="form-field"><span className="field-label">Data da assinatura</span><input type="date" name="signedOn" required max={new Date().toISOString().slice(0, 10)} /></label>
          <label className="form-field"><span className="field-label">Início da vigência</span><input type="date" name="validFrom" /></label>
          <label className="form-field"><span className="field-label">Fim da vigência</span><input type="date" name="validUntil" /></label>
          <label className="form-field" style={{ gridColumn: "1 / -1" }}><span className="field-label">Partes (uma por linha: Nome | papel)</span>
            <textarea name="parties" rows={3} required maxLength={2000} placeholder={"Padaria Sol Ltda | contratante\nInformativo Regional | contratada"} /></label>
          <label className="form-field" style={{ gridColumn: "1 / -1" }}><span className="field-label">PDF do contrato (até 15 MB)</span><input type="file" name="file" accept="application/pdf" required /></label>
          <label className="form-field"><span className="field-label">Origem</span>
            <select name="originSystem" value={platform ? "altnix_platform" : "jornalir"} onChange={(e) => setPlatform(e.target.value === "altnix_platform")}>
              <option value="jornalir">Jornal IR</option><option value="altnix_platform">Contrato já existente no Platform (apenas vínculo)</option>
            </select></label>
          {platform ? <label className="form-field"><span className="field-label">Referência no Platform</span><input type="text" name="originReference" maxLength={120} required /></label> : null}
          <label className="form-field" style={{ gridColumn: "1 / -1" }}><span className="field-label">Observações</span><textarea name="notes" rows={2} maxLength={1000} /></label>
          <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
            <button type="button" disabled={pending} onClick={() => { setOpen(false); setReplaces(""); }}>Cancelar</button>
            <button type="submit" disabled={pending}>{pending ? "Registrando…" : "Registrar"}</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
