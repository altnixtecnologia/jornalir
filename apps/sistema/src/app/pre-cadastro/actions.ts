"use server";

// Pré-cadastro (06/12/2026) — envio pelo próprio cliente. Página pública, sem sessão: o visitante só possui o
// token (256 bits, guardado no banco apenas como hash, 72 h, uso único, revogável). Nenhum dado existente é lido
// ou devolvido. A gravação é feita pela camada de serviço chamando submit_client_pre_registration, que repete
// todas as validações e só aceita campos cadastrais; os dados ficam em conferência interna.
import { clientCompletionTokenHash, findPreRegistrationToken, preRegistrationTokenUsable } from "../../lib/clientes/clientCompletionTokens";
import { validatePreRegistrationData, type PreRegistrationPayload } from "../../lib/clientes/preRegistration";
import { createSupabaseAdminClient } from "../../lib/supabase/admin";
import { databaseErrorMessage } from "../../lib/errors/databaseErrorMessage";

export async function submitPreRegistrationAction(token: string, raw: PreRegistrationPayload & { website?: string }): Promise<{ error: string } | { ok: true }> {
  try {
    // Campo-isca invisível: robôs costumam preenchê-lo. Resposta neutra, nada é gravado.
    if (raw && typeof raw === "object" && typeof raw.website === "string" && raw.website.trim()) return { ok: true };
    const row = await findPreRegistrationToken(token);
    if (!row || !preRegistrationTokenUsable(row)) return { error: "Este link venceu, foi revogado ou já foi utilizado. Peça um novo link à equipe do Informativo Regional." };
    const { website: _ignored, ...data } = raw ?? {};
    const checked = validatePreRegistrationData(data);
    if ("error" in checked) return checked;
    const { error } = await createSupabaseAdminClient().rpc("submit_client_pre_registration", {
      p_token_sha256: clientCompletionTokenHash(token), p_data: checked.data,
    });
    if (error) {
      if (error.code === "22023") return { error: databaseErrorMessage(error, { context: "pre-cadastro.publico", fallback: "Confira os dados informados e tente novamente." }) };
      return { error: "Este link venceu, foi revogado ou já foi utilizado. Peça um novo link à equipe do Informativo Regional." };
    }
    return { ok: true };
  } catch {
    return { error: "Não foi possível enviar agora. Tente novamente em alguns minutos." };
  }
}
