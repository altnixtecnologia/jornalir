import type { Metadata } from "next";
import { PublicLinkUnavailable } from "../../features/publico/PublicLinkUnavailable";

// Link público inválido: mensagem pública, sem redirecionar ao login da equipe.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function NotFound(): JSX.Element {
  return <PublicLinkUnavailable title="Link de pagamento indisponível" message="Este link de pagamento não é válido ou não está mais disponível. Fale com a equipe do Informativo Regional para receber um novo link." />;
}
