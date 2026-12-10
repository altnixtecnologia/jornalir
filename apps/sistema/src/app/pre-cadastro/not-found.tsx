import type { Metadata } from "next";
import { PublicLinkUnavailable } from "../../features/publico/PublicLinkUnavailable";

// Link público inválido: mensagem pública, sem redirecionar ao login da equipe.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function NotFound(): JSX.Element {
  return <PublicLinkUnavailable title="Link indisponível" message="Este link de cadastro venceu, foi revogado, já foi utilizado ou está incompleto. Peça um novo link à equipe do Informativo Regional." />;
}
