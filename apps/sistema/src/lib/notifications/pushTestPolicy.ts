/**
 * Teste de notificação do próprio dispositivo (05/12/2026) — regras puras (sem rede).
 *
 * O clique em "Enviar teste" é um pedido explícito: o teste vai direto ao dispositivo solicitado, sem passar pela
 * fila (`notification_events`) nem pelas categorias de preferência, e não altera preferências.
 * - Limite: 1 teste por usuário a cada janela de 2 minutos, garantido no banco pela chave primária de
 *   `native_push_rate_limits` (tabela de limites já existente; insert ... on conflict do nothing).
 * - Sem duplicidade: a mesma janela nunca envia duas vezes (cliques repetidos, reenvio do formulário, duas abas);
 *   no aparelho a etiqueta fixa `push-test` substitui um teste anterior em vez de empilhar.
 * - Resultado: "aceito pelo serviço de push" não é recebimento físico; a mensagem diz isso.
 */

export const PUSH_TEST_WINDOW_MS = 2 * 60_000;
export const PUSH_TEST_TAG = "push-test";

/** Texto que entra no hash (sha256) da chave do limite; separado das chaves do app nativo. */
export function pushTestRateSubject(profileId: string): string {
  return "web-push-test:" + profileId;
}

/** Início da janela de 2 min (alinhada ao relógio) em ISO. */
export function pushTestWindowStart(nowMs: number): string {
  return new Date(Math.floor(nowMs / PUSH_TEST_WINDOW_MS) * PUSH_TEST_WINDOW_MS).toISOString();
}

/** Segundos até a próxima janela (para a mensagem de limite). */
export function pushTestRetryAfterSeconds(nowMs: number): number {
  return Math.max(1, Math.ceil((PUSH_TEST_WINDOW_MS - (nowMs % PUSH_TEST_WINDOW_MS)) / 1000));
}

export function pushTestPayload(): { title: string; body: string; kind: string; href: string; tag: string } {
  return {
    title: "TESTE — Jornal IR | Sistema",
    body: "Notificação de teste solicitada por você neste dispositivo. Nenhuma preferência foi alterada.",
    kind: "test",
    href: "/sistema/preferencias-notificacoes",
    tag: PUSH_TEST_TAG,
  };
}

/** Aceita só endereços https razoáveis; a lista de provedores confiáveis é conferida de novo no envio. */
export function validPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length < 20 || endpoint.length > 1000) return false;
  try { return new URL(endpoint).protocol === "https:"; } catch { return false; }
}

export type PushTestOutcome =
  | { status: "accepted"; httpStatus: number }
  | { status: "expired"; httpStatus: number }
  | { status: "rejected"; httpStatus: number }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "device_not_active" }
  | { status: "not_configured" }
  | { status: "session" }
  | { status: "error" };

/** Mensagem coerente com o que realmente aconteceu (nunca afirma recebimento físico). */
export function pushTestMessage(outcome: PushTestOutcome): { ok: boolean; title: string; text: string } {
  switch (outcome.status) {
    case "accepted":
      return { ok: true, title: "Teste enviado", text: "O serviço de push do navegador aceitou o teste para este dispositivo. Ele deve aparecer em instantes; se não aparecer, confira a permissão de notificações e o modo silencioso do aparelho." };
    case "expired":
      return { ok: false, title: "Inscrição expirada", text: "O serviço de push informou que a inscrição deste dispositivo não vale mais. Ative as notificações neste dispositivo novamente." };
    case "rejected":
      if (outcome.httpStatus === 401 || outcome.httpStatus === 403) {
        return { ok: false, title: "Inscrição inválida", text: "O serviço de push recusou a inscrição deste dispositivo (chave de envio diferente). Use \"Recadastrar este dispositivo\"." };
      }
      return { ok: false, title: "Teste recusado", text: "O serviço de push recusou o envio (HTTP " + outcome.httpStatus + "). Tente novamente mais tarde." };
    case "rate_limited":
      return { ok: false, title: "Aguarde para repetir", text: "Um teste já foi enviado há pouco. Tente de novo em " + outcome.retryAfterSeconds + " s." };
    case "device_not_active":
      return { ok: false, title: "Dispositivo não ativo", text: "Este dispositivo não está registrado para a sua conta. Ative as notificações neste dispositivo primeiro." };
    case "not_configured":
      return { ok: false, title: "Push não configurado", text: "O envio de push não está configurado no servidor." };
    case "session":
      return { ok: false, title: "Sessão expirada", text: "Entre novamente para enviar o teste." };
    default:
      return { ok: false, title: "Teste não enviado", text: "Não foi possível enviar o teste agora." };
  }
}
