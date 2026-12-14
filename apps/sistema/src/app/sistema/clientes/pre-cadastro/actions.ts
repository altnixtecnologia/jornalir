"use server";

// Pré-cadastro (06/12/2026) — ações da equipe. Toda escrita passa pelas funções SECURITY DEFINER da migration
// 20261215100000/20261215101000 (permissão, auditoria e estágio conferidos no banco). O link vai ao cliente pela API
// oficial do WhatsApp (template aprovado), só por ação confirmada da equipe; sem cron, fila periódica ou nova tentativa
// automática. Nada comercial ou financeiro é criado aqui.
import { revalidatePath } from "next/cache";
import { checkModuleAction } from "../../../../lib/permissions/checkModuleAction";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import {
  preRegistrationUrl, PRE_REGISTRATION_LINK_HOURS,
  validatePreRegistrationData, validatePreRegistrationDraft, type PreRegistrationPayload, type PreRegistrationSendStatus,
} from "../../../../lib/clientes/preRegistration";
import {
  isWhatsappPreRegistrationTemplateConfigured, sendWhatsappPreRegistrationTemplate,
} from "../../../../lib/financeiro/whatsappCloudProvider";
import { failureKind } from "../../../../lib/notifications/whatsappErrors";
import { databaseErrorMessage } from "../../../../lib/errors/databaseErrorMessage";

type Result<T = unknown> = { error: string } | ({ ok: true } & T);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Erro de banco/PostgREST -> frase em português (PGRST202 e similares incluídos); diagnóstico só no log do servidor. */
function dbMessage(error: { code?: string; message?: string } | null | undefined, fallback: string): string {
  return databaseErrorMessage(error, { context: "pre-cadastro", fallback, feature: "O pré-cadastro" });
}

function detailPath(clientId: string): string {
  return `/sistema/clientes/${clientId}`;
}

/** Salva o pré-cadastro e devolve o ID (a tela navega para a ficha; "salvar e enviar" gera o link em seguida). */
export async function createPreRegistrationAction(input: { name: string; whatsapp: string; notes?: string }): Promise<Result<{ clientId: string }>> {
  const denied = await checkModuleAction("clientes", "clientes_criar");
  if (denied) return { error: denied };
  const draft = validatePreRegistrationDraft(input);
  if ("error" in draft) return draft;
  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_client_pre_registration", {
    p_name: draft.name, p_whatsapp: draft.whatsapp, p_notes: draft.notes,
  });
  if (error || typeof data !== "string") return { error: dbMessage(error, "Não foi possível salvar o pré-cadastro.") };
  revalidatePath("/sistema/clientes");
  return { ok: true, clientId: data };
}

export async function updatePreRegistrationAction(clientId: string, input: { name: string; whatsapp: string; notes?: string }): Promise<Result> {
  if (!UUID.test(clientId)) return { error: "Identificador inválido." };
  const denied = await checkModuleAction("clientes", "clientes_editar");
  if (denied) return { error: denied };
  const draft = validatePreRegistrationDraft(input);
  if ("error" in draft) return draft;
  const supabase = createSupabaseServerClient();
  const { error } = await supabase.rpc("update_client_pre_registration", {
    p_client: clientId, p_name: draft.name, p_whatsapp: draft.whatsapp, p_notes: draft.notes,
  });
  if (error) return { error: dbMessage(error, "Não foi possível atualizar o pré-cadastro.") };
  revalidatePath(detailPath(clientId));
  return { ok: true };
}

/** Resultado do provedor → estado gravado. Recusa da Meta (definitiva ou transitória) = falha: a mensagem não foi
 * aceita e nada é repetido sozinho. Sem resposta conclusiva = incerto (a Meta pode ter aceitado). */
export async function preRegistrationOutcomeFor(error: unknown): Promise<"failed" | "uncertain"> {
  return failureKind(error) === "ambiguous" ? "uncertain" : "failed";
}

export type PreRegistrationSendResult =
  | { error: string; code?: "uncertain_previous" | "in_progress" | "not_configured" }
  | { ok: true; status: PreRegistrationSendStatus; replay: boolean; message: string };

/**
 * "Enviar cadastro" (modal confirmado): salva os dados pendentes, gera link novo (revoga o anterior) e envia pelo
 * WhatsApp oficial. `requestId` nasce na abertura do modal: cliques repetidos ou repetição da rede com o mesmo
 * pedido nunca disparam outra mensagem. Resultado incerto anterior só é superado com `afterUncertain` explícito.
 */
