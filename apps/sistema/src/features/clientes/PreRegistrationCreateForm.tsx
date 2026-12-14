"use client";

// Pré-cadastro (06/12/2026): opção adicional ao cadastro tradicional. Só nome/identificação provisória, WhatsApp e
// observações internas. Nenhum dado comercial. "Salvar e enviar cadastro" abre o modal único de confirmação e o link
// vai ao cliente pela API oficial do WhatsApp (template aprovado); nada é enviado sem a confirmação da equipe.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { createPreRegistrationAction, sendPreRegistrationWhatsappAction } from "../../app/sistema/clientes/pre-cadastro/actions";
import { notify } from "../../lib/feedback/notify";
import { maskBrazilPhoneInput, PRE_REGISTRATION_SEND_LABELS, validatePreRegistrationDraft } from "../../lib/clientes/preRegistration";
import { PreRegistrationSendDialog } from "./PreRegistrationSendDialog";

export function PreRegistrationCreateForm(): JSX.Element {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [notes, setNotes] = useState("");
  const [sendOpen, setSendOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const requestId = useRef<string | null>(null);
  // Cadastro já criado nesta tela (falha no envio não cria um segundo registro ao tentar de novo).
  const createdId = useRef<string | null>(null);

  function save(): void {
    start(async () => {
      const created = await createPreRegistrationAction({ name, whatsapp, notes });
      if ("error" in created) { notify.error("Não foi possível salvar o pré-cadastro", created.error); return; }
      notify.success("Pré-cadastro salvo", "Envie o link pela ficha quando quiser.");
      router.push(`/sistema/clientes/${created.clientId}`);
    });
  }

  function openSend(): void {
    const checked = validatePreRegistrationDraft({ name, whatsapp, notes });
    if ("error" in checked) { notify.error("Confira os dados", checked.error); return; }
    requestId.current = crypto.randomUUID();
    setSendOpen(true);
  }

  async function confirmSend(): Promise<void> {
    if (sending || !requestId.current) return;
    setSending(true);
    try {
      if (!createdId.current) {
        const created = await createPreRegistrationAction({ name, whatsapp, notes });
        if ("error" in created) { notify.error("Não foi possível salvar o pré-cadastro", created.error); setSendOpen(false); return; }
        createdId.current = created.clientId;
      }
      const clientId = createdId.current;
      const result = await sendPreRegistrationWhatsappAction(clientId, { name, whatsapp, notes }, requestId.current);
      setSendOpen(false);
      if ("error" in result) notify.error("Pré-cadastro salvo, mas o link não foi enviado", result.error);
      else if (result.status === "accepted") notify.success("Pré-cadastro salvo e enviado", result.message);
      else notify.error(PRE_REGISTRATION_SEND_LABELS[result.status], result.message);
      router.push(`/sistema/clientes/${clientId}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="form-section form-section--first" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <h2>Dados iniciais</h2>
      <p className="helper-text">
        Registre o contato agora e deixe o próprio cliente preencher os dados por um link individual. A equipe confere tudo antes
        de concluir. Empresa responsável, planos, serviços, valores, descontos, vencimentos e condições comerciais continuam
        sendo definidos somente pela equipe.
      </p>
      <div className="form-grid pre-registration-fields">
        <label className="form-field">
          <span className="field-label">Nome ou identificação provisória</span>
          <input value={name} maxLength={160} required disabled={pending} autoComplete="off"
            placeholder="Ex.: Maria da padaria (indicação)" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="form-field">
          <span className="field-label">WhatsApp</span>
          <input value={whatsapp} inputMode="tel" required disabled={pending} autoComplete="off" maxLength={15}
            placeholder="(48) 99999-9999" onChange={(e) => setWhatsapp(maskBrazilPhoneInput(e.target.value))} />
        </label>
        <label className="form-field pre-registration-fields__wide">
          <span className="field-label">Observações internas (opcional)</span>
          <textarea rows={3} maxLength={2000} value={notes} disabled={pending} onChange={(e) => setNotes(e.target.value)} />
          <span className="helper-text">Visíveis somente para a equipe. Nunca aparecem para o cliente.</span>
        </label>
      </div>
      <div className="form-actions">
        <Link className="secondary-link" href="/sistema/clientes">Voltar</Link>
        <button type="submit" className="secondary-link" disabled={pending || sending}>Salvar pré-cadastro</button>
        <button type="button" className="form-action-primary" disabled={pending || sending} onClick={openSend}>
          Salvar e enviar cadastro
        </button>
      </div>
      <PreRegistrationSendDialog open={sendOpen} whatsapp={whatsapp} busy={sending} afterUncertain={false}
        onConfirm={() => void confirmSend()} onCancel={() => { if (!sending) setSendOpen(false); }} />
    </form>
  );
}
