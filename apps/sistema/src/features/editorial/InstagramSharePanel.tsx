"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import { requestInstagramShare, retryInstagramShare } from "../../app/sistema/editorial/materias/instagramActions";
import type { SocialActionResult } from "../../app/sistema/editorial/materias/socialActions";
import { formatSocialDateTime } from "../../lib/social/socialPublicationState";
import { INSTAGRAM_CAPTION_MAX } from "../../lib/social/instagramCaption";
import { describeInstagramPlan, INSTAGRAM_MAX_PHOTOS, planInstagramSlides, type InstagramPhoto } from "../../lib/social/instagramSlides";
import type { SocialPublicationRow } from "../../lib/social/socialTypes";
import { describeInstagramProgress } from "../../lib/social/instagramProgressText";
import { useInstagramShareWatch, type InstagramWatchResult } from "./useInstagramShareWatch";

export interface InstagramPanelData {
  photos: InstagramPhoto[];
  autoCaption: { caption: string; truncated: boolean };
  history: (SocialPublicationRow & { requested_by_name?: string | null })[];
  integration: { installed: boolean; enabled: boolean; credentials: boolean; storage: boolean };
}

export const INSTAGRAM_STATUS_TEXT: Record<SocialPublicationRow["status"], string> = {
  scheduled: "Na fila", processing: "Processando", published: "Publicada", failed: "Falha", uncertain: "Situação incerta", cancelled: "Cancelada",
};

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));
}

/**
 * Instagram dentro da seção "Redes sociais" (03/12/2026). O operador só confere e clica em "Compartilhar agora": legenda
 * automática (editável, opcional editar), fotos da própria matéria em quadros 4:5 (capa primeiro, colagens duplas só acima
 * de 20 fotos). A prévia usa as fotos originais com o mesmo encaixe dos quadros — nenhuma imagem é processada ao navegar.
 */
