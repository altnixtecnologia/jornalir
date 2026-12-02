"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "../../lib/datetimeLocal";
import {
  cancelSocialShare,
  requestSocialShare,
  retrySocialShare,
  type SocialActionResult,
} from "../../app/sistema/editorial/materias/socialActions";
import {
  formatSocialDateTime,
  SOCIAL_DISPLAY_LABELS,
  socialDisplayState,
  socialStateDetail,
} from "../../lib/social/socialPublicationState";
import {
  hasMarkdownMarks,
  removeMarkdownMarks,
  SOCIAL_MESSAGE_MAX,
  suggestSocialMessage,
} from "../../lib/social/socialText";
import type { SocialPublicationRow, SocialShareMode } from "../../lib/social/socialTypes";

export interface SocialIntegrationStatus {
  /** Estrutura instalada no banco (migration aplicada). */
  installed: boolean;
  /** Chave de ativação do compartilhamento real. */
  enabled: boolean;
  credentials: boolean;
  domainOk: boolean;
  domainReason?: string;
  displayHost: string;
}

export interface SocialSharePanelProps {
  article: {
    id: string;
    title: string;
    subtitle?: string;
    status: string;
    scheduledAt?: string;
    publishedAt?: string;
  };
  card: { title: string; description: string; image?: { url: string; alt?: string } | null };
  history: (SocialPublicationRow & { requested_by_name?: string | null })[];
  integration: SocialIntegrationStatus;
  canShare: boolean;
}

type Choice = "on_publish" | "scheduled" | "manual" | "later";

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));
}

const STATUS_TEXT: Record<SocialPublicationRow["status"], string> = {
  scheduled: "Programada",
  processing: "Processando",
  published: "Compartilhada",
  failed: "Falha",
  uncertain: "Situação incerta",
  cancelled: "Cancelada",
};

/**
 * Seção "Redes sociais" do editor (aba Publicação). Independente do formulário da matéria: salvar aqui não altera a
 * matéria, e salvar a matéria não cria postagem. Hoje só Facebook (Página oficial, publicação de link com cartão).
 */
