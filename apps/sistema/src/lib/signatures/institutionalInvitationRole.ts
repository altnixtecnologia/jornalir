import "server-only";
import type { createSupabaseAdminClient } from "../supabase/admin";
import type { ExternalRole } from "./externalSignaturePlacement";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

/**
 * Função do participante de um convite INSTITUCIONAL. Decisão do proprietário (01/12/2026): contratos assinados
 * eletronicamente pelo sistema não têm testemunhas — todo convite ao cliente é do CONTRATANTE (o representante legal
 * assina em nome da parte). Não depende de coluna nova (a migration de funções, preparada em 03/12, foi descartada
 * antes de qualquer aplicação).
 */
export async function institutionalInvitationRole(_admin: AdminClient, _invitationId: string): Promise<ExternalRole> {
  return "contratante";
}

/**
 * Posição do convite entre os convites da mesma rodada (1, 2…), pela ordem de CADASTRO — nunca pela ordem de
 * assinatura. Convites revogados não contam. Convite sem rodada = posição 1.
 */
export async function institutionalPositionInRole(
  admin: AdminClient, invitation: { id: string; request_id?: string | null }, _role: ExternalRole,
): Promise<number> {
  if (!invitation.request_id) return 1;
  const { data } = await admin.from("contract_signature_invitations")
    .select("id,created_at,status").eq("request_id", invitation.request_id).neq("status", "revoked")
    .order("created_at").order("id");
  return Math.max(1, (data ?? []).findIndex((row) => row.id === invitation.id) + 1);
}
