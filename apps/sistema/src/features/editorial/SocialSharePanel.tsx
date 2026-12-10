"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "../../lib/datetimeLocal";
import {
  advanceSocialShare, cancelSocialShare,
  requestSocialShare,
  retrySocialShare,
  type SocialActionResult,
} from "../../app/sistema/editorial/materias/socialActions";
import {
  formatSocialDateTime,
  SOCIAL_DISPLAY_LABELS,
  socialDisplayState,
  socialPublishSummary,
  socialStateDetail,
} from "../../lib/social/socialPublicationState";
import {
  hasMarkdownMarks,
  removeMarkdownMarks,
  SOCIAL_MESSAGE_MAX,
  suggestSocialMessage,
} from "../../lib/social/socialText";
import type { SocialIntegrationMode, SocialPublicationRow, SocialShareMode } from "../../lib/social/socialTypes";
import { InstagramSharePanel, INSTAGRAM_STATUS_TEXT, type InstagramPanelData } from "./InstagramSharePanel";
import { SocialNetworkIcon, SocialNetworkModal } from "./SocialNetworkModal";

export interface SocialIntegrationStatus {
  /** Estrutura instalada no banco (migration aplicada). */
  installed: boolean;
  /** off: nada liberado; homologation: só "agora", com o endereço original da importação; production: completo. */
  mode: SocialIntegrationMode;
  homologationHosts: string[];
  /** Homologação: endereço original (site atual) registrado na importação; definido no servidor, nunca digitado. */
  homologationLink: string | null;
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
  /** Instagram (03/12/2026): bloco próprio na mesma seção, abaixo do Facebook. */
  instagram?: InstagramPanelData;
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
 * Conteúdo do Facebook (dentro do modal "Postar no Facebook"). Independente do formulário da matéria: salvar aqui não
 * altera a matéria, e salvar a matéria não cria postagem. Página oficial, publicação de link com cartão nativo.
 */
function FacebookShareContent({ article, card, history, integration, canShare }: Omit<SocialSharePanelProps, "instagram">): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const published = article.status === "published";
  const active = history.find((row) => row.status === "scheduled" || row.status === "processing" || row.status === "uncertain") ?? null;
  const latest = active ?? history[0] ?? null;
  const lastShared = history.find((row) => row.status === "published") ?? null;
  const state = socialDisplayState(latest, { status: article.status, publishedAt: article.publishedAt });

  // Matéria já no ar só oferece "Agora"/"Em data e horário"; antes de publicar, "Ao publicar"/"Em data e horário"/"Depois".
  const savedMode = active?.status === "scheduled" ? active.mode : null;
  const homologation = integration.mode === "homologation";
  const initialChoice: Choice = homologation
    ? "manual"
    : savedMode === "scheduled"
      ? "scheduled"
      : published ? "manual" : "on_publish";
  const [choice, setChoice] = useState<Choice>(initialChoice);
  // Texto opcional e vazio por padrão: só o link com o cartão nativo. "Usar título e resumo" preenche quando desejado.
  const [message, setMessage] = useState(active?.message ?? "");
  const [scheduledFor, setScheduledFor] = useState(toDatetimeLocalValue(active?.scheduled_for ?? undefined));
  const [requestKey, setRequestKey] = useState(newKey);
  const homologationLink = homologation ? integration.homologationLink : null;
  const markdown = useMemo(() => hasMarkdownMarks(message), [message]);
  const editingScheduled = active?.status === "scheduled";
  const blocked = !integration.installed || integration.mode === "off" || !canShare
    || active?.status === "processing" || active?.status === "uncertain"
    || (homologation && (!published || !integration.credentials || !homologationLink));

