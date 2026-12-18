import { createHash } from "node:crypto";
import { serviceRenewsAutomatically } from "./contractComposition";
import type { ContractTerms } from "./commercialContractTerms";

/**
 * Aceite EXPRESSO das condições de continuidade (17/12/2026): quando o documento contém serviço recorrente com
 * renovação automática, o cliente confirma, em item próprio e separado do aceite geral, as condições de renovação por
 * prazo indeterminado e de cancelamento. O texto exibido é gerado no servidor, o mesmo texto é revalidado na
 * assinatura e seu SHA-256 fica gravado na evidência (audit_metadata do convite) e no comprovante.
 */
export interface ContinuityStatement { text: string; sha256: string; cancellationNoticeDays: number }

export function buildContinuityStatement(
  terms: Pick<ContractTerms, "autoRenewal" | "cancellationNoticeDays"> | null | undefined,
  services: Array<{ service_channel: string; source_snapshot: Record<string, unknown> | null; service_recurrence?: string | null; auto_renewal_enabled?: boolean | null }>,
): ContinuityStatement | null {
  if (!terms?.autoRenewal) return null;
  const recurring = services.filter((s) => serviceRenewsAutomatically(s.service_channel, s.source_snapshot?.periodicity, s.service_recurrence, s.auto_renewal_enabled));
  if (!recurring.length) return null;
  const notice = terms.cancellationNoticeDays === 0
    ? "com aviso prévio de 0 (zero) dia, produzindo efeitos na data solicitada"
    : `com aviso prévio de ${terms.cancellationNoticeDays} dias corridos`;
  const scope = recurring.length === services.length
    ? "dos serviços deste contrato"
    : "dos serviços recorrentes identificados como tal na cláusula 2 deste contrato";
  const text = `Declaro que li e aceito expressamente as condições de continuidade ${scope}: ao término do período inicial a vigência renova-se automaticamente, por prazo indeterminado, e posso solicitar o cancelamento a qualquer momento, ${notice}.`;
  return { text, sha256: createHash("sha256").update(text, "utf8").digest("hex"), cancellationNoticeDays: terms.cancellationNoticeDays };
}
