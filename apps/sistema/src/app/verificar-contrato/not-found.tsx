import type { Metadata } from "next";
import { PublicLinkUnavailable } from "../../features/publico/PublicLinkUnavailable";

// Link público inválido: mensagem pública, sem redirecionar ao login da equipe.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function NotFound(): JSX.Element {
  return <PublicLinkUnavailable title="Código de verificação não reconhecido" message="Confira se o endereço do QR Code foi copiado por completo. Se o problema continuar, peça uma nova via do documento a quem o enviou." />;
}
