// Páginas públicas por link (06/12/2026): endereço inválido, vencido ou adulterado mostra uma mensagem pública e
// NUNCA leva à tela de login da equipe (o 404 geral do painel redireciona visitantes sem sessão para o login).
// Sem consulta ao banco, sem sessão e sem revelar se o código existiu.
export function PublicLinkUnavailable({ title, message }: { title: string; message: string }): JSX.Element {
  return (
    <main className="login-page">
      <div className="login-card" role="status">
        <img src="/brand/logo-ir.png" alt="Informativo Regional" className="login-logo" />
        <p className="login-title">{title}</p>
        <p className="login-subtitle">{message}</p>
      </div>
    </main>
  );
}