export async function sendPreRegistrationWhatsappAction(
  clientId: string, draftInput: { name: string; whatsapp: string; notes?: string }, requestId: string, afterUncertain = false,
): Promise<PreRegistrationSendResult> {
  if (!UUID.test(clientId) || !UUID.test(requestId)) return { error: "Identificador inválido." };
  const denied = await checkModuleAction("clientes", "clientes_editar");
  if (denied) return { error: denied };
  if (!isWhatsappPreRegistrationTemplateConfigured()) {
    return { error: "Envio pelo WhatsApp ainda não configurado: o template do pré-cadastro aguarda aprovação na Meta.", code: "not_configured" };
  }
  const draft = validatePreRegistrationDraft(draftInput);
  if ("error" in draft) return draft;
  const supabase = createSupabaseServerClient();

  // 1) Dados pendentes primeiro (o destino do envio é o WhatsApp gravado, não o digitado).
  const { data: current } = await supabase.from("clients").select("full_name,whatsapp").eq("id", clientId).maybeSingle();
  const { data: reg } = await supabase.from("client_pre_registrations").select("internal_notes").eq("client_id", clientId).maybeSingle();
  const row = current as { full_name?: string | null; whatsapp?: string | null } | null;
  const changed = !row || row.full_name !== draft.name || row.whatsapp !== draft.whatsapp
    || ((reg as { internal_notes?: string | null } | null)?.internal_notes ?? null) !== draft.notes;
  if (changed) {
    const saved = await supabase.rpc("update_client_pre_registration", {
      p_client: clientId, p_name: draft.name, p_whatsapp: draft.whatsapp, p_notes: draft.notes,
    });
    if (saved.error) return { error: dbMessage(saved.error, "Não foi possível salvar os dados antes do envio. Nada foi enviado.") };
  }

  // 2) Reserva (idempotente) + link novo.
  const begun = await supabase.rpc("begin_client_pre_registration_whatsapp", {
    p_client: clientId, p_request: requestId, p_after_uncertain: afterUncertain === true,
  });
  if (begun.error) {
    if (begun.error.code === "55000") return { error: dbMessage(begun.error, "O último envio ficou com resultado incerto. Confirme que conferiu com o cliente antes de enviar outro link."), code: "uncertain_previous" };
    if (begun.error.code === "55P03") return { error: dbMessage(begun.error, "Já existe um envio em andamento para este cliente. Aguarde alguns instantes."), code: "in_progress" };
    return { error: dbMessage(begun.error, "Não foi possível preparar o envio. Nada foi enviado.") };
  }
  const reservation = begun.data as { replay?: boolean; status?: PreRegistrationSendStatus; token_id?: string; token?: string; whatsapp?: string } | null;
  if (reservation?.replay) {
    revalidatePath(detailPath(clientId));
    return { ok: true, status: reservation.status ?? "uncertain", replay: true, message: "Este envio já foi processado; nenhuma nova mensagem foi enviada." };
  }
  if (!reservation?.token_id || !reservation.token || !/^[0-9a-f]{64}$/.test(reservation.token) || !reservation.whatsapp) {
    return { error: "Resposta inesperada ao preparar o envio. Confira a ficha antes de tentar novamente." };
  }

  // 3) Envio único pela API oficial e registro do resultado.
  let status: "accepted" | "failed" | "uncertain";
  let messageId: string | null = null;
  let providerError: string | null = null;
  try {
    const sent = await sendWhatsappPreRegistrationTemplate({ toPhone: reservation.whatsapp, link: preRegistrationUrl(reservation.token) });
    messageId = sent.providerMessageId ?? null;
    status = messageId ? "accepted" : "uncertain";
  } catch (error) {
    status = await preRegistrationOutcomeFor(error);
    providerError = error instanceof Error ? error.message.slice(0, 300) : "Falha no envio.";
  }
  const finished = await supabase.rpc("finish_client_pre_registration_whatsapp", {
    p_token_id: reservation.token_id, p_request: requestId, p_status: status, p_message_id: messageId, p_error: providerError,
  });
  revalidatePath(detailPath(clientId));
  if (finished.error) {
    return { ok: true, status: "uncertain", replay: false, message: "A mensagem pode ter sido enviada, mas o resultado não foi gravado. Confira com o cliente antes de reenviar." };
  }
  const message = status === "accepted"
    ? `Link enviado ao WhatsApp do cliente (válido por ${PRE_REGISTRATION_LINK_HOURS} horas).`
    : status === "failed"
      ? "A Meta recusou a mensagem; nada foi entregue. Confira o número e tente novamente."
      : "Sem resposta conclusiva da Meta. Confira com o cliente antes de reenviar; nada será repetido automaticamente.";
  return { ok: true, status, replay: false, message };
}

export async function revokePreRegistrationLinkAction(clientId: string): Promise<Result> {
  if (!UUID.test(clientId)) return { error: "Identificador inválido." };
  const denied = await checkModuleAction("clientes", "clientes_editar");
  if (denied) return { error: denied };
  const supabase = createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_client_pre_registration_link", { p_client: clientId });
  if (error) return { error: dbMessage(error, "Não foi possível revogar o link.") };
  revalidatePath(detailPath(clientId));
  return { ok: true };
}

/** Conferência interna (também "completar manualmente"). Mantém o mesmo ID; duplicidade de CPF/CNPJ é recusada. */
export async function approvePreRegistrationAction(clientId: string, raw: PreRegistrationPayload, confirmed: boolean): Promise<Result> {
  if (!UUID.test(clientId)) return { error: "Identificador inválido." };
  const denied = await checkModuleAction("clientes", "clientes_editar");
  if (denied) return { error: denied };
  if (confirmed !== true) return { error: "Confirme a conferência dos dados antes de concluir." };
  const checked = validatePreRegistrationData(raw);
  if ("error" in checked) return checked;
  const supabase = createSupabaseServerClient();
  const { error } = await supabase.rpc("approve_client_pre_registration", { p_client: clientId, p_data: checked.data, p_confirm: true });
  if (error) {
    if (error.code === "23505") return { error: "Este CPF/CNPJ já pertence a outro cadastro. Confira o cadastro existente; nada foi alterado." };
    return { error: dbMessage(error, "Não foi possível concluir o pré-cadastro.") };
  }
  revalidatePath(detailPath(clientId));
  revalidatePath("/sistema/clientes");
  return { ok: true };
}