export function InstagramSharePanel({ article, data, canShare, inModal = false }: {
  article: { id: string; status: string };
  data: InstagramPanelData;
  canShare: boolean;
  /** Dentro do modal "Postar no Instagram": o título já está no cabeçalho do modal. */
  inModal?: boolean;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [caption, setCaption] = useState(data.autoCaption.caption);
  const [requestKey, setRequestKey] = useState(newKey);
  const [excessConfirmed, setExcessConfirmed] = useState(false);
  const plan = useMemo(() => planInstagramSlides(data.photos), [data.photos]);
  const latest = data.history[0] ?? null;
  const active = data.history.find((row) => row.status === "scheduled" || row.status === "processing" || row.status === "uncertain") ?? null;
  const lastShared = data.history.find((row) => row.status === "published") ?? null;
  const published = article.status === "published";
  const { integration } = data;
  // Pedido em andamento (aberto agora ou ao carregar a página): acompanhado até concluir, sem esperar na requisição.
  const [watchId, setWatchId] = useState<string | null>(
    active && (active.status === "scheduled" || active.status === "processing") ? active.id : null,
  );
  const { live, expired } = useInstagramShareWatch(watchId, (row: InstagramWatchResult) => {
    if (row.status === "published") notify.success("Publicada no Instagram.");
    else if (row.status === "uncertain") notify.error("Instagram: situação incerta", row.last_error ?? "Confira o perfil do Instagram antes de tentar novamente.");
    else if (row.status === "failed") notify.error("Instagram: compartilhamento não realizado", row.last_error ?? "Nada foi publicado; tente novamente.");
    setWatchId(null);
    router.refresh();
  });
  const running = watchId !== null;

  const notReady = !integration.installed ? "O compartilhamento no Instagram ainda não foi instalado no banco de dados (migration pendente)."
    : !integration.enabled ? "Compartilhamento no Instagram ainda não liberado."
    : !integration.credentials ? "Conta do Instagram ainda não configurada no servidor."
    : !integration.storage ? "Armazenamento temporário das imagens não configurado no servidor."
    : !published ? "Só é possível compartilhar no Instagram depois que a matéria estiver publicada."
    : !plan.total ? "A matéria não tem fotografias: o Instagram exige ao menos uma imagem."
    : null;
  const blocked = Boolean(notReady) || !canShare || running || active?.status === "processing" || active?.status === "uncertain";
  const needsExcess = plan.excess.length > 0;

  function handle(result: SocialActionResult): void {
    if (result.ok) {
      notify.success(result.message);
      setRequestKey(newKey());
      if (result.publicationId) setWatchId(result.publicationId);
      router.refresh();
      return;
    }
    notify.error("Instagram: compartilhamento não realizado", result.error);
  }

  /** Falha de rede/servidor ao registrar: mensagem própria (nunca a tela de erro genérica da listagem). */
  function unreachable(): void {
    notify.error("Instagram: não foi possível confirmar o pedido", "Atualize a página para ver a situação antes de tentar de novo.");
  }

  async function share(confirmRepublish = false): Promise<void> {
    if (needsExcess && !excessConfirmed) { notify.error(`Confirme a publicação sem as ${plan.excess.length} fotos excedentes.`); return; }
    if (!confirmRepublish) {
      const ok = await confirmDialog({
        title: "Compartilhar agora no Instagram?",
        description: `Publicação REAL no perfil oficial: ${describeInstagramPlan(plan)}${caption.trim() ? ", com a legenda mostrada" : ", sem legenda"}.`,
        confirmLabel: "Compartilhar",
      });
      if (!ok) return;
    }
    startTransition(async () => {
      let result: SocialActionResult;
      try {
        result = await requestInstagramShare({ articleId: article.id, caption, requestKey, confirmRepublish, excessConfirmed });
      } catch {
        unreachable();
        return;
      }
      if (!result.ok && result.needsRepublishConfirm) {
        const again = await confirmDialog({
          title: "Publicar novamente no Instagram?",
          description: `Esta matéria já foi publicada${lastShared?.shared_at ? " em " + formatSocialDateTime(lastShared.shared_at) : ""}. Uma nova publicação será criada no perfil.`,
          confirmLabel: "Publicar novamente", destructive: true,
        });
        if (again) await share(true);
        return;
      }
      handle(result);
    });
  }

  async function retry(row: SocialPublicationRow): Promise<void> {
    let confirmNotPublished = false;
    if (row.status === "uncertain") {
      const ok = await confirmDialog({
        title: "Conferiu o perfil do Instagram?",
        description: "Não houve confirmação da Meta. Confira o perfil e confirme que a publicação NÃO aparece antes de tentar de novo — caso contrário ficará duplicada.",
        confirmLabel: "Conferi: não foi publicada", destructive: true,
      });
      if (!ok) return;
      confirmNotPublished = true;
    }
    startTransition(async () => {
      try { handle(await retryInstagramShare(row.id, article.id, confirmNotPublished)); } catch { unreachable(); }
    });
  }

  return (
    <div className={inModal ? "ig-share ig-share--modal" : "ig-share"}>
      <div className="social-share-head">
        {inModal ? <span /> : <h3>Instagram</h3>}
        <span className={`ig-state ig-state--${(live ?? latest)?.status ?? "none"}`}>{(live ?? latest) ? INSTAGRAM_STATUS_TEXT[(live ?? latest)!.status] : "Não compartilhada"}</span>
      </div>
      {running ? (
        <p className="ig-progress" role="status" aria-live="polite">
          <span className="ig-progress-dot" aria-hidden="true" />
          {describeInstagramProgress(live ?? { status: active?.status === "processing" ? "processing" : "scheduled" })}
          <small>Pode fechar esta janela: o compartilhamento continua no servidor.</small>
        </p>
      ) : null}
      {expired ? <p className="social-share-notice" role="status">O compartilhamento continua em processamento. Atualize a página mais tarde para ver o resultado.</p> : null}
      {notReady ? <p className="social-share-notice" role="status">{notReady}</p> : null}
      {!canShare ? <p className="social-share-notice">Seu perfil não tem a permissão “Publicar e agendar matérias”, necessária para compartilhar.</p> : null}
      {latest?.status === "published" && latest.external_url ? (
        <a className="secondary-link" href={latest.external_url} target="_blank" rel="noopener noreferrer">Abrir publicação no Instagram ↗</a>
      ) : null}
      {!running && latest && (latest.status === "failed" || latest.status === "uncertain") && canShare ? (
        <div className="social-share-outcome">
          {latest.last_error ? <span className="social-history-error">{latest.last_error}</span> : null}
          <button type="button" className="secondary-link" disabled={pending || Boolean(notReady)} onClick={() => void retry(latest)}>
            {latest.status === "uncertain" ? "Conferir e tentar novamente" : "Tentar novamente"}
          </button>
        </div>
      ) : null}

      <div className="form-field">
        <div className="social-share-label-row">
          <label htmlFor="ig-caption" className="field-label">Legenda <span className="field-optional">(automática; editar é opcional)</span></label>
          <button type="button" className="social-link-button" disabled={blocked || pending} onClick={() => setCaption(data.autoCaption.caption)}>Restaurar legenda automática</button>
        </div>
        <textarea id="ig-caption" rows={6} maxLength={INSTAGRAM_CAPTION_MAX} value={caption} disabled={blocked || pending} onChange={(event) => setCaption(event.target.value)} />
        <div className="social-share-meta-row">
          <span className="helper-text">
            Título em caixa alta, subtítulo e texto da matéria.{data.autoCaption.truncated ? " Texto longo: reduzido por parágrafos/frases inteiros, com aviso de continuação no portal." : ""}
          </span>
          <span className="helper-text">{caption.length.toLocaleString("pt-BR")}/{INSTAGRAM_CAPTION_MAX.toLocaleString("pt-BR")}</span>
        </div>
      </div>

      <div className="form-field">
        <span className="field-label">Fotos ({describeInstagramPlan(plan)})</span>
        {plan.slides.length ? (
          <ol className="ig-slides" aria-label="Prévia dos quadros do Instagram">
            {plan.slides.map((slide, index) => (
              <li key={index} className={`ig-slide ig-slide--${slide.kind}`} title={slide.kind === "double" ? "Colagem dupla" : index === 0 ? "Capa" : "Foto individual"}>
                {slide.photos.map((photo) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={photo.mediaId} src={photo.url} alt={photo.alt ?? ""} loading="lazy" />
                ))}
                <span className="ig-slide-number">{index + 1}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {needsExcess ? (
          <div className="social-share-warning" role="alert">
            <p>
              A matéria tem {plan.total} fotos; o Instagram comporta até {INSTAGRAM_MAX_PHOTOS} nesta publicação (capa + 19 colagens duplas).
              As {plan.excess.length} últimas ficarão de fora. Nenhuma segunda publicação é criada automaticamente.
            </p>
            <label className="ig-excess-confirm">
              <input type="checkbox" checked={excessConfirmed} disabled={blocked || pending} onChange={(event) => setExcessConfirmed(event.target.checked)} />
              Publicar só as {plan.used} primeiras
            </label>
          </div>
        ) : null}
        <p className="helper-text">Quadros 1080 × 1350 (4:5), JPEG, gerados só ao compartilhar. Fotos inteiras sobre fundo branco, sem cortes, textos ou filtros; os arquivos do portal não mudam.</p>
      </div>

      <div className="social-share-actions">
        <button type="button" className="cadastros-btn-primary" disabled={blocked || pending || (needsExcess && !excessConfirmed)} onClick={() => void share()}>
          {pending ? "Enviando…" : lastShared ? "Compartilhar novamente" : "Compartilhar agora"}
        </button>
      </div>

      {data.history.length ? (
        <details className="social-history">
          <summary>Histórico do Instagram ({data.history.length})</summary>
          <ul>
            {data.history.map((row) => (
              <li key={row.id}>
                <span className={`social-history-status social-history-status--${row.status}`}>{INSTAGRAM_STATUS_TEXT[row.status]}</span>
                {row.republish_of ? <span className="social-history-tag">Republicação</span> : null}
                <span>{formatSocialDateTime(row.shared_at ?? row.updated_at)}</span>
                <span>{row.requested_by_name ?? "—"}</span>
                <span>{row.attempts} tentativa(s)</span>
                {row.external_url ? <a href={row.external_url} target="_blank" rel="noopener noreferrer">Ver no Instagram ↗</a> : null}
                {row.last_error ? <span className="social-history-error">{row.last_error}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