  const notReady: string | null = !integration.installed
    ? "O compartilhamento ainda não foi instalado no banco de dados (migration pendente)."
    : integration.mode === "off"
      ? "Compartilhamento no Facebook ainda não liberado."
      : !integration.credentials
        ? "Credenciais da Página do Facebook ainda não configuradas no servidor."
        : homologation
          ? (!published
            ? "Homologação: só é possível compartilhar matérias já publicadas."
            : !homologationLink
              ? "Homologação: esta matéria não tem endereço no site atual (só as matérias importadas têm). Ela poderá ser compartilhada após a troca do domínio."
              : "Homologação: somente “Compartilhar agora”, com o endereço desta matéria no site atual (conferido automaticamente). “Ao publicar” e programado ficam desativados até a liberação definitiva.")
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
        title: homologation ? "Compartilhar agora no Facebook (homologação)?" : "Compartilhar agora no Facebook?",
        description: homologation
          ? `Publicação REAL na Página oficial${message.trim() ? ", com o texto informado" : ", só com o link"} e o cartão de ${homologationLink}.`
          : `A publicação será feita na Página oficial${message.trim() ? " com o texto informado e" : " só com"} o cartão da matéria.`,
        confirmLabel: "Compartilhar",
      });
      if (!ok) return;
    }
    startTransition(async () => {
      const result = await requestSocialShare({
        articleId: article.id, mode, message, scheduledFor: iso, requestKey, confirmRepublish,
      });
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

  /** Antecipar (05/12/2026): o programado passa a "agora" com o mesmo texto; nada novo é criado. */
  async function advance(row: SocialPublicationRow): Promise<void> {
    const ok = await confirmDialog({ title: "Compartilhar agora no Facebook?", description: "O compartilhamento programado é antecipado para agora, com o texto já salvo.", confirmLabel: "Compartilhar agora" });
    if (!ok) return;
    startTransition(async () => { handleResult(await advanceSocialShare(row.id, article.id, "facebook")); });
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

  const choices: { value: Choice; label: string }[] = homologation
    ? [{ value: "manual", label: "Agora (homologação)" }]
    : published
    ? [{ value: "manual", label: "Agora" }, { value: "scheduled", label: "Em data e horário" }]
    : [{ value: "on_publish", label: "Ao publicar a matéria" }, { value: "scheduled", label: "Em data e horário" }, { value: "later", label: "Depois, manualmente" }];

  const primaryLabel = choice === "manual"
    ? (lastShared ? "Compartilhar novamente" : "Compartilhar agora")
    : choice === "scheduled"
      ? (editingScheduled ? "Salvar agendamento" : "Programar compartilhamento")
      : editingScheduled ? "Salvar alterações" : "Compartilhar ao publicar";

  const minDate = toDatetimeLocalValue(new Date(Math.max(Date.now() + 5 * 60_000, article.status === "scheduled" && article.scheduledAt ? Date.parse(article.scheduledAt) : 0)).toISOString());

  return (
    <div className="social-share social-share--modal">
      <div className="social-share-head">
        <span className={`social-state social-state--${state}`} title={socialStateDetail(latest, state, article)}>
          <span className="social-state-icon" aria-hidden="true">f</span>
          {latest?.status === "uncertain" ? "Falha · situação incerta" : SOCIAL_DISPLAY_LABELS[state]}
        </span>
      </div>
      <p className="helper-text social-share-detail">{socialStateDetail(latest, state, article)}</p>
      {notReady ? <p className="social-share-notice" role="status">{notReady}</p> : null}
      {!canShare ? <p className="social-share-notice">Seu perfil não tem a permissão “Publicar no Facebook”. Peça a um administrador para liberá-la em Usuários.</p> : null}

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
              <label htmlFor="social-message" className="field-label">Texto da publicação <span className="field-optional">(opcional)</span></label>
              <button type="button" className="social-link-button" disabled={blocked || pending}
                onClick={() => setMessage(suggestSocialMessage({ title: article.title, subtitle: article.subtitle }))}>
                Usar título e resumo
              </button>
            </div>
            <textarea id="social-message" rows={5} maxLength={SOCIAL_MESSAGE_MAX} value={message} disabled={blocked || pending}
              placeholder="Em branco, a publicação mostra só o link com o cartão da matéria."
              onChange={(event) => setMessage(event.target.value)} />
            <div className="social-share-meta-row">
              <span className="helper-text">Opcional. Texto simples, independente da matéria. O link vai no cartão.</span>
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

          {homologation && homologationLink ? (
            <p className="helper-text social-share-homologation">
              Endereço compartilhado (site atual, registrado na importação):{" "}
              <a href={homologationLink} target="_blank" rel="noopener noreferrer">{homologationLink}</a>.
              Antes de postar, o sistema confere sozinho se a página é pública e corresponde a esta matéria.
            </p>
          ) : null}

          <div className="social-share-actions">
            {choice !== "later" ? (
              <button type="button" className="cadastros-btn-primary" disabled={blocked || pending} onClick={() => void submit()}>
                {pending ? "Enviando…" : primaryLabel}
              </button>
            ) : null}
            {editingScheduled && active && canShare && active.mode === "scheduled" && article.status === "published" ? (
              <button type="button" className="secondary-link" disabled={pending} onClick={() => void advance(active)}>Compartilhar agora</button>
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
          {message.trim() ? <p className="social-preview-text">{message}</p> : null}
          {(() => {
            // Em homologação a Meta lê a página do site atual: o domínio mostrado é o dela.
            const host = homologationLink ? new URL(homologationLink).hostname.replace(/^www\./, "").toUpperCase() : integration.displayHost;
            const shown = { image: card.image ?? null, host, title: card.title, description: card.description };
            return (
              <div className="social-preview-card">
                {shown.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={shown.image.url} alt={shown.image.alt ?? ""} loading="lazy" />
                ) : <div className="social-preview-noimage">Sem imagem de capa</div>}
                <div className="social-preview-card-body">
                  <small>{shown.host}</small>
                  <strong>{shown.title}</strong>
                  <span>{shown.description}</span>
                </div>
              </div>
            );
          })()}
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
                {row.republish_of ? <span className="social-history-tag">Republicação</span> : null}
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
    </div>
  );
}

function NetworkSummary({ status, summary }: { status: string; summary: ReturnType<typeof socialPublishSummary> }): JSX.Element {
  return (
    <p className="social-net-summary">
      <span>{status}</span>
      {summary.lastSharedAt ? (
        <span>
          Última postagem: {summary.lastSharedAt}
          {summary.lastSharedBy ? ` · ${summary.lastSharedBy}` : ""}
        </span>
      ) : <span>Nenhuma postagem ainda</span>}
    </p>
  );
}

/**
 * Seção "Redes sociais" do editor (aba Publicação) — compacta (03/12/2026): só "Postar no Facebook" e "Postar no
 * Instagram", cada um abrindo o seu modal com TODAS as opções (texto/legenda, prévia, fotos e colagens, compartilhar,
 * histórico). Abaixo de cada botão: situação, data/hora da última postagem bem-sucedida e quem a pediu — tudo a partir
 * do histórico já carregado com a página (nenhuma consulta nova, nenhum processamento).
 */
export function SocialSharePanel(props: SocialSharePanelProps): JSX.Element {
  const [open, setOpen] = useState<"facebook" | "instagram" | null>(null);
  const { article, history, instagram } = props;
  const fbLatest = history.find((row) => row.status === "scheduled" || row.status === "processing" || row.status === "uncertain") ?? history[0] ?? null;
  const fbState = socialDisplayState(fbLatest, { status: article.status, publishedAt: article.publishedAt });
  const fbStatus = fbLatest?.status === "uncertain" ? "Falha · situação incerta" : SOCIAL_DISPLAY_LABELS[fbState];
  const igLatest = instagram?.history[0] ?? null;
  return (
    <section className="form-section form-section--compact social-share" id="redes-sociais" aria-labelledby="redes-sociais-title">
      <h2 id="redes-sociais-title">Redes sociais</h2>
      <div className="social-net-grid">
        <div className="social-net-card">
          <button type="button" className="social-net-button" aria-haspopup="dialog" onClick={() => setOpen("facebook")}>
            <SocialNetworkIcon network="facebook" /> Postar no Facebook
          </button>
          <NetworkSummary status={fbStatus} summary={socialPublishSummary(history)} />
        </div>
        {instagram ? (
          <div className="social-net-card">
            <button type="button" className="social-net-button" aria-haspopup="dialog" onClick={() => setOpen("instagram")}>
              <SocialNetworkIcon network="instagram" /> Postar no Instagram
            </button>
            <NetworkSummary status={igLatest ? INSTAGRAM_STATUS_TEXT[igLatest.status] : "Não compartilhada"} summary={socialPublishSummary(instagram.history)} />
          </div>
        ) : null}
      </div>
      <SocialNetworkModal open={open === "facebook"} onClose={() => setOpen(null)} network="facebook" title="Postar no Facebook">
        <FacebookShareContent {...props} />
      </SocialNetworkModal>
      {instagram ? (
        <SocialNetworkModal open={open === "instagram"} onClose={() => setOpen(null)} network="instagram" title="Postar no Instagram">
          <InstagramSharePanel article={{ id: article.id, status: article.status, scheduled_at: article.scheduledAt ?? null }} data={instagram} canShare={instagram.canShare} inModal />
        </SocialNetworkModal>
      ) : null}
    </section>
  );
}
