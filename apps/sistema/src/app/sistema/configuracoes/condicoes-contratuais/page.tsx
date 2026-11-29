import { notFound } from "next/navigation";
import { ModuleHeader } from "../../../../components/admin/ModuleHeader";
import { ContractDefaultTermsForm } from "../../../../features/configuracoes/ContractDefaultTermsForm";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { loadDefaultContractTerms } from "../../../../lib/contracts/commercialContractTermsStore";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ContractDefaultTermsPage(): Promise<JSX.Element> {
  const client = createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) notFound();
  const { data: allowed } = await client.rpc("is_active_admin_or_owner");
  if (allowed !== true) notFound();
  const { terms, persisted } = await loadDefaultContractTerms(client);
  return (
    <>
      <ModuleHeader
        eyebrow="CONFIGURAÇÕES / CONTRATOS"
        title="Condições contratuais padrão"
        description="Padrões usados ao preparar novas contratações. Cada contratação grava as condições acordadas; alterar estes padrões não modifica contratos existentes."
      />
      <ContractDefaultTermsForm initial={terms} persisted={persisted} />
    </>
  );
}
