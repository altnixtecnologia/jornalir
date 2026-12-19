"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  markLegacyContractAction, restoreCommercialContractFormalizationAction, waiveCommercialContractAction,
} from "../../app/sistema/publicidade/vendas/[id]/contract-waiver-actions";
import { notify } from "../../lib/feedback/notify";

export interface WaiverEventView { id: string; event_type: "waived" | "restored" | "legacy"; reason: string; occurred_at: string; actor_name: string }
export interface ServiceFormalizationView { service_id: string; service_title: string; formalization_status: "waived" | "legacy_contract" | "document_issued" | "in_preparation" }

const statusLabel: Record<ServiceFormalizationView["formalization_status"], string> = {
  waived: "Contrato dispensado", legacy_contract: "Contrato já existente (antigo)", document_issued: "Contrato formal emitido", in_preparation: "Contrato em preparação",
};
const eventLabel: Record<WaiverEventView["event_type"], string> = {
  waived: "Dispensado", restored: "Contrato formal restaurado", legacy: "Contrato antigo reconhecido",
};
function when(value: string): string {
  return new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

/** Formalização do contrato: identifica quais serviços têm contrato formal, contrato antigo ou formalização dispensada.
 * "Dispensar contrato" é exceção; "Contrato já existente (antigo)" reconhece contrato assinado anteriormente. Nos dois
 * casos venda, serviços e financeiro continuam exatamente iguais; só o novo documento formal deixa de ser emitido. */
export function CommercialContractWaiverPanel({
  saleId, packageId, formalization, packageStatus, waivedAt, waivedByName, waiverReason, hasIssuedDocuments,
  canReview, events, services, nonMonetary = false,
}: {
  saleId: string; packageId: string; formalization: "formal" | "waived" | "legacy";
  packageStatus: "draft" | "pending_legal_review" | "legal_approved";
  waivedAt: string | null; waivedByName: string | null; waiverReason: string | null;
  hasIssuedDocuments: boolean; canReview: boolean; events: WaiverEventView[]; services: ServiceFormalizationView[];
  /** Venda sem cobrança (permuta, comodato ou cortesia): o texto não promete obrigações financeiras que não existem. */
  nonMonetary?: boolean;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [legacyNotes, setLegacyNotes] = useState("");
  const [legacyConfirmed, setLegacyConfirmed] = useState(false);
  const waived = formalization === "waived";
  const legacy = formalization === "legacy";
  const blocked = packageStatus === "legal_approved" || hasIssuedDocuments;
  const valid = reason.trim().length >= 20 && reason.trim().length <= 1000 && confirmed;

  function run(action: Promise<{ error: string } | { ok: true; packageId: string }>, success: string): void {
    startTransition(async () => {
      try {
        const result = await action;
        if ("error" in result) { notify.error("Não foi possível concluir a ação", result.error); return; }
        notify.success("Formalização atualizada", success);
        setReason(""); setConfirmed(false); setLegacyNotes(""); setLegacyConfirmed(false);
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

      {waived || legacy ? (
        <div className="inline-form">
          <p role="status">
            <strong>{legacy ? "Contrato já existente (antigo)" : "Contrato dispensado"}</strong>
            {waivedAt ? <> em {when(waivedAt)}</> : null}{waivedByName ? <> por {waivedByName}</> : null}.
          </p>
          {waiverReason ? <p className="helper-text">{legacy ? "Observações internas" : "Motivo registrado"}: {waiverReason}</p> : null}
          <p className="helper-text">
            {legacy
              ? "O cliente já possui contrato assinado anteriormente: não há emissão de novo contrato nem nova assinatura. A venda, os serviços e todas as obrigações financeiras continuam valendo normalmente (não é comodato, cortesia, permuta nem isenção)."
              : nonMonetary
                ? "Venda sem cobrança (permuta, comodato ou cortesia): nenhum título, cobrança, aviso de vencimento ou suspensão financeira é gerado. A venda e os serviços continuam registrados; apenas o documento formal não será emitido. Registre no motivo acima a contrapartida combinada."
                : "A venda, os serviços e as obrigações financeiras continuam valendo; apenas o documento formal não será emitido."}
          </p>
          {legacy ? (
            <p className="helper-text">
              Anexar o documento antigo é opcional: use <a href="#contrato-externo">Contrato assinado fora do sistema</a> (documento externo).
            </p>
          ) : null}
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
              ? "Já existe contrato emitido: ele é preservado e não pode ser dispensado nem substituído por contrato antigo."
              : "Há aprovação jurídica ativa. Reabra a aprovação antes de dispensar o contrato."}
          </p>
        ) : (
          <>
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
          <details className="inline-form">
            <summary>Contrato já existente (antigo)</summary>
            <p className="helper-text">
              Use quando o cliente já tem contrato assinado anteriormente. Não emite novo contrato nem pede nova assinatura. A
              contratação, os serviços e todas as obrigações financeiras continuam normalmente: não é comodato, cortesia, permuta
              nem isenção. Preencha antes as condições de cada serviço. Anexar o documento antigo é opcional, em
              {" "}<a href="#contrato-externo">Contrato assinado fora do sistema</a>.
            </p>
            <label className="form-field">
              <span className="field-label">Observações internas (opcional, até 1000 caracteres)</span>
              <textarea rows={3} maxLength={1000} value={legacyNotes} disabled={pending} onChange={(e) => setLegacyNotes(e.target.value)} />
            </label>
            <label className="checkbox-field">
              <input type="checkbox" checked={legacyConfirmed} disabled={pending} onChange={(e) => setLegacyConfirmed(e.target.checked)} />
              <span>Confirmo que o cliente já possui contrato assinado anteriormente para estes serviços.</span>
            </label>
            <div className="form-actions">
              <button type="button" disabled={pending || !legacyConfirmed || legacyNotes.trim().length > 1000}
                onClick={() => run(markLegacyContractAction(packageId, saleId, legacyNotes, legacyConfirmed), "Contrato antigo registrado. Serviços e financeiro seguem normalmente.")}>
                Registrar contrato antigo
              </button>
            </div>
          </details>
          </>
        )
      ) : (
        <p className="helper-text">A dispensa e o registro de contrato antigo exigem permissão de revisão no módulo Comercial.</p>
      )}

      {canReview && events.length > 0 ? (
        <details>
          <summary>Histórico da formalização ({events.length})</summary>
          <ul className="helper-text">
            {events.map((event) => (
              <li key={event.id}>
                {when(event.occurred_at)} · {eventLabel[event.event_type] ?? event.event_type} por {event.actor_name}: {event.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