export function SocialSharePanel({ article, card, history, integration, canShare }: SocialSharePanelProps): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const published = article.status === "published";
  const active = history.find((row) => row.status === "scheduled" || row.status === "processing" || row.status === "uncertain") ?? null;
  const latest = active ?? history[0] ?? null;
  const lastShared = history.find((row) => row.status === "published") ?? null;
  const state = socialDisplayState(latest, { status: article.status, publishedAt: article.publishedAt });

  // Matéria já no ar só oferece "Agora"/"Em data e horário"; antes de publicar, "Ao publicar"/"Em data e horário"/"Depois".
  const savedMode = active?.status === "scheduled" ? active.mode : null;
  const initialChoice: Choice = savedMode === "scheduled"
    ? "scheduled"
    : published ? "manual" : "on_publish";
  const [choice, setChoice] = useState<Choice>(initialChoice);
  const [message, setMessage] = useState(active?.message ?? suggestSocialMessage({ title: article.title, subtitle: article.subtitle }));
  const [scheduledFor, setScheduledFor] = useState(toDatetimeLocalValue(active?.scheduled_for ?? undefined));
  const [requestKey, setRequestKey] = useState(newKey);
  const markdown = useMemo(() => hasMarkdownMarks(message), [message]);
  const editingScheduled = active?.status === "scheduled";
  const blocked = !integration.installed || !canShare || active?.status === "processing" || active?.status === "uncertain";

  const notReady: string | null = !integration.installed
    ? "O compartilhamento ainda não foi instalado no banco de dados (migration pendente)."
    : !integration.enabled
      ? "Compartilhamento real desativado até a homologação: os pedidos ficam guardados e só serão enviados após a ativação."
      : !integration.credentials
        ? "Credenciais da Página do Facebook ainda não configuradas: os pedidos ficam guardados."
        : !integration.domainOk
          ? `${integration.domainReason ?? "Domínio oficial indisponível."} Os pedidos ficam guardados.`
          : null;

  function handleResult(result: SocialActionResult): boolean {
    if (result.ok) {
      notify.success(result.message);
      setRequestKey(newKey());
      router.refresh();
      return true;
    }
    notify.error("Compartilhamento não realizado", result.error);
    return false;
  }

  async function submit(confirmRepublish = false): Promise<void> {
    if (choice === "later") return;
    const mode: SocialShareMode = choice;
    const iso = mode === "scheduled" ? fromDatetimeLocalValue(scheduledFor) : undefined;
    if (mode === "scheduled" && !iso) {
      notify.error("Informe a data e a hora do compartilhamento.");
      return;
    }
    if (mode === "manual" && !confirmRepublish) {
      const ok = await confirmDialog({
        title: "Compartilhar agora no Facebook?",
        description: "A publicação será feita na Página oficial com este texto e o cartão da matéria.",
        confirmLabel: "Compartilhar",
      });
      if (!ok) return;
    }
    startTransition(async () => {
      const result = await requestSocialShare({ articleId: article.id, mode, message, scheduledFor: iso, requestKey, confirmRepublish });
      if (!result.ok && result.needsRepublishConfirm) {
        const again = await confirmDialog({
          title: "Publicar novamente no Facebook?",
          description: `Esta matéria já foi compartilhada${lastShared?.shared_at ? " em " + formatSocialDateTime(lastShared.shared_at) : ""}. Uma nova postagem será criada na Página.`,
          confirmLabel: "Publicar novamente",
          destructive: true,
        });
        if (again) await submit(true);
        return;
      }
      handleResult(result);
    });
  }

  async function cancel(row: SocialPublicationRow): Promise<void> {
    const ok = await confirmDialog({ title: "Cancelar o compartilhamento programado?", confirmLabel: "Cancelar agendamento", cancelLabel: "Manter", destructive: true });
    if (!ok) return;
    startTransition(async () => { handleResult(await cancelSocialShare(row.id, article.id)); });
  }

  async function retry(row: SocialPublicationRow): Promise<void> {
    let confirmNotPublished = false;
    if (row.status === "uncertain") {
      const ok = await confirmDialog({
        title: "Conferiu a Página do Facebook?",
        description: "Não houve confirmação da Meta. Abra a Página e confirme que a publicação NÃO aparece antes de tentar de novo — caso contrário ficará duplicada.",
        confirmLabel: "Conferi: não foi publicada",
        destructive: true,
      });
      if (!ok) return;
      confirmNotPublished = true;
    }
    startTransition(async () => { handleResult(await retrySocialShare(row.id, article.id, confirmNotPublished)); });
  }

  const choices: { value: Choice; label: string }[] = published
    ? [{ value: "manual", label: "Agora" }, { value: "scheduled", label: "Em data e horário" }]
    : [{ value: "on_publish", label: "Ao publicar a matéria" }, { value: "scheduled", label: "Em data e horário" }, { value: "later", label: "Depois, manualmente" }];

  const primaryLabel = choice === "manual"
    ? (lastShared ? "Compartilhar novamente" : "Compartilhar agora")
    : choice === "scheduled"
      ? (editingScheduled ? "Salvar agendamento" : "Programar compartilhamento")
      : editingScheduled ? "Salvar alterações" : "Compartilhar ao publicar";

  const minDate = toDatetimeLocalValue(new Date(Math.max(Date.now() + 5 * 60_000, article.status === "scheduled" && article.scheduledAt ? Date.parse(article.scheduledAt) : 0)).toISOString());

  return (
    <section className="form-section form-section--compact social-share" id="redes-sociais" aria-labelledby="redes-sociais-title">
      <div className="social-share-head">
        <h2 id="redes-sociais-title">Redes sociais</h2>
        <span className={`social-state social-state--${state}`} title={socialStateDetail(latest, state, article)}>
          <span className="social-state-icon" aria-hidden="true">f</span>
          {latest?.status === "uncertain" ? "Falha · situação incerta" : SOCIAL_DISPLAY_LABELS[state]}
        </span>
      </div>
      <p className="helper-text social-share-detail">{socialStateDetail(latest, state, article)}</p>
      {notReady ? <p className="social-share-notice" role="status">{notReady}</p> : null}
      {!canShare ? <p className="social-share-notice">Seu perfil não tem a permissão “Publicar e agendar matérias”, necessária para compartilhar.</p> : null}

      {latest && (latest.status === "failed" || latest.status === "uncertain" || latest.status === "published") ? (
        <div className="social-share-outcome">
          {latest.status === "published" && latest.external_url ? (
            <a className="secondary-link" href={latest.external_url} target="_blank" rel="noopener noreferrer">Abrir publicação no Facebook ↗</a>
          ) : null}
          {(latest.status === "failed" || latest.status === "uncertain") && canShare ? (
            <button type="button" className="secondary-link" disabled={pending} onClick={() => void retry(latest)}>
              {latest.status === "uncertain" ? "Conferir e tentar novamente" : "Tentar novamente"}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="social-share-grid">
        <div className="social-share-form">
          <div className="form-field">
            <div className="social-share-label-row">
              <label htmlFor="social-message" className="field-label">Texto da publicação</label>
              <button type="button" className="social-link-button" disabled={blocked || pending}
                onClick={() => setMessage(suggestSocialMessage({ title: article.title, subtitle: article.subtitle }))}>
                Usar título e resumo
              </button>
            </div>
            <textarea id="social-message" rows={5} maxLength={SOCIAL_MESSAGE_MAX} value={message} disabled={blocked || pending}
              onChange={(event) => setMessage(event.target.value)} />
            <div className="social-share-meta-row">
              <span className="helper-text">Texto simples, independente da matéria. O link vai no cartão.</span>
              <span className="helper-text">{message.length.toLocaleString("pt-BR")}/{SOCIAL_MESSAGE_MAX.toLocaleString("pt-BR")}</span>
            </div>
            {markdown ? (
              <p className="social-share-warning">
                O Facebook não interpreta marcações como **negrito** ou # título: elas aparecerão como símbolos.{" "}
                <button type="button" className="social-link-button" onClick={() => setMessage(removeMarkdownMarks(message))}>Remover marcações</button>
              </p>
            ) : null}
          </div>

          <fieldset className="social-share-when" disabled={blocked || pending}>
            <legend className="field-label">Quando compartilhar</legend>
            <div className="social-share-choices">
              {choices.map((item) => (
                <label key={item.value} className={`social-choice${choice === item.value ? " is-active" : ""}`}>
                  <input type="radio" name="social-when" value={item.value} checked={choice === item.value} onChange={() => setChoice(item.value)} />
                  {item.label}
                </label>
              ))}
            </div>
            {choice === "scheduled" ? (
              <div className="compact-datetime social-share-datetime">
                <input type="datetime-local" aria-label="Data e hora do compartilhamento" value={scheduledFor} min={minDate}
                  onChange={(event) => setScheduledFor(event.target.value)} />
              </div>
            ) : null}
            {choice === "scheduled" && !published ? (
              <p className="helper-text">Se a matéria ainda não estiver no ar nesse horário, o compartilhamento espera a publicação.</p>
            ) : null}
            {choice === "later" ? (
              <p className="helper-text">Nada é programado. Depois de publicada, volte aqui e use “Compartilhar agora”.</p>
            ) : null}
          </fieldset>

          <div className="social-share-actions">
            {choice !== "later" ? (
              <button type="button" className="cadastros-btn-primary" disabled={blocked || pending} onClick={() => void submit()}>
                {pending ? "Enviando…" : primaryLabel}
              </button>
            ) : null}
            {editingScheduled && active && canShare ? (
              <button type="button" className="secondary-link" disabled={pending} onClick={() => void cancel(active)}>Cancelar agendamento</button>
            ) : null}
          </div>
        </div>

        <div className="social-preview" aria-label="Prévia da publicação no Facebook">
          <div className="social-preview-head">
            <span className="social-preview-avatar" aria-hidden="true">IR</span>
            <span><strong>Informativo Regional</strong><small>Prévia · Página do Facebook</small></span>
          </div>
          <p className="social-preview-text">{message || "Texto da publicação"}</p>
          <div className="social-preview-card">
            {card.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={card.image.url} alt={card.image.alt ?? ""} loading="lazy" />
            ) : <div className="social-preview-noimage">Sem imagem de capa</div>}
            <div className="social-preview-card-body">
              <small>{integration.displayHost}</small>
              <strong>{card.title}</strong>
              <span>{card.description}</span>
            </div>
          </div>
          <p className="helper-text social-preview-note">
            Imagem, título e descrição do cartão vêm da própria matéria (capa definida na aba Imagens). Antes de publicar, o
            sistema pede à Meta para reler a matéria, dispensando o “Atualizar anexo compartilhado”. A aparência final é do Facebook.
          </p>
        </div>
      </div>

      {history.length ? (
        <details className="social-history">
          <summary>Histórico ({history.length})</summary>
          <ul>
            {history.map((row) => (
              <li key={row.id}>
                <span className={`social-history-status social-history-status--${row.status}`}>{STATUS_TEXT[row.status]}</span>
                <span>{formatSocialDateTime(row.shared_at ?? row.updated_at)}</span>
                <span>{row.requested_by_name ?? "—"}</span>
                <span>{row.attempts} tentativa(s)</span>
                {row.external_url ? <a href={row.external_url} target="_blank" rel="noopener noreferrer">Ver no Facebook ↗</a> : null}
                {row.last_error ? <span className="social-history-error">{row.last_error}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
