import "server-only";
import type { createSupabaseAdminClient } from "../supabase/admin";
import type { ExternalRole } from "./externalSignaturePlacement";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

/**
 * Função do participante de um convite INSTITUCIONAL (03/12/2026, migration 20261203100000). Antes da migration a
 * coluna não existe: o convite é tratado como CONTRATANTE, exatamente como antes.
 */
export async function institutionalInvitationRole(admin: AdminClient, invitationId: string): Promise<ExternalRole> {
  const { data, error } = await admin.from("contract_signature_invitations").select("signer_role").eq("id", invitationId).maybeSingle();
  if (error || !data) return "contratante";
  return (data as { signer_role?: string }).signer_role === "testemunha" ? "testemunha" : "contratante";
}

/**
 * Posição do convite entre os da MESMA função na mesma rodada (1, 2…), pela ordem de cadastro — nunca pela ordem de
 * assinatura. Convites revogados não contam. Convite sem rodada = posição 1.
 */
export async function institutionalPositionInRole(
  admin: AdminClient, invitation: { id: string; request_id?: string | null }, role: ExternalRole,
): Promise<number> {
  if (!invitation.request_id) return 1;
  const { data, error } = await admin.from("contract_signature_invitations")
    .select("id,created_at,status,signer_role").eq("request_id", invitation.request_id).neq("status", "revoked")
    .order("created_at").order("id");
  if (error || !data) {
    // Sem a coluna de função: mesma lista, todos como CONTRATANTE.
    const { data: rows } = await admin.from("contract_signature_invitations")
      .select("id,created_at,status").eq("request_id", invitation.request_id).neq("status", "revoked").order("created_at").order("id");
    return Math.max(1, (rows ?? []).findIndex((row) => row.id === invitation.id) + 1);
  }
  const same = (data as Array<{ id: string; signer_role?: string }>).filter((row) => (row.signer_role === "testemunha" ? "testemunha" : "contratante") === role);
  return Math.max(1, same.findIndex((row) => row.id === invitation.id) + 1);
}
