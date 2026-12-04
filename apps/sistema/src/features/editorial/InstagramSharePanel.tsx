"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import { requestInstagramShare, retryInstagramShare } from "../../app/sistema/editorial/materias/instagramActions";
import type { SocialActionResult } from "../../app/sistema/editorial/materias/socialActions";
import { formatSocialDateTime } from "../../lib/social/socialPublicationState";
import { INSTAGRAM_CAPTION_MAX } from "../../lib/social/instagramCaption";
import { applyInstagramSelection, defaultInstagramSelection, describeInstagramPlan, INSTAGRAM_MAX_PHOTOS, planInstagramSlides, type InstagramPhoto } from "../../lib/social/instagramSlides";
import type { SocialPublicationRow } from "../../lib/social/socialTypes";
import { describeInstagramProgress } from "../../lib/social/instagramProgressText";
import { useInstagramShareWatch, type InstagramWatchResult } from "./useInstagramShareWatch";

export interface InstagramPanelData {
  photos: InstagramPhoto[];
  autoCaption: { caption: string; truncated: boolean };
  history: (SocialPublicationRow & { requested_by_name?: string | null })[];
  integration: { installed: boolean; enabled: boolean; credentials: boolean; storage: boolean };
  /** Permissão “Publicar no Instagram” (editorial/instagram_publicar), conferida no servidor. */
  canShare: boolean;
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
  // Seleção das fotos (capa obrigatória; inicialmente as 40 primeiras). A prévia e os quadros seguem a seleção; a ordem
  // é sempre a da matéria.
  const [selected, setSelected] = useState<string[]>(() => defaultInstagramSelection(data.photos));
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const chosen = useMemo(() => data.photos.filter((photo) => selectedSet.has(photo.mediaId)), [data.photos, selectedSet]);
  const plan = useMemo(() => planInstagramSlides(chosen), [chosen]);
  const selectionError = data.photos.length ? (() => { const r = applyInstagramSelection(data.photos, selected); return "error" in r ? r.error : null; })() : null;
  const full = selected.length >= INSTAGRAM_MAX_PHOTOS;
  function toggle(photo: InstagramPhoto): void {
    if (photo.cover) return;
    setSelected((current) => current.includes(photo.mediaId)
      ? current.filter((id) => id !== photo.mediaId)
      : current.length >= INSTAGRAM_MAX_PHOTOS ? current : [...current, photo.mediaId]);
  }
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
    : !data.photos.length ? "A matéria não tem fotografias: o Instagram exige ao menos uma imagem."
    : null;
  const blocked = Boolean(notReady) || !canShare || running || active?.status === "processing" || active?.status === "uncertain";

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
    if (selectionError) { notify.error("Instagram: seleção de fotos", selectionError); return; }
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
        result = await requestInstagramShare({ articleId: article.id, caption, requestKey, confirmRepublish, selectedMediaIds: chosen.map((photo) => photo.mediaId) });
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
      {!canShare ? <p className="social-share-notice">Seu perfil não tem a permissão “Publicar no Instagram”. Peça a um administrador para liberá-la em Usuários.</p> : null}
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
        <div className="social-share-label-row">
          <span className="field-label" id="ig-pick-label">Seleção de fotos ({selected.length} de {data.photos.length})</span>
          {data.photos.length ? (
            <span className="ig-pick-actions">
              <button type="button" className="social-link-button" disabled={blocked || pending} onClick={() => setSelected(defaultInstagramSelection(data.photos))}>
                {data.photos.length > INSTAGRAM_MAX_PHOTOS ? `Selecionar as ${INSTAGRAM_MAX_PHOTOS} primeiras` : "Selecionar todas"}
              </button>
              <button type="button" className="social-link-button" disabled={blocked || pending} onClick={() => setSelected(data.photos.filter((photo) => photo.cover).map((photo) => photo.mediaId))}>
                Só a capa
              </button>
            </span>
          ) : null}
        </div>
        {data.photos.length ? (
          <ul className="ig-pick" aria-labelledby="ig-pick-label">
            {data.photos.map((photo, index) => {
              const on = selectedSet.has(photo.mediaId);
              const locked = Boolean(photo.cover);
              const unavailable = !on && full;
              return (
                <li key={photo.mediaId} className={`ig-pick-item${on ? " is-on" : ""}${unavailable ? " is-unavailable" : ""}`}>
                  <label title={locked ? "Capa do portal: sempre incluída" : unavailable ? `Limite de ${INSTAGRAM_MAX_PHOTOS} fotos: desmarque outra para trocar` : on ? "Incluída — clique para tirar" : "Fora — clique para incluir"}>
                    <input type="checkbox" checked={on} disabled={locked || unavailable || blocked || pending} onChange={() => toggle(photo)}
                      aria-label={`Foto ${index + 1}${locked ? " (capa, obrigatória)" : ""}`} />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt={photo.alt ?? ""} loading="lazy" />
                    <span className="ig-pick-number">{locked ? "Capa" : index + 1}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}
        {data.photos.length > INSTAGRAM_MAX_PHOTOS ? (
          <p className="social-share-warning" role="status">
            A matéria tem {data.photos.length} fotos; o Instagram comporta até {INSTAGRAM_MAX_PHOTOS} nesta publicação (20 colagens duplas).
            Estão marcadas as {INSTAGRAM_MAX_PHOTOS} primeiras: desmarque e marque outras para trocar. As demais ficam de fora; nenhuma segunda publicação é criada.
          </p>
        ) : null}
        {selectionError && data.photos.length ? <p className="social-history-error" role="alert">{selectionError}</p> : null}
      </div>

      <div className="form-field">
        <span className="field-label">Prévia ({describeInstagramPlan(plan)} · {plan.slides.length} quadro(s))</span>
        {plan.slides.length ? (
          <ol className="ig-slides" aria-label="Prévia dos quadros do Instagram">
            {plan.slides.map((slide, index) => (
              <li key={slide.photos.map((p) => p.mediaId).join("+")} className={`ig-slide ig-slide--${slide.kind}`} title={slide.kind === "double" ? (slide.photos[0].cover ? "Colagem dupla (capa em cima)" : "Colagem dupla") : slide.photos[0].cover ? "Capa" : "Foto individual"}>
                {slide.photos.map((photo) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={photo.mediaId} src={photo.url} alt={photo.alt ?? ""} loading="lazy" />
                ))}
                <span className="ig-slide-number">{index + 1}</span>
              </li>
            ))}
          </ol>
        ) : null}
        <p className="helper-text">Quadros 1080 × 1350 (4:5), JPEG, gerados só ao compartilhar. Fotos inteiras sobre fundo branco, sem cortes, textos ou filtros; os arquivos do portal não mudam.</p>
      </div>

      <div className="social-share-actions">
        <button type="button" className="cadastros-btn-primary" disabled={blocked || pending || Boolean(selectionError)} onClick={() => void share()}>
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
