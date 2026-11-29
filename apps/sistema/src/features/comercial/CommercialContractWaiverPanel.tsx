"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  restoreCommercialContractFormalizationAction, waiveCommercialContractAction,
} from "../../app/sistema/publicidade/vendas/[id]/contract-waiver-actions";
import { notify } from "../../lib/feedback/notify";

export interface WaiverEventView { id: string; event_type: "waived" | "restored"; reason: string; occurred_at: string; actor_name: string }
export interface ServiceFormalizationView { service_id: string; service_title: string; formalization_status: "waived" | "document_issued" | "in_preparation" }

const statusLabel: Record<ServiceFormalizationView["formalization_status"], string> = {
  waived: "Contrato dispensado", document_issued: "Contrato formal emitido", in_preparation: "Contrato em preparação",
};
function when(value: string): string {
  return new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

/** Formalização do contrato: identifica quais serviços têm contrato formal e quais tiveram a formalização dispensada.
 * "Dispensar contrato" é exceção: venda, serviços e financeiro continuam; só o documento formal deixa de ser exigido. */
export function CommercialContractWaiverPanel({
  saleId, packageId, formalization, packageStatus, waivedAt, waivedByName, waiverReason, hasIssuedDocuments,
  canReview, events, services,
}: {
  saleId: string; packageId: string; formalization: "formal" | "waived";
  packageStatus: "draft" | "pending_legal_review" | "legal_approved";
  waivedAt: string | null; waivedByName: string | null; waiverReason: string | null;
  hasIssuedDocuments: boolean; canReview: boolean; events: WaiverEventView[]; services: ServiceFormalizationView[];
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const waived = formalization === "waived";
  const blocked = packageStatus === "legal_approved" || hasIssuedDocuments;
  const valid = reason.trim().length >= 20 && reason.trim().length <= 1000 && confirmed;

  function run(action: Promise<{ error: string } | { ok: true; packageId: string }>, success: string): void {
    startTransition(async () => {
      try {
        const result = await action;
        if ("error" in result) { notify.error("Não foi possível concluir a ação", result.error); return; }
        notify.success("Formalização atualizada", success);
        setReason(""); setConfirmed(false);
        router.refresh();
      } catch (error) {
        notify.error("Não foi possível concluir a ação", error instanceof Error ? error.message : "Não foi possível concluir a operação.");
      }
    });
  }

  return (
    <section className="form-section" aria-labelledby="formalizacao-contrato">
      <h2 id="formalizacao-contrato">Formalização do contrato</h2>
      {services.length > 0 ? (
        <ul className="helper-text" aria-label="Situação de formalização por serviço">
          {services.map((service) => (
            <li key={service.service_id}><strong>{service.service_title}</strong>: {statusLabel[service.formalization_status]}</li>
          ))}
        </ul>
      ) : null}

      {waived ? (
        <div className="inline-form">
          <p role="status">
            <strong>Contrato dispensado</strong>
            {waivedAt ? <> em {when(waivedAt)}</> : null}{waivedByName ? <> por {waivedByName}</> : null}.
          </p>
          {waiverReason ? <p className="helper-text">Motivo registrado: {waiverReason}</p> : null}
          <p className="helper-text">
            A venda, os serviços e as obrigações financeiras continuam valendo; apenas o documento formal não será emitido.
          </p>
          {canReview ? (
            <>
              <label className="form-field">
                <span className="field-label">Justificativa para restaurar o contrato formal (20 a 1000 caracteres)</span>
                <textarea rows={3} maxLength={1000} value={reason} disabled={pending} onChange={(e) => setReason(e.target.value)} />
              </label>
              <label className="checkbox-field">
                <input type="checkbox" checked={confirmed} disabled={pending} onChange={(e) => setConfirmed(e.target.checked)} />
                <span>Confirmo que a contratação voltará ao fluxo de contrato formal.</span>
              </label>
              <div className="form-actions">
                <button type="button" disabled={pending || !valid}
                  onClick={() => run(restoreCommercialContractFormalizationAction(packageId, saleId, reason, confirmed), "Fluxo de contrato formal restaurado.")}>
                  Restaurar contrato formal
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : canReview ? (
        blocked ? (
          <p className="helper-text">
            {hasIssuedDocuments
              ? "Já existe contrato emitido: ele é preservado e não pode ser dispensado."
              : "Há aprovação jurídica ativa. Reabra a aprovação antes de dispensar o contrato."}
          </p>
        ) : (
          <details className="inline-form">
            <summary>Dispensar contrato (exceção)</summary>
            <p className="helper-text">
              Use somente em situações específicas. A contratação segue sem documento formal; a venda, os serviços, as
              obrigações financeiras e o histórico permanecem. Preencha antes as condições de cada serviço. Ficam
              registrados o responsável, a data, a hora e o motivo, e a decisão pode ser revertida.
            </p>
            <label className="form-field">
              <span className="field-label">Justificativa da dispensa (20 a 1000 caracteres)</span>
              <textarea rows={3} maxLength={1000} value={reason} disabled={pending} onChange={(e) => setReason(e.target.value)} />
            </label>
            <label className="checkbox-field">
              <input type="checkbox" checked={confirmed} disabled={pending} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>Confirmo que esta contratação prosseguirá sem contrato formal.</span>
            </label>
            <div className="form-actions">
              <button type="button" disabled={pending || !valid}
                onClick={() => run(waiveCommercialContractAction(packageId, saleId, reason, confirmed), "Contrato dispensado e registrado.")}>
                Dispensar contrato
              </button>
            </div>
          </details>
        )
      ) : (
        <p className="helper-text">A dispensa de contrato exige permissão de revisão no módulo Comercial.</p>
      )}

      {canReview && events.length > 0 ? (
        <details>
          <summary>Histórico de dispensas ({events.length})</summary>
          <ul className="helper-text">
            {events.map((event) => (
              <li key={event.id}>
                {when(event.occurred_at)} · {event.event_type === "waived" ? "Dispensado" : "Contrato formal restaurado"} por {event.actor_name}: {event.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
