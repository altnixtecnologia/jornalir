import { PreRegistrationCreateForm } from "../../../../features/clientes/PreRegistrationCreateForm";

export default function PreCadastroPage(): JSX.Element {
  return (
    <>
      <header className="cadastros-header">
        <div>
          <p className="eyebrow">CADASTROS / PRÉ-CADASTRO</p>
          <h1>Pré-cadastro</h1>
          <p className="cadastros-header-desc">Contato inicial; o cliente completa os dados por link e a equipe confere.</p>
        </div>
      </header>
      <PreRegistrationCreateForm />
    </>
  );
}
