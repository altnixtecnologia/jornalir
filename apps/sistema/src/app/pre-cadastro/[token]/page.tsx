import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PreRegistrationPublicForm } from "../../../features/clientes/PreRegistrationPublicForm";
import { findPreRegistrationToken, preRegistrationTokenUsable } from "../../../lib/clientes/clientCompletionTokens";

export const dynamic = "force-dynamic";
export const revalidate = 0;
// Link individual: fora de buscadores e sem enviar o endereço (com o token) a outros sites.
export const metadata: Metadata = {
  title: "Cadastro · Informativo Regional",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PreCadastroPublicPage(props: { params: Promise<{ token: string }> }): Promise<JSX.Element> {
  const { token } = await props.params;
  const row = await findPreRegistrationToken(token);
  if (!row) notFound();
  const usable = preRegistrationTokenUsable(row);

  return (
    <main className="pre-cadastro-page">
      <h1>Cadastro · Informativo Regional</h1>
      {usable ? (
        <PreRegistrationPublicForm token={token} />
      ) : (
        <section className="form-section">
          <h2>{row.status === "completed" ? "Cadastro enviado" : "Link indisponível"}</h2>
          <p>
            {row.status === "completed"
              ? "Recebemos os seus dados. A equipe do Informativo Regional fará a conferência e entrará em contato se precisar."
              : "Este link venceu, foi revogado ou já foi utilizado. Peça um novo link à equipe do Informativo Regional."}
          </p>
        </section>
      )}
    </main>
  );
}
