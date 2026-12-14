"use client";

// Pré-cadastro (06/12/2026): modal único de "Enviar cadastro" — destino, mensagem, Cancelar, Confirmar envio.
// Reaproveita o ConfirmDialog do painel. O identificador do pedido nasce ao abrir o modal: confirmar duas vezes
// (ou a rede repetir a chamada) nunca envia duas mensagens.
import { ConfirmDialog } from "../../components/admin/ConfirmDialog";
import { formatPreRegistrationWhatsapp, preRegistrationTemplateBody, PRE_REGISTRATION_TEMPLATE_FOOTER } from "../../lib/clientes/preRegistration";

export function PreRegistrationSendDialog({
  open, whatsapp, busy, afterUncertain, onConfirm, onCancel,
}: {
  open: boolean;
  whatsapp: string;
  busy: boolean;
  /** O último envio ficou incerto: a equipe confirma que conferiu antes de enviar outro link. */
  afterUncertain: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element {
  const destination = formatPreRegistrationWhatsapp(whatsapp);
  return (
    <ConfirmDialog
      open={open}
      title={afterUncertain ? "Enviar novo link mesmo assim?" : "Enviar cadastro pelo WhatsApp"}
      destructive={false}
      busy={busy}
      cancelLabel="Cancelar"
      confirmLabel={busy ? "Enviando..." : "Confirmar envio"}
      onConfirm={onConfirm}
      onCancel={onCancel}
      description={
        <>
          <p><strong>WhatsApp de destino:</strong> {destination ?? "número inválido — corrija antes de enviar"}</p>
          <p><strong>Mensagem:</strong></p>
          <blockquote className="helper-text" style={{ margin: "4px 0 12px", whiteSpace: "pre-wrap" }}>
            {preRegistrationTemplateBody("[link individual gerado ao confirmar]")}
            {"\n\n"}<em>{PRE_REGISTRATION_TEMPLATE_FOOTER}</em>
          </blockquote>
          {afterUncertain ? (
            <p role="alert">O último envio ficou com resultado incerto. Confirme apenas se já conferiu com o cliente que a mensagem anterior não chegou; o link anterior será revogado.</p>
          ) : (
            <p className="helper-text">Os dados alterados acima são salvos antes do envio. Um novo link substitui o anterior.</p>
          )}
        </>
      }
    />
  );
}
