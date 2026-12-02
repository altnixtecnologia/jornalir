import "server-only";
import { after } from "next/server";
import { facebookConfigFromEnv } from "./facebookGraph";
import { runSocialPublicationsOnce } from "./socialPublicationRunner.server";

/**
 * Disparo imediato depois de um evento (matéria publicada agora, "Compartilhar agora", "Tentar novamente"): roda uma
 * rodada do worker DEPOIS de responder ao usuário (after), sem esperar o minuto do pg_cron. Sem credenciais, não toca no
 * banco; desligado, a rodada só lê a chave de ativação. A reserva com SKIP LOCKED impede duplicidade com o pg_cron.
 */
export function kickSocialPublicationsAfterResponse(): void {
  if (!facebookConfigFromEnv()) return;
  try {
    after(async () => {
      try {
        const result = await runSocialPublicationsOnce(3);
        if (result.status === "ok" && result.report.claimed) {
          console.info("[social-publications] disparo imediato:", JSON.stringify(result.report));
        }
      } catch (error) {
        console.error("[social-publications] disparo imediato falhou:", error instanceof Error ? error.message : error);
      }
    });
  } catch {
    // Fora de um contexto de requisição (testes): o pg_cron processa no minuto seguinte.
  }
}
