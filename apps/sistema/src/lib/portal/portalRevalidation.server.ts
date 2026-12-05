import "server-only";
import { after } from "next/server";
import { portalRevalidateConfigFromEnv, sendPortalRevalidation, type PortalCacheEvent } from "./portalRevalidation";

/**
 * Agenda o aviso ao portal para DEPOIS da resposta ao usuário (after): a ação editorial não espera o portal e nunca
 * falha por causa dele. Chamar somente depois de a alteração ter sido gravada com sucesso.
 */
export function notifyPortalAfterResponse(...events: PortalCacheEvent[]): void {
  const config = portalRevalidateConfigFromEnv();
  if (!config) return;
  try {
    after(() => sendPortalRevalidation(events, config).then(() => undefined));
  } catch {
    // Fora de um contexto de requisição (testes/scripts): envia direto, sem bloquear o chamador.
    void sendPortalRevalidation(events, config);
  }
}
