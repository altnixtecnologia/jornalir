import { ModuleHeader } from "../../../components/admin/ModuleHeader";
import { HelpCenter } from "../../../features/ajuda/HelpCenter";

/** Central de Ajuda — conteúdo estático, sem consulta ao banco. */
export default function HelpPage(): JSX.Element {
  return (
    <>
      <ModuleHeader
        eyebrow="AJUDA"
        title="Central de ajuda"
        description="Procure sua dúvida ou siga pelos ramos: cada resposta mostra o caminho passo a passo."
      />
      <HelpCenter />
    </>
  );
}
